## Project Overview

Flotilla is a Nostr "relays as groups" community chat client. It implements NIP-29 (relay-based groups) to create Discord-like spaces (servers) and rooms (channels).

**Tech Stack:**

- SvelteKit 5.48+ with TypeScript 5.9+
- Capacitor for cross-platform (Web/PWA, Android, iOS)
- TailwindCSS for styling
- Welshman library suite for Nostr protocol
- SQLite (sqlite-wasm in a worker, over OPFS) for events and the app's local caches
- Vite for building

**Key Concepts:**

- **Spaces** - Relays used as community groups (like Discord servers)
- **Rooms** - NIP-29 groups within spaces (like Discord channels), identified by `h`
- **Messages** - Direct message conversations (NIP-04/NIP-44 encrypted)

## Architecture & Dependency Graph

The project follows a **strict acyclic dependency hierarchy**:

```
routes/                    (top layer - can depend on anything)
  ↓
app/components/            (the only layer that imports app components; editor/ and flows/ live here)
  ↓
app/shell/                 (spans several areas, or serves the whole app from the root layout)
  ↓
app/areas/                 (one section of the app each; never imports another area)
  ↓
app/tools/                 (building blocks shared by areas; may import other tools without a cycle)
  ↓
app/navigation/            (routes, dialogs, overlays, toasts, history)
  ↓
app/core/                  (the App, plugins, session, storage, sync, settings, env)
  ↓
lib/                       (stateless and configurable; can only depend on welshman and external libraries)
  ↓
welshman                   (bottom layer, edited alongside flotilla through scripts/link-deps.mjs)
```

Each layer imports only its own layer and the layers below it. Lib code takes what it needs from the app as options, and a tool is usually the app's binding of a lib module to app state.

Welshman is flotilla's own bottom layer, not a third-party library. Code that names no flotilla concept (spaces, the platform, settings), such as a kind, a tag, a relay's reply or a signer's behavior, goes there first and is linked in with `scripts/link-deps.mjs`.

`lib/editor`, the textarea composer, is written as a third-party library that will become `@welshman/editor`. It imports only its own files and the packages listed in `scripts/layers.mjs`, the app reaches it only through its index, and its tests run on their own with `pnpm test:editor`.

Code below components returns its result and leaves the UI to its caller. `app/components/flows/` holds the UI that several components share, or that a route or the root layout starts, such as sharing, deep links and the guarded way into messages: a flow maps that result to a dialog, a toast or a navigation, holds no state, and is imported only by components and routes. UI with one component caller goes in that component.

A failure of an action the user started is thrown as a `UserError`, never toasted below components. A background event no caller waits for, such as a dropped call, is exposed as state or as an event like `onAlert`, and a component mounted in `AppContainer`, or a flow the root layout starts, presents it. Sounds are presentation, as `NewNotificationSound` is. What a library or the platform needs in the document stays with the code that owns it: the hidden `<audio>` elements LiveKit attaches for remote tracks, the theme's attributes, a reload after logout, focusing the window for a notification.

A module reaches into a lower layer through hooks such as `registerSync` and `registerRetention`, called from its own `registerX`, which `registerAll` in `src/app/index.ts` calls before the app is built. A tool that collects data from several areas defines a hook of the same kind, such as `registerActivity` or `registerReminders`, and each area registers with it. The tool then imports no area. `pnpm run check:layers` checks every import against this graph.

An `index.ts` holds nothing but exports and initialization: it re-exports the files in its directory and defines the directory's `registerX`. Code goes in a file named for what it does. Files inside a directory import each other directly, never through their own index, which would make an import cycle. A directory without a `registerX` has an index only when its callers use several of its files, as with `areas/hosting`. Otherwise callers import the file they use.

**Import Ordering Convention (CRITICAL):**
Always sort imports by dependency level:

1. Third-party libraries first
2. Then `lib/` imports
3. Then `app/` imports

Example:

```typescript
import {derived} from "svelte/store"
import {throttle} from "throttle-debounce"
import {Profiles} from "@welshman/app"
import {Dialog} from "$lib/components"
import {app} from "@app/core/app"
```

## Cleanup Pass

These are the things that most often get fixed by hand after the fact. Go through
them before handing work back. The full style reference is under Development
Conventions below.

- **Comments** — a comment is one line, for a genuinely surprising thing: a workaround, a constraint imposed by a backend or platform, an invariant that isn't visible from the code in front of you. Never comment props, never restate what the next line does, never justify an ordinary decision. Where one line can't hold it, the argument belongs in the pull request rather than in the code. If a small refactor would make the comment stale, don't write it.
- **Used once, inlined** — a derived value, helper, type, or named constant with a single use is indirection. Write `setTimeout(pollOnce, 3500)`, not a `POLL_INTERVAL` referenced twice in one file. Name something only when the name is what makes the code readable.
- **Positive conditionals** — prefer `if (ready) { ... }` over `if (!ready) return`. Nesting is fine; when it gets deep that's the signal the function is doing too much, so split it. Many early returns belong in validation or pipeline functions, not everywhere else.
- **Truthiness** — test values directly (`if (invoice.paid_at)`) instead of comparing against `null`/`undefined`, and put the truthy branch first in a ternary.
- **Standard names** — `loading` for in-flight state, `on*` for handlers bound to an event, a plain verb (`submit`, `save`) for the action itself. Use `{prop}` shorthand when the names match.
- **Errors** — toast a human-readable message and `console.error` anything unexpected. Never swallow an error you didn't anticipate. An error whose message is written for the user extends `UserError` from `lib/util.ts`, as `HostingError` and `ScheduleError` do, and is toasted without being logged. An async action with a spinner runs through `trackSubmit` from `components/flows/submit.ts`, which returns the `loading` store and the guarded action, toasts a `UserError`'s message, and logs and toasts anything else the action didn't catch.

## State Management

**Core Principles:**

- Use Svelte 4 **stores** for all state (NOT runes outside UI components)
- Everything hangs off the single `App` instance in `app/core/app.ts`. There are no welshman globals —
  reach features with `app.use(Plugin)`, which is memoized per app and cheap to call inline.
- `app/core/app.ts` also exports `fromApp`. The `user` store (with `.get()`), `deriveUserItem(plugin)`
  for the current user's entry in a keyed collection, and shared entries such as `userProfile` and
  `userFollowList` are in `app/core/user.ts`. The plugin stores are in `app/core/plugins.ts`, `reader`/`writer`/`command` in `app/core/domain.ts`, and the `session`
  store and `login` in `app/core/session.ts`.
- Most global state flows through the app's `repository` (unidirectional)
- Read events related to another event, such as its reactions and replies, from the repository with a filter. Fetch them with a batched loader called on mount, such as `loadReactions` or `loadReplies` from `tools/interactions`. Don't keep a separate index of events the repository already holds
- Query state with a plugin's `one(key)` / `index` / `all`, or `deriveEventsById` /
  `deriveItemsByKey` from `@welshman/store` against `app.repository`
- Update state by building a domain writer and publishing the resulting `Command`

**Projections:**

A `Projection<T>` is `{get(): T, $: Readable<T>}` — bind `.$` in markup, call `.get()` in
callbacks and hot paths.

**Publications** (`app.use(Publisher).publish`):

- Reduce UI latency by handling signatures and sending in background
- Return status that should be displayed to user
- Allow cancellation and error handling
- Immediately publish to local repository for optimistic updates
- A control shows the state it was asked for from the click, and keeps its spinner until `await publication.written()`, since `publish` returns before the repository holds the event and `settled()` waits on the relays
- Inline publishing is optimistic: the control updates from the repository and reports a relay failure afterwards. A form that closes when it's done is pessimistic: it awaits `getFatalError()` and stays open with the error when no relay accepted the event

## Nostr Integration

**Welshman Library Suite:**

- `@welshman/app` - The `App` instance and its plugins (Profiles, Rooms, Publisher, Router, …)
- `@welshman/domain` - A typed Reader/Writer pair per event kind, plus `Relay` and `Zapper`
- `@welshman/net` - Network layer (Pool, Socket, adapters, request/publish/pull)
- `@welshman/store` - Svelte integration (deriveEventsById, deriveItemsByKey, etc.)
- `@welshman/util` - Event utilities (kinds, tags, validation, the RelaySelection routing DSL)
- `@welshman/signer` - Signing abstraction (NIP-01, NIP-07, NIP-46)
- `@welshman/content` - Content parsing
- `@welshman/feeds` - Feed management

**Key NIPs Implemented:**

- NIP-01: Basic protocol
- NIP-44/59/17: Encrypted DMs
- NIP-07: Browser extension signing
- NIP-19: Bech32 encoding
- NIP-29: Relay-based Groups
- NIP-42: Relay authentication
- NIP-43: Relay membership
- NIP-46: Nostr Connect (remote signing)
- NIP-51: Lists and sets (bookmarks, mutes, pins)
- NIP-57: Lightning Zaps

## Development Conventions

**Component Parameterization:**

- Only pass entity identifiers (`url` for spaces, `h` for rooms)
- Derive all other data inside the component from identifiers
- Example: Don't pass `members` prop, derive it from `h` inside component

**CRITICAL Code Style Guidelines:**

- **No `null`** - only use `undefined`
- Never hard-code the app's name. The brand is a build-time `VITE_PLATFORM_*` variable, so user-facing copy interpolates `PLATFORM_NAME` from `@app/core/env`, and `PLATFORM_URL`, `PLATFORM_LOGO`, `PLATFORM_ABOUT` for the rest of it. Each is set by the deployment, so don't write a `"Flotilla"` fallback behind one either.
- Svelte 5 runes (`$state`, `$derived`, `$effect`) only in UI components
- `$derived(expr)` takes an expression, and `$derived.by(() => {...})` takes a block of statements. `$derived(() => {...})` stores the function itself as the value
- TailwindCSS styling with css components customized by theme. See lib/components for examples.
- A component class goes in `@layer components`, in its own file under `lib/components`. An unlayered rule beats a layered one whatever the specificity, so a class outside the layer can never be overridden by a utility in markup. The third-party overrides in `base.css` stay unlayered. The library defaults they beat are unlayered too.
- Comments, naming, conditionals and single-use indirection are covered by the Cleanup Pass above.
- Do not use `any`. If there are type errors related to `unknown`, they are likely because the upstream definition of the data is incorrect.
- When dynamically building classes, use `cx` from `classnames` rather than embedded ternaries or svelte 4's old `class:` syntax.
- Load a large module with a dynamic import, either where it's used or behind a module of async functions that callers import statically, as `calls/controls.ts` does for the call engine. Add the module to the list in `scripts/startup.mjs`, which fails when the root layout reaches it through static imports. A dynamic import never resolves an import cycle. Move the code that causes the cycle instead.
- When creating forms, use `FieldInline` or `Field` instead of custom elements/tailwindcss
- Do not define svelte event handlers inline, instead name them and put them in the script section of templates
- Size a component off its own container, not the screen: put `@container` on the element and use `@md:`/`@2xl:`, rather than `sm:`/`md:`. The navs are `hidden md:flex` and take 326px out of the page at `md`, so a `md:` breakpoint inside a page turns a wide layout on at the exact width where the page column gets narrower. Screen breakpoints are for chrome that appears or disappears with the viewport.
- Write a `{#if}`/`{:else if}` chain rather than hoisting display strings into a lookup `Record` in the script section.
- Avoid using `as`, except where necessary. Instead, annotate function parameters, and ensure upstream values are typed correctly.
- To read a tag, prefer the domain reader's getter (`note.content()`, `roomMeta.name()`) over touching tags at all. Where there's no reader, use `tagValue(spec, tags)` / `tagValues(spec, tags)` from `@welshman/util` rather than reaching into the tag array yourself — that means no `tags.find(nthEq(0, name))?.[1]`. Build the spec with the narrowest helper that fits: `hexTags("p")`, `relayTags(["r", "relay"])`, `addressTags("a")`, `kindTags("k")`, `topicTags("t")`, or plain `tagSpec("h")` when the value needs no validation. Reserve `nthEq` for cases with no spec equivalent, such as `partition(nthEq(0, "imeta"), tags)`.
- Do not render a profile's `about` directly (e.g. `profile.about()`); use the `ProfileAbout` component instead.
- Use `type Props` instead of interface when defining props for svelte components.
- When a component's value/prop shape mirrors a subset of an existing type, derive it with `Pick`/`Partial` and `export` that type from the component's `<script module>` (e.g. a `Values` type) for callers to import, instead of re-enumerating its sub-properties.
- Avoid pass-through functions except when the wrapper is part of an abstraction. `x => y()` is not ok, but `x => this.impl.y()` is ok, for example.
- Don't reach into an awaited expression inline, as in `(await relays.load(url))?.hasNip(70)`. Await into a named variable and use that: `const relay = await relays.load(url)`, then `relay?.hasNip(70)`.
- Prefer semantic utilities, named variables and plain statements over dense inline syntax. Code should scan at a glance, so write `if (ENABLE_ZAPS) { kinds.push(ZAP_RECEIPT) }` rather than `[...kinds, ...(ENABLE_ZAPS ? [ZAP_RECEIPT] : [])]`, and reach for a `@welshman/lib` helper before chaining spreads, ternaries and inline lambdas.
- Use `call` from `@welshman/lib` instead of an IIFE: `const x = call(() => {...})`, not `const x = (() => {...})()`. It reads left-to-right and drops the wrapping parens and the leading-semicolon hazard. `call` ignores extra arguments, so it also works directly as a callback — `unsubscribers.forEach(call)`.
- To match on field equality, use `spec` from `@welshman/lib` rather than an arrow comparing properties: `.filter(spec({shortcode}))`, not `.filter(emoji => emoji.shortcode === shortcode)`. It takes an object of key/value pairs and matches when every pair is equal, so it covers multi-key checks too (`spec({kind, pubkey})`), and it accepts an array for positional matching on tags (`spec(["p", pubkey])`). Keep an explicit arrow when the predicate isn't plain equality — ranges, negation, or a comparison joined with `&&`.
- For durations and timestamps, use `@welshman/lib`'s time helpers and constants (`MINUTE`, `HOUR`, `DAY`, `WEEK`, `MONTH`, `YEAR`) rather than raw milliseconds: `int(5, MINUTE)` for a duration in seconds, `ago(5, MINUTE)` for a past timestamp, `now()` for the current one, and `ms()`/`ms(int(...))` only where a browser API needs milliseconds. So `checkedAt < ago(5, MINUTE)` instead of `checkedAt < Date.now() - 300_000`. Write these count-first (`int(3, MONTH)`, `ago(2, WEEK)`) — the declared parameter order is `(unit, count)`, but the product is the same either way and every call site in this repo reads count-first. Nostr timestamps are seconds, so prefer `now()` over `Date.now()` for anything stored on an event.
- When declaring variables in a svelte component, the order should generally be: props, constants derived from props/state, functions declared with `const`, mutable variables declared with `let`, effects, onMount. This order may vary due to dependencies, but should generally be adhered to.

**Human-First Simplicity:**

- Prefer direct, readable code over layered abstractions.
- Do not add indirection (extra helpers, wrappers, stores, or derived state) unless it removes real repeated complexity.
- An abstraction must be elegant and self-explanatory, naming one concept (bottom-up design). Being used in several places is not enough: steps that callers happen to run together stay separate and are composed at the call site, or through a builder with one method per step.
- Reuse existing Welshman and Flotilla primitives before introducing new utilities or dependencies. See /welshman-* skills for details.
- Favor linear control flow and explicit naming over clever patterns.
- Remove defensive checks that do not apply in this runtime model.
- When two approaches work, pick the one that feels more human and easier to maintain.

## Common Tasks

### Adding a New Component

1. Determine if it's generic (`lib/components/`) or app-specific (`app/components/`)
2. Follow naming convention: `PascalCase.svelte`
3. Import in dependency order (3rd party → lib → app)
4. Use stores for state, runes only for UI reactivity

### Creating a New Route

1. Add to `src/routes/` following SvelteKit conventions
2. Use `+page.svelte` for page component
3. Use `+layout.svelte` for shared layouts
4. Top-level sync logic goes in root `+layout.svelte`
5. Read params from the `params` prop, typed with `PageProps`/`LayoutProps` from the route's own
   `./$types`. SvelteKit passes them down in the same update as the component swap, while the
   `page` store is set a tick later. Only code outside `src/routes/` reads `$page.params`.

### Loading Data from Network

1. Prefer a plugin's `one(key)` / `load(key)`, which handle outbox routing and caching
2. For anything else use `app.use(Network).load/request` or `app.use(Sync).pull/push` — the bare
   `load`/`request`/`publish` from `@welshman/net` throw without a context

### Publishing Events

1. Build a writer: `app.use(Domain).writer(Kind, reader?)`, then chain its setters
2. Wrap it: `const command = await app.use(Domain).command(writer)`
3. Publish it: `command.publish()` or `.publishToRelays(urls)`
4. Display publication status to user (for cancel/error handling). `getFatalError()` reports an error only when no relay accepted the event, and `getAnyError()` reports any relay's refusal or timeout

A writer that isn't a plugin mutator's is published through `PublishBuilder` in `tools/publish.ts`, with one method per step: `schedule(at)`, `toSpace(url)`, `toRoom(h)`, `withDelay(ms)`, `modify(fn)` and `shareToChat(share)`. Each does nothing when given `undefined`, and `publish()` applies them in its own order, so the calls can come in any order. A `modify` runs after the relays are chosen, which is how a poll names its vote relays.

Plugin mutators (`app.use(FollowLists).follow(...)`, `app.use(Rooms).joinRoom(...)`, …) already
return a `Command`, so `.then(publish)` is usually all you need.

### Managing Modals/Toasts

- Import from `app/navigation/dialogs.ts` or `app/navigation/toast.ts`
- Open dialogs and toasts, and navigate, from components and flows, never from tools, areas or shell. Code below components that needs an answer from the user takes a function that asks for it
- Pass component objects with parameters
- Use `$state.snapshot` if calling component might unmount
- Navigate with `navigate` from `app/navigation/navigate.ts` rather than `goto` — an open modal owns a history
  entry, and a navigation that drops the modal gives that entry back before it pushes its own.
  A plain `<a>` inside a modal goes the same way, through `ModalContainer`'s `beforeNavigate`
- `navigate` is async and gives those entries back before it goes anywhere, so the page store
  notifies again at the page being left — state cleared before the call has to survive that
- Pass `keepModal` to `navigate` to change the page under a modal and leave it open

## Development Workflow

Agents should not run the dev server or build the app. Instead, use the following commands:

```bash
pnpm run format           # Format changed files
pnpm run lint             # Check formatting and linting
pnpm run check            # Type check
pnpm run check:layers     # Check imports against the dependency graph
pnpm run check:startup    # Check that the root layout doesn't import deferred modules statically
pnpm run check:compat     # Build the client and check what ships, dependencies included, against browserslist
```

The oldest supported browsers are package.json's `browserslist`, which sets the build target and the iOS deployment target `check:compat` holds Xcode to; `browserSupport` in `eslint.config.js` lists what they lack, so change the two together.

To check that a refactor keeps behavior, run the old and new modules side by side with Node 24, which runs TypeScript directly. Get the old module from `git show HEAD:path`. Replace the app modules they import with stubs that record calls. Import welshman packages by absolute path, because pnpm links them through symlinks that `readlink -f node_modules/@welshman/lib` resolves. Run both modules with the same inputs and diff the recordings.

**Welshman Development:**

- Clone welshman to parent directory
- Use `./scripts/link-deps.mjs` to link local welshman packages
- Avoid committing `pnpm.overrides` changes
- A comment about a gap in welshman names the version it was written against (`// welshman 0.15.3: …`), and a commit that bumps welshman greps for those comments and removes the workarounds the new version makes stale

**Git Workflow:**

- `master` branch auto-deploys to production
- Work on feature branches based on `dev` branch
- Pre-commit hooks run lint, the type check, the layering check and the startup check

## Environment Variables

See `.env.template` for all options.

## Mobile Development

**Capacitor Integration:**

- Android: Full support, release builds via `pnpm release:local` (see README for the release flow)
- F-Droid: before a build, `fdroid/prepare.mjs` copies the files in `fdroid/overlay/` over `src/app/shell/analytics.ts`, `src/app/tools/push/adapters/capacitor.ts`, `src/lib/stt/{index,models}.ts` and `src/app/components/LocalSttEnable.svelte`, and removes `src/lib/stt/worker.ts`. `pnpm run check` doesn't type-check the overlays. A change that moves a target or changes its exports needs the same change in the overlay and in the script. To type-check an overlay, copy it over its target, run the check, and restore the original
- iOS: Full support (zaps disabled due to App Store policy)
- PWA: Progressive Web App with service worker

**Native Features:**

- Push notifications (FCM/APNs)
- Deep linking (nostr: and https: URLs)
- Native signing plugin
- Keyboard management
- Safe area handling
- Badge management
