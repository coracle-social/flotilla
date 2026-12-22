---
name: flotilla-state
description: "Use this skill when deciding where a piece of state belongs in Flotilla, or when touching state: reading or adding stores in src/app, reaching the App instance and welshman plugins (usePlugin, fromApp, deriveUserItem), writing code that must survive login swapping the app or run signed out, adding an app policy or a flotilla plugin, persisting data (the SQLite event database and its retention, the plugin caches in it, kv/ss, synced stores, published settings, drafts), changing what src/app/core/sync.ts pulls in the background, and publishing (domain writer → Command → publication, optimistic updates, undo, showing publish status)."
---

# Flotilla state

State in Flotilla flows one way. Events arrive from relays, pass the ingest policy, and land in
the current app's repository. Plugin indexes and derived stores read the repository, and
components subscribe to those. Writes go the other way: a domain writer becomes a `Command`, the
command becomes a publication, and the `Publisher` writes its event into the repository before any relay has
seen it.

Almost everything per-identity hangs off one welshman `App`, and signing in replaces that app.

## The app instance

`src/app/core/app.ts` builds the app lazily. `app` is a hand-written `ReadableWithGetter<App>`
whose first `get()` or `subscribe` builds an anonymous app. `App` runs its policies in its
constructor. Flotilla's own policies are pushed onto `appPolicies` by `registerAll` in
`src/app/index.ts`, which the root layout calls first, so the first app has to be built after it
runs (see [App policies](#app-policies)).

- **Login swaps the app.** `login(session)` builds a `User` from the session, opens that user's
  event database with `openRepository`, cleans up the old app, builds a new one with that user over
  that database, then sets `session`. There is no account switching, so
  `login` only runs while signed out: `restoreSession` at boot, the `LogIn*`/`SignUp*` flows,
  and `loginWithPomade`.
- **Logout reloads the page, here and in every other tab.** `logout` in `src/app/core/session.ts`
  runs the handlers modules register with `registerLogoutHandler` (pomade deactivates its session,
  push disables itself), clears `kv`, `ss`, the user's event database, and `localStorage`, leaves a
  marker in `localStorage` that `syncLogout` reloads the other tabs on, then sets
  `window.location.href = "/"`.

The app is therefore stable for as long as anything under the login gate is mounted.

| Export | What it is | Signed out |
|---|---|---|
| `app` | the current `App` | an anonymous app |
| `session` | the persisted `Session` | `undefined` |
| `user` | `User.require($app)`, derived, in `core/user.ts` with the rows below it | subscribing or `.get()` throws |
| `usePlugin(Plugin)` | a store holding `$app.use(Plugin)` for the current app | safe |
| `profiles`, `rooms`, `relays`, `events`, `publisher`, … | `usePlugin` for 28 welshman plugins | safe |
| `fromApp(read)` | a store that re-reads `read($app)` when the app changes | safe |
| `deriveUserItem(Plugin)` | the signed-in user's entry in a keyed plugin | `undefined` |
| `userProfile`, `userRelayList`, `userFollowList`, `userMuteList`, `userSearchRelayList` | `deriveUserItem` over the matching plugin | `undefined` |
| `userSearchRelayUrls` | the user's search relays, or `DEFAULT_SEARCH_RELAYS` | the defaults |
| `reader`, `writer`, `command` | `Domain` entry points on the current app | — |
| `login`, `appPolicies` | see above and below | — |

AGENTS.md lists `pubkey` and `signer` stores, but neither exists. Read `$app.user?.pubkey` where
absence is legitimate, and `$user.pubkey` or `user.get().signer` behind the login gate.

## Signed in vs signed out

`src/app/components/AppContainer.svelte` renders the route (`children`) only when
`$app.user?.pubkey` is set, and shows the `Landing` dialog otherwise. Route pages, and
everything under `PrimaryNav`, can assume a user.

The following run outside that gate:

- the root `src/routes/+layout.svelte` and what it starts: `restoreSession`,
  `syncApplicationData`, `syncActivity` for the home stream, `Push.sync`, logging
- `ModalContainer` and every modal, including the `LogIn*`/`SignUp*` flows. Modals stay mounted
  across a login.
- `Toast`, `CallBanner`, `CallNotices`, `ReadAloudBanner`, `NewNotificationSound`
- every app policy

This code reads `app.get().user?.pubkey` and bails when it is missing, as
`syncUserSpaceMembership` in `src/app/core/sync.ts` and `syncCheckedRemote` in
`src/app/tools/checked.ts` do.

Stores derived from `user` throw as soon as they are subscribed signed out. That includes
`isEventMuted` (`people/muting`), `deriveRoomPermissions` (`spaces/rooms`) and `deriveUserCanCreateRoom`
(`spaces/management`), so only use them from gated components.

## Reaching plugins

The code reaches plugins three ways:

```typescript
// Components: a store exported from core/plugins.ts, when there is one
const display = $profiles.display(pubkey, [url]).$

// Components: $app.use() for plugins core/plugins.ts doesn't export (Zappers, Feeds, Pinboards)
const zapper = $app.use(Zappers).forPubkey(pubkey, removeUndefined([url])).$

// Module scope: always through a store that rebinds when the app changes
const profileIndex = fromApp($app => $app.use(Profiles).index.$)
```

The rule is about when a binding is made:

- **Module scope, and anything outside the gate**, goes through `app`, `usePlugin`, `fromApp`
  or `deriveUserItem`. A module-level `app.get()` builds the first app before the policies
  register, and a binding made that way keeps reading the discarded app after login. A
  long-lived listener over the repository belongs on a plugin, as in `Messages` (`areas/messages.ts`), so
  it is dropped with the app. Other listeners re-bind on `app.subscribe`, as
  `syncCheckedRemote` in `checked.ts` and the resync in the root layout do.
- **A store handed to `derived`** goes through `fromApp($app => $app.use(X).forUrl(url).$)`,
  never `x.get().forUrl(url)`, which binds the plugin of whichever app was current when the
  `derive*` helper ran and keeps reading it after login, even with `app` among the inputs.

For a new module-level store over a welshman plugin, use the `usePlugin` export in `core/plugins.ts` if
there is one. Add an export when several modules need the plugin, and otherwise write
`fromApp($app => ...)` where the store is defined.

### Per-identity caches

Bookkeeping for one identity lives on a plugin instance, so it is discarded with the app.
`Commands` in `src/app/areas/spaces/rooms/commands.ts` keeps its `pulled` set on the plugin for this reason.

Module-level caches are fine when their contents do not depend on who is signed in, or when what
they cache is itself a rebinding store. `deriveCommandsForUrl` (`spaces/rooms/commands.ts`) caches `fromApp`
stores with `simpleCache`.
`hasBlossomSupport` (`tools/uploads.ts`) and `deriveHasLivekit` (`spaces/calls`) use `simpleCache` from
`@welshman/lib` to share one store per url across every component that asks.

## Flotilla's own plugins

| Plugin | Base | What it is |
|---|---|---|
| `Settings` (`settings.ts`) | `DerivedPlugin` | encrypted app-data settings, plus a `values` projection |
| `Commands` (`spaces/rooms/commands.ts`) | `RelayScopedDerivedPlugin` | slash-command definitions, keyed per relay |
| `HealthChecks` (`areas/home/healthChecks.ts`) | none | a plain class over `IApp` exposing `Projection`s |
| `SpaceManagement` (`spaces/management`) | none | NIP-86 supported methods (5-minute TTL), admins and bans per URL |
| `Messages` (`areas/messages.ts`) | none | DM conversations by chat id (`index`, `one`), and a fuzzy `search` |
| `GoalProgresses` (`goals.ts`) | none | one memoized NIP-75 progress store per goal and relay, behind `deriveGoalProgress` |
| `Hosting` (`hosting.ts`) | none | the hosting backend's plans, the tenant's relays and billing, shared by every hosting view |

Each is exposed with `usePlugin`, as welshman's own are in `core/plugins.ts` (`statuses` is welshman's NIP-38 `Statuses`, and `sync` its `Sync`).

A plugin fits a keyed collection of an event kind that needs `index`, `one` and `load`, or
per-identity logic with its own caches. Expose derived views as projections with
`projectFrom(this.index, ...)`, as `Settings.values` and `Commands.forUrl` do.

A generic nostr kind belongs upstream in `@welshman/app`, with its reader in `@welshman/domain`
(see flotilla-model), because the maintainer prefers fixing welshman to working around it here.
`Statuses` moved there. `Settings`, keyed on the `flotilla/settings` d-tag, stays.

## App policies

An `AppPolicy` is `(app) => Unsubscriber`, and `app.cleanup()` tears policies down in reverse.
`core/app.ts` seeds `appPolicies` with welshman's `appPolicyWraps`, `appPolicyRelayStats`,
`appPolicyCacheDecrypt` and `appPolicyLogSignerMethods`. The rest are registered by the module
that owns them, from `registerAll` before anything touches the app:

| Registered by | Module | What it adds |
|---|---|---|
| `registerIngest` | `core/ingest.ts` | passes events to `app.ingestEvent`, letting trusted relays skip signature checks and holding unsigned ones from other relays in `relaysPendingTrust` |
| `registerAuth` | `core/auth.ts` | NIP-42 by the `relay_auth` setting, conservative or aggressive, through welshman's `makeAppPolicyAuth` |
| `registerRelays` | `core/relays.ts` | keeps blocked relays closed, and marks a relay denied once it refuses several requests in a row, for `deriveRelayAccess` |
| `registerNotify` | `core/notify.ts` | welshman's `appPolicyNotify` |
| `registerStorage` | `core/storage.ts` | the per-user cache of plugin items in the event database, only when the app has a user and a database, and the sweep, ten seconds after the app is built |

A socket policy is registered as `$app => $app.pool.addSocketPolicy(policy)`, which adds it to the
app's pool and returns the cleanup that removes it. To add a policy:

1. Define it in the module that owns the concern.
2. Push it onto `appPolicies` in that module's `registerX`.
3. Make sure `registerAll` calls that `registerX`.

Inside a policy, use the `$app` argument. During construction the new app is not in the store
yet, so `app.get()` returns the previous, cleaned-up app. On first boot there is no previous
app, and `app.get()` recurses into building another one.

## The repository and derived state

A signed-in app's repository is an `EventDatabase` (`core/database.ts`), the user's events in
SQLite in a worker. A signed-out app keeps welshman's default `MemoryRepository`. Events enter the
repository from the ingest policy (which calls `repository.tracker.track`, then
`repository.publish`) and from the `Publisher` publishing optimistically. The tracker records which
relays each event was seen on, which is what lets space content be keyed by relay.

Reads are async: `query`, `count` and `getEvent` return promises, and only `isDeleted` and the
tracker answer synchronously. A projection seeds itself with a query when it is first subscribed
and follows the repository's `update` events from then on.

- `.get()` on a projection nothing subscribes to returns what it last held, which for a fresh one
  is nothing. A callback that needs the repository's current contents calls the projection's
  `load()`, or `repository.query`/`getEvent`.
- A plugin's `index` stays subscribed for the life of the app, so `get(key)` and the projections
  built on it are current once its first read has answered. `load(key)` waits for that read.
- A hand-built index reads and follows the repository with `repository.observe({filters, onLoad,
  onUpdate})`, which reconciles changes reported while the read was in flight.

Raw event queries go through welshman's `Events` plugin, exported from `core/plugins.ts` as `events`.
Every method returns a projection over the current app's repository:

- `one(idOrAddress, relays)` (loads when nothing local matches, keeps deleted events), `byId`,
  `all`, `asc`, `desc`, `isDeleted`
- relay-scoped through the tracker: `forUrl`, `byIdForUrl`, `byIdByUrl`, and
  `relaySignedForUrl`, which keeps only events signed by the relay's NIP-11 `self`

Components bind `$events.forUrl(url, filters).$`. A `derive*` function or a module-scope store
wraps it in `fromApp($app => $app.use(Events).forUrl(url, filters).$)`, as `latestActivityByPath`
does with `byIdByUrl`.
Plugin reads (`get`, `one`, `load`, `index`) are documented in welshman-app.

A relay-scoped read passes `relay: url` to the query, so SQLite applies the relay before any
`limit`. A relay feed's source is `Events.byIdForUrl`, read that way, so what the relay was seen holding draws before the relay answers.

### Free functions in an app module

Most derived state is a plain function in the app module that owns its domain, composing plugin
projections and repository derivations:

```typescript
// src/app/areas/spaces/actionItems.ts
export const deriveSpaceActionItems = (url: string) =>
  derived(
    [
      fromApp($app => $app.use(Events).forUrl(url, [{kinds: [REPORT]}]).$),
      fromApp($app => $app.use(Rooms).pendingJoins(url).$),
      deriveSpacePermissions(url),
    ],
    ([$reports, $pendingJoins, $permissions]) =>
      sortEventsDesc([
        ...($permissions.deleteContent ? $reports : []),
        ...($permissions.addMembers ? $pendingJoins : []),
      ]),
  )
```

`src/app/areas/spaces/rooms` (`lists.ts`, `permissions.ts`) is the fullest example. Names follow the return type:

- `derive*` returns a store: `deriveUserRooms`, `deriveUserRoomMembershipStatus`
- `get*` and `display*` return a snapshot: `displayRoom`
- plain verbs mutate: `addRoomMembers`, `reorderSpaceUrls`

Rules that involve more than one plugin belong in these functions rather than in components.
"A space's owner moderates every room" lives in `deriveRoomPermissions`.

### Hand-built indexes for hot paths

A derivation that every row subscribes to, or that joins large sets, is built by hand:

- `Messages` (`areas/messages.ts`) keeps its `index` with `repository.observe`, updating conversations
  as events arrive rather than re-querying. Its `search` reads profile names when it is rebuilt, so it also follows the
  profiles index.
- `publicationsByEventId` (`publications.ts`) indexes publish history once, and hands back the
  previous array wherever an event's publications are unchanged so rows don't churn.
- `latestActivityByPath` (`tools/activity.ts`) joins the sources the areas register. The spaces source
  (`areas/spaces/activity.ts`) reads relay info, events and settings behind `throttled(1000, …)`, and
  the conversations source in `areas/messages.ts` throttles the `Messages` index the same way.

## Local and persisted state

| State | Where | Per user | On logout |
|---|---|---|---|
| repository, tracker, wrap index | SQLite (`EventDatabase`) | yes | cleared |
| relays, relay stats, handles, zappers, plaintext | the event database's kv, under `plugin:<name>:<key>` | yes | the file is wiped |
| settings (`SettingsValues`) | an encrypted app-data event, stored with the other events | yes | local copy deleted |
| `session`, `wallet` | `ss` | no | cleared |
| `theme`, `flTheme`, `checked`, `shouldUnwrap`, `device`, `notificationSettings`, push state, `forceHealthChecks` | `kv` | no | cleared |
| drafts, dictations | a module `Map`, lost on reload | no | page reloads |

### The event database (`core/database/`)

`openRepository(pubkey)` in `storage.ts` opens an `EventDatabase` named `flotilla-<pubkey>` before
`login` builds the app over it. Its worker is `serveSqlite` from `@welshman/store/sqlite-serve`,
whose extension in `worker.ts` adds no tables of flotilla's own: it only upgrades a database written
before welshman kept retention and plugin items, dropping the old retention triggers and moving the
`plugin` table into kv (`legacy.ts`). The engine itself keeps the `retention` table, the
`WrapManager`'s index (`wraps`) and the plugin items. Tabs share one database through welshman's leader election. A database that
cannot be opened leaves the app on a `MemoryRepository`, running on relay data alone, and no
`PluginCaches` at all.

`openRepository` waits only for the worker to open the database. The `WrapManager` is built over the SQLite child as its `storage` before the app is, so it asks for its index first, without waiting for the answer, and writes each wrap it adds or removes through to it. The worker answers calls in order, so the index arrives before the app can read a wrap, and the app doesn't unwrap every stored wrap again.

It also records the identity in `kv` first, so `restoreSession` can tell whether the rest of an
install is still there before it restores a session whose signer needs this device. The keychain
that `ss` lives in outlives the app container holding everything else, and an install from before
that marker is recognised by the cache it left in IndexedDB, which its first login replaces.

The app is built over a welshman `MultiplexRepository` with two children that share one tracker. SQLite stores what a retention rule keeps past now, and every replaceable event, since every version of an address has to reach the same child. A `MemoryRepository` holds everything else, which is gone on reload and never written to SQLite. A kind 5 delete goes to both, so a reload can't bring back what it hides. `EventDatabase.sqlite` is the SQLite child, for the calls only it has (`call`, `sweep`, `close`), and `EventDatabase.of` finds the database from the multiplexer the app holds.

A rule is a `match(event, pubkey)` predicate, given the database owner's pubkey, with an optional
`maxAge` (by `created_at`), `ttl` (by when it was cached, and never for the user's own events) and
`provenance` (evicted without a relay). `rules.ts` keeps profiles and the lists every part of
the app reads (follows, mutes, relay lists) from any author. Everything else is registered by its
owner with `registerRetention`:

- the user's settings (`registerSettings`)
- DMs, and the unsigned deletes and reactions inside gift wraps (`registerMessages`)
- room lists, and a space's own content, meaning a message, comment, delete, report, poll
  response or content kind carrying an `h` tag (`registerSpaces`)
- relay membership kinds (`registerMembership`)
- room state, and room membership changes that tag the user (`registerRooms`)
- `COMMAND` definitions (`registerCommands`)
- what was done to the user's notes, and the notes themselves, for a month (`registerActivity`)

- The SQLite child is opened with `getRetention`, which judges each event against the rules, which live in the main thread, as it is published, and the engine records how long to keep it in the same transaction. An event no rule keeps, such as a note from the wider network with no `h` tag, stays in memory. What SQLite stores without a rule, which is a delete or a replaceable event, goes at the first sweep after it was cached, as does anything no query returns any more because it was deleted, superseded or expired.
- The sweep is welshman's `sweep({cachedBefore: ago(1, DAY)})`: it prunes expired events, evicts what retention lets go of, then vacuums, waiting for an idle worker before each step. It runs ten seconds after the app is built rather than at startup, because every read waits behind it in the worker. It leaves anything cached in the last day, since another tab may be showing it. It never evicts a delete while an event it names is stored, since that would bring the event back, nor a rumor the wrap index names.
- `COMMAND` definitions expire a week after they were cached, and a space's content a month after it was created. Scrolling a room further back than a month keeps what it loads in memory only.
- Another author's metadata expires a month after it was cached. The user's own never expires. It
  is the rail and the follow list, and a quiet month would otherwise empty both until a relay
  answers. An author who republishes gets a fresh month, and one who does not is fetched again.

To persist another kind, register a retention rule from the feature that owns it.

### The plugin caches (`src/app/core/storage.ts`)

`persistPolicy` is welshman's `makeAppPolicyPersist` over the map-backed plugins, which hold no events (relays, relay stats, handles, zappers and decrypted plaintext). Welshman keeps their items in the repository's kv under `plugin:<name>:<key>`, through each plugin's `toRow` and `fromRow`, and drops a row `fromRow` rejects so the plugin fills the gap from relays. Which plugins are kept is flotilla's choice, since plaintext is what the user decrypted. A browser that cannot open SQLite keeps them in memory only. `database/legacy.ts` moves the rows of flotilla's old `plugin` table into kv when the worker opens the database.

- Nothing waits for the restore. A plugin's `load` of a key it doesn't hold waits for its saved rows instead, so a relay's document comes from the cache rather than a fetch.
- A restored item never replaces one set this session, and `RelayStats` merges the saved history under a socket's live counts.
- Writes accumulate for three seconds and go out in an idle callback. A failed read or write is logged and the app recovers from the network.

To persist another map-backed plugin, give it `name`, `toRow` and `fromRow` in welshman and add it to the list in `storage.ts`.

### kv, ss and synced stores

`kv` wraps Capacitor `Preferences` and `ss` wraps `SecureStorage`. Both are exported from
`storage.ts`, queue their writes, and JSON-encode values. Neither is namespaced per user, so
anything in them outlives a login and is cleared only by logout. Secrets go in `ss`.

Each persisted store is declared in its owner module with `synced({key, storage, defaultValue})`,
or `withGetter(synced(...))` when callers need `.get()`, which keeps `.ready`. The store emits the default first and loads the stored value in the background, so
`.ready` resolves once it has arrived:

- `theme`, `flTheme` (`theme.ts`), `checked` (`checked.ts`), `shouldUnwrap` (`areas/messages.ts`),
  `device` (`device.ts`), `forceHealthChecks` (`areas/home/healthChecks.ts`) in `kv`
- `pushRegistration` (`push/registration.ts`, which migrates the legacy `notificationState` key) and `alertSettings` (`tools/alerts/settings.ts`, key `notificationSettings`) in `kv`
- `wallet` (`wallet.ts`) in `ss`

The root layout awaits `.ready` for the stores boot code reads (`device`, `shouldUnwrap`,
`wallet`, `notificationSettings`, `pushState`, `forceHealthChecks`) before `Push.sync()` and
background sync start. A new store that boot reads joins that list. Never change a key, since
it is where existing installs keep their value.

Raw `localStorage` holds only `theme`, `fl-theme` and `font-size`. The root layout mirrors them
there to apply them synchronously before `kv` loads, which avoids a flash of the wrong theme.

### Settings (`src/app/core/settings.ts`)

Settings are an encrypted app-data event with d-tag `flotilla/settings`, read through the
`Settings` plugin:

- `userSettingsValues` is the current user's values merged over `defaultSettings`. `getSetting`
  is its snapshot, and there are derived helpers such as `deriveShouldNotify`.
- Every write goes through `updateSettings(...changes)`, which is `Settings.update`. A `SettingsChange` is a function from the latest values to the fields it sets, such as `addTrustedRelay(url)` or `setNotificationOverride(url, h, preference)` from `tools/alerts/preferences`, so several compose into one publish, as `leaveSpace` does. It goes through welshman's `Edits`, so writes go out one at a time, each applying its changes to the latest stored event without waiting for relays, changes that queue up meanwhile go out together, and the promise resolves with the publication once the repository holds it, or with nothing when the changes leave the values as they were and no write is still on its way. The values change only once the event is encrypted and published, so a control that writes inline holds the state it asked for locally, with a spinner, until `updateSettings` resolves, as `MessagesMenu` and the font size on the Content page do. The publication is then held until the relays' copy is in, so it can still fail after that, most often with welshman's `RelaysUnreachableError` when there were no settings and no relay answered: an inline control toasts when `publication.settled()` ends `failed`, and a form awaits `getFatalError()`. A change function reads the values it's given rather than `userSettingsValues`, since the change it's folded with may not be stored yet.
- Settings pages bind `createForm(deriveSettings(keys))` over the fields they edit, and save `updateSettings(() => values)`, so a save never writes back fields the page doesn't show. The form adopts the real values when the event finishes decrypting, but only while untouched, so defaults never overwrite real settings.
- What each notification level does, whether it alerts about a message and whether it shows unread dots, is in `tools/alerts/levels`. The NIP-9a filters in `push/relaySubscriptions` and the in-app check in `alerts/stream` are both built from its `getLevelFilter`.

A preference that should follow the user across devices goes in `SettingsValues` and
`defaultSettings`. One that belongs to a device goes in a `kv` store, as push, sound and badge do
in `alertSettings` (`@app/tools/alerts/settings`). Per-space alert preferences are published (`alerts`); the device's
push permission is not.

`checked`, the read markers behind badges, lives in `kv`, and `syncCheckedRemote` mirrors it to
`kv/checked` on the user's Dufflepud server with NIP-98 auth, once the settings that name the
server have loaded. That makes it cross-device without publishing an event on every read.

### Drafts (`src/app/tools/drafts.ts`)

`DraftKey<T>` is a typed handle over an in-memory `Map`. A draft survives the composer
unmounting and a navigation, but not a reload. Key it by context: `RoomCompose` uses
`room:${url ?? ""}:${h ?? ""}` and `EventReply` uses `reply:${event.id}:${parent?.id || ""}`.
The dictations in `tools/speech/dictation.ts` are keyed by draft key the same way, so a transcription can finish after
its composer has gone.

## Background sync (`src/app/core/sync.ts`)

The root layout calls `syncApplicationData()` once the session is restored and storage is ready,
and again after every app swap. `addSpace` in `tools/spaces` calls it after a space
is joined. Each call tears down the previous run.

`sync.ts` itself holds no syncs. Each is a function its owner hands to `registerSync` from its
`registerX`, started with the rest and restarted when login swaps the app:

- `registerRelays` (`core/relays.ts`): NIP-11 for the indexer and search relays
- `registerUser` (`core/user.ts`): the user's relay list and core lists (profile, follows, mutes,
  blossom servers, blocked and search relays, `Settings`), and their follows' follow and mute lists

- `registerSpaces`: NIP-11 for the user's spaces and the one on screen, the user's room list, and
  space content (a week of it, plus reactions and a one-per-kind sample for the space on screen)
- `registerRooms`: room metadata and deletions, the user's room membership and room-creation
  grants, the latest message per room, and admins, members, pins and join requests for the space
  on screen
- `registerMembership`: the relay member list and the user's own relay membership events
- `registerRoles`, `registerCalls`, `registerPinboards`: their kind for the
  space on screen
- `registerMessages`: gift wraps from the user's messaging relays, only when `shouldUnwrap` is on
- `registerBookmarks`: the user's bookmarks; `registerActivity`: what was done to the
  user's own notes, polled from their inbox relays every two minutes at a priority under the
  default, so the home stream and its badge read the repository rather than loading for themselves

The helpers these are built from live in `sync.ts`, except `syncUserList`, which is in `user.ts`, and `pullAndListen({relays, filters})`, which is welshman's `Sync` method: a negentropy
`Sync.pull` plus a live `limit: 0` request, returning the function that stops it.
`syncEach(store, start)` keeps one sync per key in a store, starting the new ones and stopping the
dropped ones. `syncUserList(load)` reloads one of the user's lists whenever their relay list
changes. A sync reads the pubkey once when it starts, since login triggers a fresh
`syncApplicationData`.

Space syncs run `syncEach` over `syncedSpaceUrls` (the user's spaces plus the one on screen) or
`currentSpaceUrls`, both from `@app/areas/spaces`, and `syncCurrentSpace(filters)` pulls a
fixed set of filters from the space on screen. Syncs that start together reach each relay as one
subscription, since welshman's `socketPolicyMultiplex` merges requests queued at the same time.

Background sync keeps badges, navigation, the inbox and notifications correct on any page. Data
that must be current app-wide belongs here. Data only one page shows is loaded by that page's
components; see flotilla-views.

## Mutations

A writer you build yourself is published through `PublishBuilder` (`src/app/tools/publish.ts`), as in `ThreadCreate.svelte`:

```typescript
const eventWriter = writer(Thread)
  .setContent(content)
  .setTitle(title)
  .addTags(...ed.storage.nostr.getEditorTags())

const publication = await new PublishBuilder(eventWriter)
  .schedule(scheduleAt)
  .toSpace(url)
  .toRoom(room)
  .shareToChat(shareToChat)
  .publish()
const error = await publication.getFatalError()

if (error) {
  return pushToast({theme: "error", message: error})
}
```

Without `toSpace`, the event goes to the writer's own routes. `toSpace(url)` sends it to the space and marks it protected when the space supports NIP-70, and `toRoom(h)` adds the room. flotilla-model's "Which relays an event goes to" says which one each kind needs.

Plugin mutators already return a `Command`: `roomLists.get().addRelay(url).then(publish)`, `rooms.get().addMember(url, room, pubkey)`, `reactions.get().react(event, content, ...)`, `deletes.get().deleteEvent(event)`. Their `update`-style methods go through welshman's `Edits`, which waits for the user's previous edit of the same event to be written and applies this one to the latest stored event, or makes it from nothing, without waiting for relays. The plugin's index shows the edit once it's rendered and published, so the control that asked for it shows the requested state itself until `publication.written()`. The publication is held, unsigned and unsent, until `Edits` has loaded the relays' copy: if that's newer than the one the edit was made on, the edit is made again on it and sent in place of the held one, and `command.rebased()` resolves to that publication; an edit made from nothing that no relay answered for fails and leaves the repository, so a list is never wiped by one made from nothing. An edit routed to no relay, as for a user with no relay list, isn't held and stays local. Publish the command in the same task, as `.then(publish)` does, since an edit left unpublished gives its turn to the next. A replaceable event you edit yourself goes through an `Edits` of its plugin, as in `Settings`.

Some call sites call `publisher.get().publish({event, relays, delay})` directly. Anything that
honours the `send_delay` window does, because `Command` cannot carry it: room chat
(`RoomChat.svelte`), and `publishComment` (behind both comment composers) and `publishRoomQuote` in
`spaces/rooms`. So do the push adapters and `ProfileDelete.svelte`. DMs go through
`wraps.get().publish({event, recipients})`, which returns a `PublicationGroup` (see `publishReaction` in `messages.ts`).
NIP-86 calls (`relayManagement.get().forUrl(url)`) don't go through the `Publisher`. They return
`{result, error}`, and the caller handles `error`.

### Optimistic updates, undo and status

- **Optimistic writes.** `Publisher` writes the event into the repository and tracks it against its
  relays when it is enqueued, so every derived store sees it immediately. Signing then swaps the
  unsigned event for the signed one, and `publication.event` follows it.
- **Undo.** `publication.abort()` while `canAbort()` holds (nothing has reached a relay yet) removes
  the event from the repository and from `history`. When `send_delay` is set, room chat shows a
  `PublicationToast` whose Cancel button aborts, and a comment carries the same Cancel in the
  `PublicationPending` row under it.
- **Editing.** Editing a message deletes it and republishes with the same `created_at` (see
  `RoomChat.svelte`).
- **Status in rows.** Rows look up `$publicationsByEventId.get(event.id) ?? noPublications` and
  pass `$publisher.merge(...)` to `PublicationStatus`, or to `PublicationFailure`, which retries per
  relay. A retry drops the publications it replaces from `history`, so the row shows the retry's
  outcome. `PublicationStatusOrDeleted` combines publish status with deletion.
- **Status in forms.** Forms await `getFatalError()`, which waits for the publication to settle and reports an error only when no relay accepted the event, and toast the message, as in the excerpt above. A refusal is reported ahead of a timeout.

## Other app-level stores

- **A join over registered sources.** `tools/activity.ts` merges the sources the areas register with
  `registerActivity` into `latestActivityByPath`, then derives `unreadPaths`, `unreadDots` and the
  counts. The home stream's chat and space rows (`areas/home/activity/stream.ts`) derive from the
  same two, so the stream matches the dots.
- **Singleton session state.** `spaces/calls` keeps the user's call in one writable, `callState`, a union over idle, joining, connected and reconnecting that the engine's current `CallSession` writes, beside the stores its LiveKit room feeds (`participantMediaState`, `speakingParticipants`, …).
- **UI signals.** `toast` in `navigation/toast.ts`, and `relaysPendingTrust` in `core/ingest.ts`.
- **A controller per flow.** `Nip46Controller` (`nip46.ts`) is a class a component instantiates.
  It holds the writables and actions for a multi-step flow.
- **Module-owned values.** `wallet` in `wallet.ts` persists itself to `ss` with
  `withGetter(synced(...))`.

## Runes and stores

Modules in `src/app` use svelte stores. The navigation modules read the open dialogs from
`page.state` in `$app/state`, SvelteKit's rune-based replacement for the deprecated `$app/stores`,
since that state has no store. `tools/checked.ts`, `tools/activity.ts`, `shell/analytics.ts` and `navigation/history.ts` read
`page` from `$app/stores` because they subscribe to it outside a component.

Component-local `$state` covers UI state that dies with the component. Everything else is a
store, consumed in components with `$store`.

## Where does this state belong?

Take the first answer that fits:

1. **It is an event, or derived from events.** It is already in the repository, or should be.
   Read it with a plugin or the `events` projections, and put the domain logic in a
   `derive*` function in the owning app module (`deriveUserRooms`). Don't copy it into a
   writable.
2. **It is a keyed collection of one kind, loaded by key.** Write a plugin. A generic kind goes
   upstream in `@welshman/app`. A flotilla-specific one is a `DerivedPlugin` here, exposed with
   `usePlugin` (`Settings`, `Commands`).
3. **It is bookkeeping for one identity.** Put it on a plugin instance (`Commands.pulled`) or in
   a policy, never in a module-level map that outlives login. Retry or resume logic around
   welshman behaviour is a fix for welshman instead.
4. **It is a preference.** If it follows the user, it is a `SettingsValues` field. If it is per
   device, it is a `synced` store in `kv`. A secret goes in `ss`.
5. **It is app-wide state that does not come from nostr.** Make it a writable in the owning app
   module (`callState`, `toast`, `relaysPendingTrust`).
6. **It must outlive a component but not a reload.** Use a module map, as `DraftKey` and the
   dictation registry do.
7. **It is one component's UI.** Use `$state` in the component.

## Related skills

- `flotilla-architecture`: the layer rules, what each `src/app` module is for, boot at a glance
- `flotilla-views`: routes, components, and how components load data and show state
- `flotilla-model`: spaces, rooms, NIP-43/29/86, which relays events go to, domain kinds
- `welshman-app`: `App`, plugins, `Command`, `Publisher`, `Network`/`Sync`, `Events`
- `welshman-store`: the repository (memory and SQLite) and tracker, `deriveEventsById`, `deriveItemsByKey`, `synced`, `throttled`, `withGetter`
- `welshman-domain`: the readers and writers behind `reader`, `writer` and `command`
- `welshman-net`: the socket policies under the app
