import {SecureStorage} from "@aparajita/capacitor-secure-storage"
import {Capacitor, registerPlugin} from "@capacitor/core"
import {Preferences} from "@capacitor/preferences"
import {DAY, ago, noop, call, makeQueue} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {MemoryRepository} from "@welshman/store"
import {Handles, Plaintext, Relays, RelayStats, Zappers, makeAppPolicyPersist} from "@welshman/app"
import type {AppOptions, AppPolicy} from "@welshman/app"
import {app, appPolicies} from "@app/core/app"
import {EventDatabase} from "@app/core/database"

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

const onClearError = (error: unknown) => console.error("Failed to clear the event database", error)

/** The user's events in sqlite once it's open, or memory alone if it can't be. */
export const openRepository = async (
  pubkey: string,
): Promise<Pick<AppOptions, "repository" | "wrapManager">> => {
  // Preferences go with the app container on every platform, and the keychain the session lives in does not
  await kv.set(IDENTITY, pubkey)

  try {
    const database = await EventDatabase.open(pubkey)

    return {repository: database.repository, wrapManager: database.wrapManager}
  } catch (e) {
    console.error("Failed to open the event database", e)

    return {repository: new MemoryRepository()}
  }
}

// The file goes rather than its rows, so nothing the identity kept outlives a logout
export const clearDatabase = async () => {
  await EventDatabase.of(app.get().repository)?.reset().catch(onClearError)
}

// The database is opened for the app built over it, so it closes with that app
const databasePolicy: AppPolicy = $app => {
  const database = EventDatabase.of($app.repository)

  return database ? database.close : noop
}

// Decrypted plaintext is kept too, so messages don't ask the signer again each session
const persistPolicy = makeAppPolicyPersist([Relays, RelayStats, Handles, Zappers, Plaintext])

// The sweep waits for the worker to go quiet, so it starts with the app and runs once startup's reads settle
export const sweepPolicy: AppPolicy = $app => {
  const database = EventDatabase.of($app.repository)

  if (database) {
    let isStopped = false

    // Nothing cached in the last day goes, since another tab may be showing it
    database.sqlite.sweep({cachedBefore: ago(1, DAY)}).catch(error => {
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
  appPolicies.push(databasePolicy, persistPolicy, sweepPolicy)
}
