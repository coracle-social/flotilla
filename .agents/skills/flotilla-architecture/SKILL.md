---
name: flotilla-architecture
description: "Use this skill when deciding where new code belongs in flotilla: which layer (routes, app/components, app/shell, app/areas, app/tools, app/navigation, app/core, lib) or welshman package owns it, which src/app module to extend, or how a kind-based space feature is laid out across the layers. Also use it for the layer and import rules, path aliases, the boot sequence, platform-specific behavior (Capacitor, Android, iOS, Electron, PWA), the link-preview server, env and branding variables, the e2e harness, and the lint/check tooling."
---

# Flotilla architecture

Flotilla is a client-only SvelteKit app, built with `adapter-static` and an `index.html` fallback,
with `ssr = false` in `src/routes/+layout.ts`. The same build ships as a web app/PWA, inside
Capacitor for Android and iOS, and inside Electron for desktop. Welshman does almost all of the
nostr work. Flotilla's own code is app policy (what to sync, when to authenticate, what to show)
and UI.

## The layers

| Layer | Path | Import as | May import |
|---|---|---|---|
| Routes | `src/routes` | — | anything |
| App components | `src/app/components` | `@app/components/X.svelte` | `@app`, `@lib` |
| Shell | `src/app/shell` | `@app/shell/x` | areas, tools, `@app/navigation`, `@app/core`, `@lib` |
| Areas | `src/app/areas` | `@app/areas/x` | tools, `@app/navigation`, `@app/core`, `@lib`; never another area |
| Tools | `src/app/tools` | `@app/tools/x` | other tools, `@app/navigation`, `@app/core`, `@lib` |
| Navigation | `src/app/navigation` | `@app/navigation/x` | `@app/core`, `@lib` |
| Core | `src/app/core` | `@app/core/x` | `@lib` |
| Lib | `src/lib` | `@lib/x` | external packages only |

`svelte.config.js` defines the aliases `@src`, `@app`, `@lib` and `@assets`. Use `@lib`, not
SvelteKit's built-in `$lib`, which also resolves. There is no barrel file, so import each
component by its path (`@lib/components/Button.svelte`), not from `$lib/components` as the
AGENTS.md example has it. Icons come from `@assets/icons/<name>.svg?dataurl`.

SvelteKit's `$app/*` (`$app/navigation`, `$app/state`, `$app/stores`) is an external dependency,
unrelated to flotilla's `@app/*`. App modules use it freely, for example `navigation/dialogs.ts`,
`navigation/history.ts` and `core/sync.ts`.

### Why the graph is one-way

- `src/lib` stays reusable by other apps.
- `src/app` modules can be imported from anywhere (routes, components, other modules, the boot
  sequence) without pulling in UI.
- An `index.ts` only re-exports its directory's files and defines its `registerX`; files in the
  directory import each other directly, not through the index. AGENTS.md has the rule.
- Core and navigation never import shell, areas or tools. A module above them reaches into core through hooks (`registerSync`,
  `registerRetention`, `registerLogoutHandler`) from its own `registerX`,
  and `registerAll` in `src/app/index.ts` calls every `registerX`. The root layout calls
  `registerAll` first, and `core/app.ts` builds the `App` lazily after it.
  `flotilla-state` covers this under "App policies".

### Enforcement and exceptions

`scripts/layers.mjs` enforces the layers. It runs as `pnpm run check:layers` and in the pre-commit hook. It reads every import in `src`, including dynamic imports, re-exports and the `<script>` blocks of Svelte files, and it fails when:

- an import points to a higher layer;
- an area imports another area;
- code below components imports a component;
- core, tools, areas or shell imports `navigation/dialogs`, `navigation/toast`, `navigation/overlays`, `navigation/navigate` or `$app/navigation`, since code below components leaves the UI to its caller.

`src/app/index.ts` is exempt because `registerAll` calls into every layer.

`scripts/startup.mjs` keeps large modules out of the startup bundle. It runs as `pnpm run check:startup` and in the pre-commit hook. It follows the root layout's static imports, skipping `import type` and `export type`, and fails when they reach a module on its list, such as `livekit-client` or the icon catalog. It prints the chain of imports that reaches each one.

- **lib → app.** None. A lib component that needs app behavior takes it as a prop, or moves to
  `src/app/components`, as `IconInput` and its picker buttons did, and as `Link` did, which routes a
  click through `navigate`, with `PrimaryNavItem`, which renders it. Their CSS families stay in
  `lib/components`.
- **app → components.** None. `CallControlBar` passes the call engine's `toggleScreenShare` a function that opens `ScreenSharePicker`. The Electron screen-share adapter calls that function when the system has no picker of its own.
- Nothing under `src/app` or `src/lib` imports from `src/routes`.

## Top-level layout

| Path | What it is |
|---|---|
| `src/routes` | SvelteKit pages; the root `+layout.svelte` also runs the boot sequence |
| `src/app` | Flotilla's state, policies and feature logic, plus `components/` |
| `src/lib` | App-agnostic utilities and the design-system components |
| `src/app.css` | The stylesheet the root layout imports: the design system, then the app's CSS families |
| `src/assets/icons` | SVG icons |
| `static/` | Logo, PWA icons, fonts, sounds |
| `android/`, `ios/` | Capacitor native projects, with flotilla's own plugins and iOS share extension |
| `electron/` | Desktop shell on `@capawesome/capacitor-electron`; a separate npm project |
| `server.js` | Optional node server: serves `build/` and adds link-preview metadata |
| `e2e/` | Playwright suite against a real relay; start with `e2e/ARCHITECTURE.md` |
| `scripts/` | Build, desktop, version-bump and welshman-linking scripts |
| `docs/feature_matrix.html` | Standalone feature matrix page |

## `src/app` by directory

`src/app/components` is flat except for `hosting/`, `editor/` and `flows/`. `editor/` binds `lib/editor` to the app: `makeComposer` (`composer.ts`) with names, uploads, searches and mention linking, drawn by `Composer.svelte` with its popup, cards and suggestion rows, and the article toolbar. `flows/` holds the UI that several components share or that a route or the root layout starts: `share.ts` (sharing an event, native shares and the Android share intent), `compose.ts` (`shareTo`, which opens a room or conversation with a share waiting in its composer), `quotes.ts` (`goToQuote`, `quoteEvent`), `messages.ts` (`openMessages`, which asks for messaging relays first), `readAloud.ts` (`readEventAloud`, which asks to leave a call first) and `deepLinks.ts`. It also holds the CSS families for app
concepts (`conversation.css`, `room.css`, `role-badge.css`, `space-menu.css`), which
`src/app.css` imports. `flotilla-views` covers component conventions.

**`core/`: the app, session and background machinery**
- `app.ts`: the `App` store, `appPolicies`, `fromApp`
- `user.ts`: `user`, `deriveUserItem`, the user's own entries (`userProfile`, `userRelayList`,
  `userFollowList`, `userMuteList`, `userSearchRelayList`, `userSearchRelayUrls`, `userRoomList`,
  `userSpaceUrls`, and `activeSpaceUrls`, which is the platform's relays when configured), `syncUserList`,
  and the sync of the user's lists and their follows' lists
- `plugins.ts`: `usePlugin` and the plugin stores (`profiles`, `rooms`, `events`, …)
- `domain.ts`: the `reader`/`writer`/`command` shortcuts
- `session.ts`: the `session` store, `login`, restoring the saved session at boot, `logout`, and
  `registerLogoutHandler`
- `dufflepud.ts`: `dufflepudUrl`, the server the user chose, or empty when it's off, and the app
  policy that keeps it and welshman's `config.dufflepudUrl` in step with the settings
- `ingest.ts`: what the app accepts from a relay. It checks signatures, lets a relay in
  `trusted_relays` strip them, and holds back unsigned events from any other in
  `relaysPendingTrust` until the user decides
- `auth.ts`: NIP-42. `shouldAuth` decides which challenges the app answers on its own, and
  `authenticate(url)` authenticates on demand and explains a failure
- `database/`: `EventDatabase` (`client.ts`), the signed-in user's events in SQLite, with
  `registerRetention` (`rules.ts`) for what it keeps; `worker.ts` serves it, upgrading a database
  from before welshman kept retention and plugin items (`legacy.ts`)
- `storage.ts`: `kv`/`ss` (Capacitor Preferences and SecureStorage), `openRepository`, and the
  per-user cache of everything that isn't an event, in the same database
- `sync.ts`: `syncApplicationData`, `registerSync`, and the helpers registered syncs are built
  from (`syncEach`)
- `settings.ts`: the `Settings` plugin over encrypted app data, plus notification settings
- `sources.ts`: `Sourced`, an event and the space a view read it from (none for the network), built from a read with `fromSpace` and `fromNetwork`; `sourceEvent`, the one rule for which space an event is in once its read is lost: a room event is a space's, and an event outside a room is one only when the space has a page for it (`MESSAGE`, `CONTENT_KINDS` and comments on either, by `getActivityTarget`), since a space relay may also be an outbox; `getSourceRelays`, the relays to point at a sourced event; `isNetworkEvent`; `CONTENT_KINDS`, the kinds with a section of their own in a space; and `deriveEventsFrom`/`deriveEventFrom`, what a view reads from a space or the network
- `relays.ts`: `deriveRelayAccess(url)`, the one answer to whether the app can use a relay and why
  not, built from the socket, its auth, whether the relay keeps refusing requests, and pending trust; plus the
  policy that keeps blocked relays closed
- `publications.ts` (publish status by event id), `signer.ts` (`signerRequests` and
  `signerHealth`, folded from the `Logger`'s `"signer"` messages), `notify.ts`
- `env.ts`: every `VITE_` value, parsed
- `nip46.ts`
- `pomade.ts`: email login through pomade, the pomade session type, and deactivating the session on
  logout
- `logger.ts` (log capture and sending), `device.ts` (a device id)

**`navigation/`: routing**
- `define.ts`: `defineRoute`, typed against SvelteKit's generated `RouteId` and `RouteParams`
- `pages.ts`: a route object per page (its path, params and title), `makeContentPath`,
  `getPageTitle`, and the relay and conversation codecs
- `locations.ts`: where an event lives (`getEventPath`, `getEventDestination`) and permalinks
- `dialogs.ts`: `pushModal`, `popModal`, `clearModals` and the dialog stack in page state
- `overlays.ts`: the note overlay, carried in the url as `?note=`, and `goToEvent`, which goes to an
  event's page or opens it as a note
- `toast.ts`: `pushToast`, which shows one toast at a time
- `navigate.ts`: `navigate`, which gives dialog entries back before it moves, and `goToSpace`,
  `goToMovedSpace`, `goToHome` and `goToMessages`
- `history.ts`: the last page per space and in messages, the paths built from them
  (`makeSpaceEntryPath`, `getHomePath`, `getMessagesPath`), and `currentSpaceUrls` (the space on screen) and `syncedSpaceUrls` (the user's
  spaces plus that one, which space syncs run over)

**`areas/spaces/`: the spaces area**

The app's sections are DMs (`areas/messages.ts`), spaces (`areas/spaces/`), the home page (`areas/home/`),
hosting (`areas/hosting/`, with its own auth) and bookmarks (`areas/bookmarks.ts`). Each space concern is a module under `areas/spaces/`:

- `spaces/activity.ts` (each space's latest activity per room, chat and content item, registered with `tools/activity.ts`)
- `spaces/sync.ts` (`syncCurrentSpace`, the space-wide relay and content syncs) and
  `spaces/reactions.ts` (reacting inside a space). `spaces/index.ts` registers the syncs and
  retention.
- `spaces/rooms/`: chat rooms. `room.ts` (one room's type, name and members), `lists.ts` (reordering the user's spaces, and a space's rooms the user has and hasn't joined), `permissions.ts`,
  `search.ts`, `transcript.ts` (grouping a room's messages into rows), `sync.ts`,
  `membership.ts` (joining and leaving a room, room invite codes), `pins.ts`, `commands.ts`
  (NIP-CD slash commands)
- `spaces/membership.ts`: joining and leaving a space, and whether someone is a member
- `spaces/invites.ts`: making and parsing invite links
- `spaces/payments.ts`: relay fees, checkout, and the paid-space gate
- `spaces/management.ts`: NIP-86 admin checks and bans; `roles.ts` and `actionItems.ts` (the admin
  review queue)
- `spaces/calls/`: `state.ts` (call state), `participants.ts`, `layout.ts` (the video layout and spotlight), `endpoint.ts` (the relay's LiveKit endpoint), `engine.ts` (LiveKit join, leave and end, devices, the video tiles a call shows), `controls.ts` (the engine's operations as async functions that load the engine on first use), `errors.ts` (`CallError`, whose message is the toast a component shows, and the errors that extend it), `events.ts` (`onCallEvent`, for what happens in a call that no caller waits on, which `CallNotices` and `CallReactions` present), `reactions.ts`, `screenShare/`. Everything but `engine.ts` stays free of livekit values, since the root layout loads `calls/index.ts`. Components call the engine through `controls.ts`. Only `VideoCallContent` imports `engine.ts`, for the tile helpers, and the room page loads it.
- Content types: `spaces/articles.ts`, `calendar.ts`, `classifieds.ts`, `goals.ts`,
  `pinboards.ts`, and `reminders.ts` (the calendar's reminder source, the events the user attends or hosts, and `setEventReminders`, which the RSVP and event forms call)

**`tools/`, `areas/` and `shell/`**

- `tools/`: `interactions/` (`interactions.ts` has the filters for what answers an event, reactions and replies, and `loadReactions` and `loadReplies`, which batch every row's request into one load per relay so rows read the answers from the repository; `stats.ts` counts a note's comments, reactions, reposts and zaps from the repository; `reactions.ts` has the reaction writer the spaces build on and the reactions sent outside a space), `notes.ts` (kind 1 notes and the comments under any event: `loadNote`, `deriveNote`, `loadThread` and `deriveReplies` load a note, its thread and the comment tree under it from the relays its ref points at, and `makeNoteResolver` loads in the background, in batches, the notes a list names but doesn't hold), `activity.ts` (the latest activity per path, joined from the sources each area registers with `registerActivity`, and what is unread: `unreadPaths`, `unreadDots`, which the nav's dots draw, and the counts), `drafts.ts` (`DraftKey`, unsent form values held in memory), `wallet.ts` (wallet,
  invoices), `theme.ts` (`colorFor`, the active theme and font size), `uploads.ts` (Blossom, image
  compression), `render.ts` (events as
  plain text or a one-line summary, for push notifications and reading aloud), `content.ts`
  (`getPublishedTimestamp`, when content went out, and `partitionByActivity`, which the
  list pages use to sort a kind by latest comment), `feeds/` (lists that page as you scroll, each started once with its parameters: `timeline.ts` is the core, the events `kept.ts` keeps from a welshman projection for some relays and the floor down to which they're complete, paged by the walks in `windows.ts`, which also asks the relays for one time range; `relay.ts` is one relay's timeline in strict order, `author.ts` pages a set of authors in groups over their outboxes, `calendar.ts` walks calendar events by day in strict order, `network.ts` builds the home Network tab's feed and a profile's in append-only order, from the cards `cards.ts` groups from notes, replies and follows' interactions, filtered by the persisted toggles in `facets.ts`), `targets.ts` (what an event is about: what a
  reply answers, a reaction reacts to, a zap zaps), and `alerts/` (which events alert, the user's
  alert settings, and `stream.ts`, the in-app stream of alerting messages), `publish.ts`
  (`PublishBuilder`, which publishes a writer with optional scheduling, space and room addressing, a send delay, modifiers and a chat quote; `prependParent`, `publishComment` and `publishRoomQuote`; `publishRoomList`, which adds the indexers the space browser reads room lists from; and `ScheduleError`, what a scheduled chat message throws when the relay refuses it), `quotes.ts`, `share.ts` (the `Share` type and
  `pendingShare`, the share a room or conversation's composer picks up), and `people/`
  (`people.ts` has display names for any list of pubkeys and `bootstrapPubkeys`, and `muting.ts`
  has `isEventMuted` and `derivePubkeyMuted`, and `pins.ts` has a person's pinned notes), and `checked.ts` (what has been read, per path, synced
  to dufflepud, with `isChecked`, the rule for reading it, and `holdChecked`, which keeps a path
  unread while it's on screen), and `audio/` (speech to text and text to speech: `providers.ts`
  builds the voice providers with the user's settings, `stt.ts` holds a composer's dictation, kept
  across navigation and sent as a voice note or transcribed, and `tts.ts` holds the message being
  read aloud. Both return the provider to set up when none is ready, and `components/flows/voice.ts`
  opens its prompt), `push/` (`push.ts` picks a `PushAdapter` from `adapters/`, each made by a `create*Notifications` factory, `actions.ts` holds the user's actions, `relaySubscriptions.ts` keeps the NIP-9a subscriptions on each relay, `taps.ts` opens what a tapped notification names, and `server.ts` talks to the push server's HTTP API), and `reminders.ts` (scheduled push reminders: areas register a `ReminderSource` with `registerReminders`, which says whether the user wants its reminders and loads what is coming up, and `syncReminders`, started by the root layout, rebuilds every schedule when the push subscription or the settings change)
- `areas/`: `spaces/` (above), `hosting/` (the relay hosting service: `model.ts` has the backend's types and the rules and formatting over them, `api.ts` the authenticated requests, and `hosting.ts` the `Hosting` plugin, which holds the tenant's plans, relays and billing, with `followHostedRelay`, which moves the room list when a hosted relay's address changes), `messages.ts` (DM conversations, the gift-wrap sync and `shouldUnwrap`, and the conversations' activity), `home/` (the home page: `activity/` builds the Recent stream's rows, which are `ActivityItem`s of three types, a chat at its latest message, a space's unread content and what was done to one of your notes, with `model.ts` the pure part, `sync.ts` polling your inbox relays for what tags you, and `stream.ts` the stores the stream renders, `activityItems` and `activityCounts`; `healthChecks.ts` is the page's account checklist; `index.ts` defines `registerHome`), and `bookmarks.ts` (bookmark folders and search)
- `shell/`: `badges.ts` (the app icon badge, drawn from the unread count), `analytics.ts` (Plausible pageviews), `loading.ts` (the page loading bar),
  `signer/signerAlerts.ts` (the toast that offers help when the signer stops answering),
  `downloads.ts` (saving files the native app's web view downloads)

A content kind gets a module under `src/app/areas/spaces/` only when it has non-UI logic to hold. Polls and
threads have none; their components use domain readers directly.

## `src/lib`

Lib code is app-agnostic. It may use svelte, SvelteKit, Capacitor and welshman, but never `@app`,
env, or the `App` instance. A good test is whether it would work unchanged in another nostr
client.

Lib code takes app state as options only when that makes it reusable. The push adapters and the hosting client each bind one platform or service to app state and have no other user, so they live in `tools/push/` and `areas/hosting/`.

- `util.ts`: small helpers (`errorMessage`, `buildUrl`, `normalizeTopic`, `makeCommentFilter`)
- `media.ts`: content types, a url's `imeta` tags, `isImageUrl`, and decrypting an encrypted
  attachment
- `html.ts`: DOM helpers such as `isMobile`, `createScroller`, `copyToClipboard`
- `icons.ts` (the icon picker's options, globbed from `@assets/icons`), `markdown.ts`
  (`markdownToText`), `keyboard.ts` (`syncKeyboard`, which marks the body `keyboard-open` while the native
  keyboard is up)
- `pager.ts`: a `Pager` (the load state of one direction of a list, and the `page`/`settle` actions a scroll container drives), a `Walk` (one direction through time as data) and `makeWalkPager`, which pages it, `combinePagers`, and `followScroll`, which binds a pager to a scroll container
- `order.ts`: the two orders a feed shows its items in. `strictOrder` sorts on every change, for chat rooms, the calendar and the space boards. `appendOnly` keeps each item where it was first shown, adds each new batch after the rest, and adds nothing newer than the feed's start, for the network and profile feeds, so they never reflow above the reader
- `audio/`: `recorder.ts` (recording from the microphone), `devices.ts` (device lists and a live
  input level), `codec.ts` (decoding to mono samples at a model's rate, and WAV encoding),
  `playback.ts` (keeping Android awake while media plays), and `voice.ts` with `providers/` (the
  voice provider contract, `resolveVoiceProvider`, and the on-device and OpenAI-compatible API providers,
  configured with options). Speech to text takes a `File`, and text to speech returns one
- `push/permission.ts`: the push permission states and the message for each
- `stt/`: the on-device stt model (Whistle over a wasm engine, run in a worker), its download and
  cache, and `transcribeLocally`
- `tileGrid.ts` (the call grid's geometry), `location.ts` (place search, geohashes and a profile's
  location)
- `currency.ts`, `transition.ts`, `implicit.ts` (hands state from one page to the next)
- `test/`: the DEV-only hooks the e2e harness injects through
- `components/`: the design system, entered through `theme.css` (see `flotilla-views`), which
  `src/app.css` imports ahead of the app's own CSS families

## Boot sequence

`src/routes/+layout.svelte` runs the boot sequence. It calls `registerAll()` first, so every
`AppPolicy`, retention rule and sync hook is in place before anything calls `app.get()`. `applySavedTheme()` stamps the last theme and font
size from `localStorage` before first paint. Then, in order:

1. `restoreSession()` restores the saved session, if there is one, which builds a user-scoped
   `App` through `login`.
2. It awaits `.ready` on the `synced` stores boot reads (device, wallet, push and notification
   settings, `shouldUnwrap`, `forceHealthChecks`).
3. It waits for storage, then `setupDeepLinks()` listens for warm-start links and handles a
   cold-start one.
4. Each long-running subscription goes onto one `unsubscribers` list: `setupHistory`,
   `syncApplicationData`, `setupShareIntents`, `syncKeyboard`, badges, `Push.sync()`,
   `syncSignerAlerts`, and `syncTheme`, which mirrors the theme stores back to `localStorage`.

When login swaps in a new `App`, the layout runs `syncApplicationData` again. Routes render inside
`AppContainer`, behind the login gate, and `ModalContainer` renders outside it. `flotilla-state`
covers the gate, login and logout.

## Platform layer

One web build runs in several shells:

- **Web/PWA.** `SvelteKitPWA` in `vite.config.ts` generates the service worker and manifest,
  except when `FLOTILLA_DESKTOP=1`. `src/service-worker.js` only claims clients.
- **Android/iOS.** Capacitor wraps `build/` (`capacitor.config.ts`). `scripts/build/app.sh` runs the
  web build, `cap sync`, and native asset generation.
- **Desktop.** `electron/main.ts` starts the Capawesome Electron platform, driven by
  `scripts/desktop/build.sh` and `scripts/desktop/dev.mjs`.
- **`server.js`.** A Hono server that serves `build/`. For `/join` and `/spaces/...` URLs it
  rewrites the OpenGraph tags from the relay's NIP-11 document, fetched through welshman's
  `Relays`. `vite.config.server.ts` bundles it and the `Dockerfile` runs it. It is not an API, and
  the app works from any static host.

Platform checks call Capacitor directly. There is no wrapper module:

```ts
export const ENABLE_ZAPS = Capacitor.getPlatform() !== "ios" // src/app/core/env.ts
export const ENABLE_HOSTING = Capacitor.getPlatform() !== "ios" // src/app/core/env.ts

if (!Capacitor.isPluginAvailable("Keyboard")) return noop // src/lib/keyboard.ts
```

The iOS flags exist because of App Store payment policy, so anything that takes money checks
`ENABLE_ZAPS`, `ENABLE_PAID_SPACES` or `ENABLE_HOSTING`. `isMobile` from `@lib/html` detects a touch screen and says
nothing about the platform.

Flotilla's own native code:

- `android/app/src/main/java/social/flotilla/`: `AndroidPushFallbackPlugin` and its worker (push
  without FCM), and `ShareIntentPlugin`. `MainActivity.java` registers them, and JS binds them with
  `registerPlugin` (`push/adapters/android.ts`, `components/flows/share.ts`).
- `ios/App/ShareExtension/`: the extension can't call into the app, so it opens a
  `flotilla://share` URL. `handleDeepLink` in `src/app/components/flows/deepLinks.ts` passes that to
  `shareFromNative`.

`src/app/tools/push/push.ts` chooses an adapter at runtime: the Android polling fallback, Capacitor
`PushNotifications` (FCM/APNs through `PUSH_SERVER`), Electron's desktop notifications, or web notifications. The F-Droid build swaps `adapters/capacitor.ts` for `fdroid/overlay/capacitor.ts`, which has no push plugin to call.

## Env and branding

`src/app/core/env.ts` reads the `VITE_` values and exports them as typed constants, with relay lists
parsed by `fromCsv` and `normalizeRelayUrl`. In DEV each lookup checks `window.__TEST_ENV__` first,
which lets the e2e harness point a browser at its own relays. Elsewhere, only `logger.ts` and the
about page read a `VITE_` value (`VITE_BUILD_HASH`); other `import.meta.env` reads are `DEV`
guards.

- `.env` is committed and holds working defaults. `.env.local` (gitignored) overrides it. There is
  no `.env.template`, though AGENTS.md and the README refer to one.
- Env is read at build time. `scripts/build/web.sh` sources `.env` without overwriting variables
  already set, then fills the `{NAME}`, `{URL}`, `{ACCENT}` and `{DESCRIPTION}` placeholders from
  `src/app.html` in `build/index.html`. `server.js` reads `VITE_PLATFORM_NAME` and
  `VITE_PLATFORM_DESCRIPTION` at runtime.
- A non-empty `VITE_PLATFORM_RELAYS` turns on platform mode, which disables space browsing and
  makes the first platform relay the home page (`getHomePath` in `navigation/history.ts`, `PrimaryNav`,
  `sync.ts`).
- `VITE_THEME`, exported as `FL_THEME`, selects the design preset in
  `src/lib/components/theme.css`.
- `VITE_HIDE_NOSTR`, exported as `HIDE_NOSTR`, hides protocol details: relay addresses and relay
  settings, npubs, NIP-05 addresses, event and profile JSON, and nostr explainers. A space named by
  its address goes through `RelayLabel`, which shows its name instead when the flag is set.
- The native app name is hard-coded in `capacitor.config.ts` (`appName: "Flotilla"`), outside the
  env system.

To add a variable, give it a default in `.env` and export a parsed constant from `env.ts`. If it
names a relay or host, the e2e harness has to override or mock it (see "Containment" in
`e2e/ARCHITECTURE.md`).

## Tooling and tests

- `pnpm run lint` runs prettier and eslint over `src`, `e2e` and the configs, `pnpm run check`
  runs svelte-check, and `pnpm run format` formats changed files.
- `.husky/pre-commit` runs lint and check, and refuses to commit while a `link:` override is in
  place. CI (`.gitea/workflows/ci.yml`) runs lint, check and the Electron TypeScript build, plus a
  full build on pushes to `dev`.
- Flotilla has no unit tests. `e2e/` is a Playwright suite against a real caravel relay in
  Docker; `e2e/ARCHITECTURE.md` explains the harness and `e2e/USER_STORIES.md` lists the stories the specs
  cite. Agents don't run it. Its only footprint in the app is `src/lib/test/`.
- `scripts/link-deps.mjs` links `../welshman/packages/*` by writing temporary `link:` overrides
  into `pnpm-workspace.yaml`, installing, and restoring the file. Without those overrides welshman
  comes from the registry, so read its source under `node_modules/@welshman/*/dist`, or in
  `../welshman` when that checkout matches the installed version.

## Principles behind placement

**Check welshman before writing flotilla code.** Several commits replace app code with welshman
primitives: `tools/render.ts` uses welshman's `summarize` (`9b0d8a55`), `spaces/actionItems.ts` uses
`rooms.get().pendingJoins` (`3d66fb31`), and `spaces/rooms` uses the membership helpers (`847d8984`).

**When welshman lacks something, add it there.** The maintainer also maintains welshman, so a
missing primitive goes upstream rather than into an `@app` workaround. The `Command` and
`Pinboard` kinds live in `@welshman/domain`, and flotilla's `spaces/rooms/commands.ts` and `pinboards.ts` only
consume them. Expect rejection for app-level retry loops, liveness heuristics, or registries that
duplicate what `@welshman/net` already tracks.

**Add indirection only when it pays for itself.** `core/domain.ts` exports the `reader`, `writer` and
`command` shortcuts because "almost every read or write goes through one of them". Platform checks
stay inline rather than going through a platform module, and `drafts.ts` is a module-level `Map`
rather than a persisted store.

## Placement guide

Code that works for any nostr client starts in welshman, linked in with `scripts/link-deps.mjs`.
`src/app` is the fallback for code that names a flotilla concept, such as spaces, the platform or
settings.

- **Parsing or building a nostr kind, or reading what a relay says about one** →
  `@welshman/domain` (`MuteListReader.match`, `readJoinRefusal`, `getTargetRef`), used through
  `reader` and `writer` from `@app/core/domain`. See `flotilla-model` ("Adding a kind") and
  `welshman-domain`.
- **A kind number, a tag spec, a key or NIP-19 encoding** → `@welshman/util`.
- **A signer's requests, timeouts and errors** → `@welshman/signer`.
- **A keyed collection of one kind** → a plugin in `@welshman/app`; a `DerivedPlugin` in
  `src/app`, exposed with `usePlugin`, only for a flotilla kind. See `flotilla-state`.
- **A relay or network policy** (what to ingest, when to AUTH, which sockets may open) →
  `@welshman/net` or `@welshman/app` when any client would want it; an `AppPolicy` registered by
  the module that owns the concern when it turns on spaces, platform relays or settings, using
  `pool.addSocketPolicy` for a socket policy. See `flotilla-state` and `welshman-net`.
- **Non-UI logic** (scoring, filtering, stores keyed by URL), with no component imports →
  `@welshman/app` or `@welshman/store` when it knows only relays, pubkeys and events. Otherwise
  `src/app/areas/<area>` when one section of the app owns it, `src/app/tools` when several areas
  build on it, `src/app/shell` when it spans areas or serves the whole app from the root layout,
  and `src/lib` when it needs nothing from the app once its dependencies are passed in.
- **A space section for a kind** → the kind in `@welshman/domain`, then a route under
  `src/routes/spaces/[relay]/`, with the kind in `CONTENT_KINDS`. The walkthrough below names every
  file involved, and `flotilla-model` ("Adding a kind") and `flotilla-views` ("Adding a space
  content page") have the checklists. Add the section to the regexes in `server.js`, or its link
  previews are titled as a room.
- **A preference** → a `SettingsValues` field in `settings.ts` if it follows the user, or a
  `kv`/`ss` store if it belongs to the device. See `flotilla-state`.
- **Data every joined space needs locally** → a `registerSync` from the sub-feature's `registerX`,
  usually `syncEach(syncedSpaceUrls, …)` or `syncEach(currentSpaceUrls, …)`. Data that
  one page needs is loaded by that page. See `flotilla-state` and `flotilla-views`.
- **A modal or dialog** → `src/app/components/<Name>.svelte`, opened with `pushModal`. See
  `flotilla-views`.
- **A generic UI primitive** → `src/lib/components/<Name>.svelte` with a CSS family file next to it
  (`Button.svelte` and `button.css`), and no `@app` imports. See `flotilla-views`.
- **A non-nostr HTTP service** → its own module with typed request functions, a typed error class
  and a base URL from env, as in `areas/hosting/api.ts` (`hostingFetch`, `HostingError`,
  `HOSTING_BACKEND_URL`).
- **A native capability** → JS in `src/lib/<capability>.ts`, or `src/app/tools/<capability>.ts` when it
  needs app state, with inline `Capacitor` checks and a web fallback. If no Capacitor plugin fits, write one under
  `android/app/src/main/java/social/flotilla/`, register it in `MainActivity.java`, and bind it
  with `registerPlugin`. An iOS extension reaches the app through a `flotilla://` deep link.
- **A deployment setting** → a `VITE_` variable (see Env and branding).
- **Startup wiring** → a `setup*` or `sync*` function in the owning module that returns an
  `Unsubscriber`, called from the root layout (`setupHistory`, `syncKeyboard`, `Push.sync`).
- **A module's contribution to core** (background sync, what storage keeps, logout cleanup) → a
  `registerX` in the module that calls core's hooks, added to `registerAll` in
  `src/app/index.ts`.

## Walkthrough: classifieds

Classifieds (NIP-99, kind 30402, `CLASSIFIED`) touch every layer and follow current conventions
(`e6ce3e5e` is their redesign). Polls, goals, threads and calendar have the same shape without the
app module.

**Domain.** `Classified` in `@welshman/domain` pairs a `ClassifiedReader` (`title()`,
`summary()`, `price()`, `status()`, `images()`, `topics()`) with a `ClassifiedWriter` that has the
matching setters.

**Kind registries.** `CONTENT_KINDS` in `src/app/core/sources.ts` drives sync, notifications, push,
search and the space nav entry. The kind also appears in the noun switch in `HomeActivity`, the kind dispatch in
`NoteContent.svelte` and `NoteContentMinimal.svelte`, the `classifieds` and `classified` routes
and `makeContentPath` in `navigation/pages.ts`, `NIP46_PERMS` in `nip46.ts`, and the section regexes in `server.js`.
`NIP46_PERMS` leaves out polls, articles and goals, so listing a new kind there is optional.

**App module.** `src/app/areas/spaces/classifieds.ts` holds the listing logic the page would otherwise inline
(`deriveTopicCounts`, `getStatus`, `matchesTopic`, `matchesQuery`). Each is a
small function over a domain reader:

```ts
export const getStatus = (event: TrustedEvent) => reader(Classified)(event).status() ?? "active"
```

**Components.** `ClassifiedForm` builds and publishes the event, and `ClassifiedCreate` and
`ClassifiedEdit` wrap it, supplying only the header. The list page and `ComposeMenu` open
`ClassifiedCreate` as a modal. From a room, `ComposeMenu` sets `shareToChat`, which also quotes the
new listing into the room. Its `ContentActions` row opens `ClassifiedEdit` through `editForm`. `ClassifiedItem` is the
card, and `NoteContentClassified` renders a listing wherever `NoteContent` is used.

**Routes.** `src/routes/spaces/[relay]/classifieds/+page.svelte` loads listings and their comments
with `makeSpaceFeed` and filters them with the `classifieds.ts` helpers. `[address]/+page.svelte` reads
one listing with `$events.one(address, [url]).$`.

Articles are composed on a full page (`spaces/[relay]/articles/create`, whose
`pages.articleCreate` route carries `h` and `shareToChat`) instead of in a modal. The page decodes
them from its route and renders `ArticleForm`.

## Related skills

- `flotilla-state`: the `App` instance and plugins, policies, persistence, sync, publishing
- `flotilla-views`: routes and layouts, components, modals, loading data from components
- `flotilla-model`: spaces as relays, NIP-29 rooms, NIP-86 management, content kinds, routing
- `welshman`: overview of the packages
- `welshman-app`: `App`, `use()`, `AppPolicy`, `DerivedPlugin`, commands and the `Publisher`
- `welshman-domain`: readers, writers, and adding a kind
- `welshman-net`: the pool, sockets and socket policies
- `welshman-util`: kind constants, tag specs, `RelaySelection`
