import {writable} from "svelte/store"
import type {Unsubscriber} from "svelte/store"
import {SecureStorage} from "@aparajita/capacitor-secure-storage"
import {Capacitor, registerPlugin} from "@capacitor/core"
import {Preferences} from "@capacitor/preferences"
import {noop, batch, call, makeQueue} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import type {Handle} from "@welshman/util"
import {MemoryRepository, withGetter} from "@welshman/store"
import type {RelayStatsItem} from "@welshman/net"
import {Relay, Zapper} from "@welshman/domain"
import type {RelayInfo, ZapperValues} from "@welshman/domain"
import {Handles, Plaintext, Relays, RelayStats, Zappers} from "@welshman/app"
import type {AppOptions, AppPolicy, IApp, MapPlugin} from "@welshman/app"
import {appPolicies} from "@app/core/app"
import {EventDatabase} from "@app/core/database"
import type {PluginItems} from "@app/core/database"

type StringStorage = {
  get: (key: string) => Promise<Maybe<string>>
  set: (key: string, value: string) => Promise<void>
  remove: (key: string) => Promise<void>
  clear: () => Promise<void>
}

const makeJsonStore = (storage: StringStorage) => {
  const enqueue = makeQueue()

  const get = async <T>(key: string): Promise<T | undefined> => {
    const value = await storage.get(key)

    if (value) {
      try {
        return JSON.parse(value)
      } catch (e) {
        return undefined
      }
    }
  }

  const set = async <T>(key: string, value: T): Promise<void> => {
    await enqueue(() => storage.set(key, JSON.stringify(value)))
  }

  const remove = async (key: string) => {
    await enqueue(() => storage.remove(key))
  }

  const clear = async () => {
    await enqueue(() => storage.clear())
  }

  return {get, set, remove, clear}
}

export const kv = makeJsonStore({
  get: async key => {
    const {value} = await Preferences.get({key})

    return value ?? undefined
  },
  set: (key, value) => Preferences.set({key, value}),
  remove: key => Preferences.remove({key}),
  clear: () => Preferences.clear(),
})

const secretStorage: StringStorage =
  Capacitor.getPlatform() === "electron"
    ? call(() => {
        const plugin = registerPlugin<{
          get(options: {key: string}): Promise<{value?: string}>
          set(options: {key: string; value: string}): Promise<void>
          remove(options: {key: string}): Promise<void>
          clear(): Promise<void>
        }>("DesktopSecureStorage")

        return {
          get: async key => {
            const {value} = await plugin.get({key})

            return value
          },
          set: (key, value) =>
            value === undefined ? plugin.remove({key}) : plugin.set({key, value}),
          remove: key => plugin.remove({key}),
          clear: () => plugin.clear(),
        }
      })
    : {
        get: async key => (await SecureStorage.getItem(key)) ?? undefined,
        // Android's SecureStorage rejects undefined
        set: (key, value) =>
          value === undefined ? SecureStorage.removeItem(key) : SecureStorage.setItem(key, value),
        remove: key => SecureStorage.removeItem(key),
        clear: () => SecureStorage.clear(),
      }

export const ss = makeJsonStore(secretStorage)

const FLUSH_INTERVAL = 3000

const idleWrite = <T>(f: (xs: T[]) => void): ((xs: T[]) => void) => {
  if (typeof requestIdleCallback !== "undefined") {
    return (xs: T[]) => requestIdleCallback(() => f(xs))
  }

  return f
}

type PlaintextItem = {key: string; value: string}

const IDENTITY = "identity"

// The cache an install kept before the marker existed, which is the only sign of it left
const LEGACY_PREFIX = "flotilla-9gl"

const hasLegacyCache = async () => {
  if (!indexedDB.databases) {
    return false
  }

  const databases = await indexedDB.databases()

  return databases.some(db => db.name?.startsWith(LEGACY_PREFIX))
}

/** True while an identity is set up here, which the keychain the session lives in can outlast. */
export const hasCachedIdentity = async () => {
  if ((await kv.get(IDENTITY)) !== undefined) {
    return true
  }

  // The login this allows records the marker, so the fallback only answers once per install
  return hasLegacyCache()
}

const onRestoreError = (error: unknown) => console.error("Failed to read the wrap index", error)

const onClearError = (error: unknown) => console.error("Failed to clear the event database", error)

const onCacheError = (error: unknown): [string, string][] => {
  console.error("Failed to read or write a cached collection", error)

  // Anything missing here comes back from the relays
  return []
}

/** The user's events in sqlite once it's open, or memory alone if it can't be. */
export const openRepository = async (
  pubkey: string,
): Promise<Pick<AppOptions, "repository" | "wrapManager">> => {
  // Preferences go with the app container on every platform, and the keychain the session lives in does not
  await kv.set(IDENTITY, pubkey)

  try {
    const database = await EventDatabase.open(pubkey)

    // The worker answers calls in order, so the index is back before the app can read a wrap
    database.restoreWraps().catch(onRestoreError)

    return {repository: database.repository, wrapManager: database.wrapManager}
  } catch (e) {
    console.error("Failed to open the event database", e)

    return {repository: new MemoryRepository()}
  }
}

/** Caches the app's collections outside the repository, in the database its events are in. */
class PluginCaches {
  ready: Promise<void>

  private unsubscribers: Unsubscriber[] = []
  private timeouts: ReturnType<typeof setTimeout>[] = []
  private stopped = false

  constructor(
    private readonly app: IApp,
    private readonly database: EventDatabase,
  ) {
    this.ready = this.start()
  }

  clear = () => this.database.reset().catch(onClearError)

  cleanup = () => {
    this.stopped = true
    this.timeouts.forEach(clearTimeout)
    this.unsubscribers.forEach(call)
    this.database.close()
  }

  private start = async () => {
    this.addUnsubscriber(await this.initRelays())

    const defer = (init: () => Promise<Unsubscriber>) => {
      this.timeouts.push(
        setTimeout(async () => {
          if (!this.stopped) {
            this.addUnsubscriber(await init())
          }
        }, 0),
      )
    }

    defer(this.initRelayStats)
    defer(this.initHandles)
    defer(this.initZappers)
    defer(this.initPlaintext)
  }

  private addUnsubscriber = (unsubscriber: Unsubscriber) => {
    if (this.stopped) {
      unsubscriber()
    } else {
      this.unsubscribers.push(unsubscriber)
    }
  }

  private persistMapPlugin = async <T, Row>(
    name: string,
    plugin: MapPlugin<T>,
    fromRow: (row: Row) => Maybe<[string, T]>,
    toRow: (key: string, item: T) => Row,
  ) => {
    const {sqlite} = this.database
    const rows = await sqlite.call("getPluginItems", name).catch(onCacheError)
    const enqueue = batch(
      FLUSH_INTERVAL,
      idleWrite((items: PluginItems) =>
        sqlite.call("putPluginItems", name, items).catch(onCacheError),
      ),
    )

    // A removed item has to go, or it comes back on the next load
    const persist = (key: string, item: Maybe<T>) =>
      enqueue([key, item ? JSON.stringify(toRow(key, item)) : undefined])

    // The app runs before the caches are read, and nothing listened to what it set meanwhile
    for (const [key, item] of plugin.index.get()) {
      persist(key, item)
    }

    for (const [, json] of rows) {
      const entry = fromRow(JSON.parse(json))

      if (entry) {
        plugin.set(...entry)
      }
    }

    return plugin.onItem(persist)
  }

  // The app renders before this read, so a document it fetched meanwhile is newer than the cached one
  private initRelays = () => {
    const relays = this.app.use(Relays)

    return this.persistMapPlugin(
      "relays",
      relays,
      (row: RelayInfo & {url: string}) =>
        relays.get(row.url) ? undefined : [row.url, new Relay(row.url, row)],
      (_url, relay) => ({...relay}),
    )
  }

  private initRelayStats = () =>
    this.persistMapPlugin(
      "relayStats",
      this.app.use(RelayStats),
      (row: RelayStatsItem) => [row.url, row],
      (_url, stats) => stats,
    )

  private initHandles = () => {
    const handles = this.app.use(Handles)

    return this.persistMapPlugin(
      "handles",
      handles,
      (row: Handle) => (handles.get(row.nip05) ? undefined : [row.nip05, row]),
      (_nip05, handle) => handle,
    )
  }

  // Validation is meaningless without pubkey and nostrPubkey, and rows cached before they were required lack them.
  private initZappers = () => {
    const zappers = this.app.use(Zappers)

    return this.persistMapPlugin(
      "zappers",
      zappers,
      (row: ZapperValues) =>
        row.pubkey && row.nostrPubkey && !zappers.get(row.lnurl)
          ? [row.lnurl, new Zapper(row)]
          : undefined,
      (_lnurl, zapper) => ({...zapper}),
    )
  }

  private initPlaintext = () =>
    this.persistMapPlugin(
      "plaintext",
      this.app.use(Plaintext),
      (row: PlaintextItem) => [row.key, row.value],
      (key, value) => ({key, value}),
    )
}

// The caches of the current app, which only exist once there's an identity and a database to keep them in.
export const pluginCaches = withGetter(writable<Maybe<PluginCaches>>(undefined))

// The caches are scoped to one app, so they are built and torn down with it.
export const pluginCachesPolicy: AppPolicy = $app => {
  const database = EventDatabase.of($app.repository)

  if ($app.user && database) {
    const caches = new PluginCaches($app, database)

    pluginCaches.set(caches)

    return () => {
      caches.cleanup()
      pluginCaches.set(undefined)
    }
  }

  return noop
}

// The sweep waits for the worker to go quiet, so it starts with the app and runs once startup's reads settle
export const sweepPolicy: AppPolicy = $app => {
  const database = EventDatabase.of($app.repository)

  if (database) {
    let isStopped = false

    database.sweep().catch(error => {
      // Closing the database rejects the wait for a quiet spell
      if (!isStopped) {
        console.error("Failed to sweep the event database", error)
      }
    })

    return () => {
      isStopped = true
    }
  }

  return noop
}

export const registerStorage = () => {
  appPolicies.push(pluginCachesPolicy, sweepPolicy)
}
