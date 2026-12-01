import {DAY, ago} from "@welshman/lib"
import {
  MemoryRepository,
  MultiplexRepository,
  SqliteRepository,
  connectSqlite,
  makeMultiplexDispatch,
} from "@welshman/store"
import type {Repository, RepositoryUpdate} from "@welshman/store"
import {WrapManager} from "@welshman/net"
import type {WrapItem} from "@welshman/net"
import DatabaseWorker from "@app/core/database/worker?worker"
import type {extend} from "@app/core/database/worker"
import {getRetention, isStored, release} from "@app/core/database/rules"

type DatabaseMethods = ReturnType<typeof extend>

const onRetainError = (error: unknown) => console.error("Failed to record what to keep", error)

const onWrapsError = (error: unknown) => console.error("Failed to store the wrap index", error)

// The app only holds the repository, so logout finds the database through it
const databases = new WeakMap<Repository, EventDatabase>()

/** One identity's events in sqlite, with the tables flotilla keeps beside them. */
export class EventDatabase {
  // Asked for its index before the app is built, or the app unwraps every stored wrap again
  wrapManager: WrapManager

  private constructor(
    readonly pubkey: string,
    readonly repository: Repository,
    readonly sqlite: SqliteRepository<DatabaseMethods>,
  ) {
    this.wrapManager = new WrapManager({repository})

    sqlite.on("update", this.retain)
  }

  static open = async (pubkey: string) => {
    const connection = connectSqlite<DatabaseMethods>({
      name: `flotilla-${pubkey}`,
      createWorker: () => new DatabaseWorker(),
    })
    const repository = await MultiplexRepository.open({
      children: {
        sqlite: options => SqliteRepository.open({...options, connection}),
        memory: options => new MemoryRepository(options),
      },
      dispatch: makeMultiplexDispatch((event, {sqlite, memory}) =>
        isStored(event, pubkey) ? sqlite : memory,
      ),
    })
    const {sqlite} = repository.repositories
    const database = new EventDatabase(pubkey, repository, sqlite)

    databases.set(repository, database)

    return database
  }

  static of = (repository: Repository) => databases.get(repository)

  // The areas that own the rules register them in rules.ts, so the worker can't judge an event
  // itself. A changed copy is judged again, and whatever was deleted, superseded or expired goes.
  private retain = ({added, removed}: RepositoryUpdate) => {
    const retentions = [
      ...added.map(event => getRetention(event, this.pubkey)),
      ...Array.from(removed, release),
    ]

    if (retentions.length > 0) {
      this.sqlite.call("retain", retentions).catch(onRetainError)
    }
  }

  // Nothing cached in the last day goes, since another tab may be showing it.
  sweep = async () => {
    // Each step holds the worker, so it waits for a quiet spell rather than delaying what's on screen
    await this.sqlite.call("idle")
    await this.sqlite.prune()
    await this.sqlite.call("idle")

    const ids = await this.sqlite.call("getEvictable", ago(1, DAY))

    if (ids.length > 0) {
      await this.sqlite.call("idle")
      await this.sqlite.evict([{ids}])
    }

    // Pages freed by earlier sweeps count too, so this runs whether or not anything went now
    await this.sqlite.call("idle")
    await this.sqlite.vacuum()
  }

  // Read the wrap index back, and keep its table in step from then on.
  restoreWraps = async () => {
    const wraps = await this.sqlite.call("getWraps")

    this.wrapManager.load(wraps)
    this.wrapManager.on("add", this.putWrap)
    this.wrapManager.on("remove", this.deleteWrap)
  }

  // The file goes rather than its rows, so a damaged image doesn't outlive a logout.
  reset = async () => {
    this.wrapManager.off("add", this.putWrap)
    this.wrapManager.off("remove", this.deleteWrap)

    await this.sqlite.call("wipe")
  }

  // Releasing the lock lets another tab lead the database, or this one open it again
  close = () => this.sqlite.close()

  private putWrap = (item: WrapItem) => {
    this.sqlite.call("putWraps", [item]).catch(onWrapsError)
  }

  private deleteWrap = (item: WrapItem) => {
    this.sqlite.call("deleteWraps", [item.id]).catch(onWrapsError)
  }
}
