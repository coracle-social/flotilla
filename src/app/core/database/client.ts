import {
  MemoryRepository,
  MultiplexRepository,
  SqliteRepository,
  connectSqlite,
  makeMultiplexDispatch,
} from "@welshman/store"
import type {Repository} from "@welshman/store"
import {WrapManager} from "@welshman/net"
import DatabaseWorker from "@app/core/database/worker?worker"
import type {extend} from "@app/core/database/worker"
import {getRetention, isStored} from "@app/core/database/rules"

type DatabaseMethods = ReturnType<typeof extend>

// The app only holds the repository, so logout finds the database through it
const databases = new WeakMap<Repository, EventDatabase>()

/** One identity's events in sqlite, with the tables flotilla keeps beside them. */
export class EventDatabase {
  // Made before the app, so its index is back before the app can unwrap a stored wrap again
  wrapManager: WrapManager

  private constructor(
    readonly repository: Repository,
    readonly sqlite: SqliteRepository<DatabaseMethods>,
  ) {
    this.wrapManager = new WrapManager({repository, storage: sqlite})
  }

  static open = async (pubkey: string) => {
    const connection = connectSqlite<DatabaseMethods>({
      name: `flotilla-${pubkey}`,
      createWorker: () => new DatabaseWorker(),
    })
    const repository = await MultiplexRepository.open({
      children: {
        sqlite: options =>
          SqliteRepository.open({
            ...options,
            connection,
            getRetention: event => getRetention(event, pubkey),
          }),
        memory: options => new MemoryRepository(options),
      },
      dispatch: makeMultiplexDispatch((event, {sqlite, memory}) =>
        isStored(event, pubkey) ? sqlite : memory,
      ),
    })
    const database = new EventDatabase(repository, repository.repositories.sqlite)

    databases.set(repository, database)

    return database
  }

  static of = (repository: Repository) => databases.get(repository)

  // The file goes rather than its rows, so a damaged image doesn't outlive a logout.
  reset = () => this.sqlite.call("wipe")

  // Releasing the lock lets another tab lead the database, or this one open it again
  close = () => this.sqlite.close()
}
