<script lang="ts">
  import "@src/app.css"
  import * as nip19 from "nostr-tools/nip19"
  import type {Unsubscriber} from "svelte/store"
  import {get} from "svelte/store"
  import {App} from "@capacitor/app"
  import {Capacitor} from "@capacitor/core"
  import {NostrSignerPlugin} from "nostr-signer-capacitor-plugin"
  import {dev} from "$app/environment"
  import {page} from "$app/stores"
  import {context as pomadeContext} from "@pomade/core"
  import {setNip55Plugin} from "@welshman/signer"
  import * as util from "@welshman/util"
  import * as lib from "@welshman/lib"
  import * as domain from "@welshman/domain"
  import * as plugins from "@welshman/app"
  import {isMobile, documentActive, handOffExternalNavigations} from "@lib/html"
  import {syncKeyboard} from "@lib/keyboard"
  import AppContainer from "@app/components/AppContainer.svelte"
  import Startup from "@app/components/Startup.svelte"
  import ModalContainer from "@app/components/ModalContainer.svelte"
  import {registerAll} from "@app/index"
  import * as coreApp from "@app/core/app"
  import {app} from "@app/core/app"
  import * as coreDomain from "@app/core/domain"
  import * as corePlugins from "@app/core/plugins"
  import {setupHistory} from "@app/navigation/history"
  import {setupAnalytics} from "@app/shell/analytics"
  import {setupLogging} from "@app/core/logger"
  import * as coreSession from "@app/core/session"
  import {restoreSession, syncLogout} from "@app/core/session"
  import {wallet} from "@app/tools/wallet"
  import {EventDatabase} from "@app/core/database"
  import {dufflepudUrl} from "@app/core/dufflepud"
  import {device} from "@app/core/device"
  import {forceHealthChecks} from "@app/areas/home/healthChecks"
  import {setupShareIntents} from "@app/components/flows/share"
  import {setupWebViewDownloads} from "@app/shell/downloads"
  import {pushToast} from "@app/navigation/toast"
  import {setupAudioPlayback} from "@lib/audio/playback"
  import {stopApplicationData, syncApplicationData} from "@app/core/sync"
  import {shouldUnwrap} from "@app/areas/messages"
  import * as env from "@app/core/env"
  import {flTheme, syncTheme, theme} from "@app/tools/theme"
  import {checked, syncChecked, syncCheckedRemote} from "@app/tools/checked"
  import {pendingCheckouts} from "@app/tools/spaces"
  import {unreadCount, backgroundUnreadCount} from "@app/tools/activity"
  import * as home from "@app/areas/home"
  import {syncBadges} from "@app/shell/badges"
  import {syncCallService} from "@app/shell/calls"
  import {alertSettings} from "@app/tools/alerts/settings"
  import {migratePushState, pushRegistration, useFallback} from "@app/tools/push/registration"
  import {syncPush} from "@app/tools/push/push"
  import {syncReminders} from "@app/tools/reminders"
  import {setupDeepLinks} from "@app/components/flows/deepLinks"
  import {setupNotificationTaps} from "@app/components/flows/notifications"
  import {syncSignerAlerts} from "@app/components/flows/signerAlerts"
  import {getPageTitle} from "@app/navigation/pages"
  import NewNotificationSound from "@src/app/components/NewNotificationSound.svelte"
  import type {LayoutProps} from "./$types"

  const {children}: LayoutProps = $props()

  registerAll()

  // Add stuff to window for convenience
  Object.assign(window, {
    get,
    nip19,
    theme,
    home,
    kinds: domain,
    ...plugins,
    ...lib,
    ...util,
    ...coreApp,
    ...corePlugins,
    ...coreDomain,
    ...coreSession,
  })

  // Set up context for various modules
  pomadeContext.setSignerUrls(env.POMADE_SIGNERS)
  pomadeContext.setArgonWorker(import("@pomade/core/argon-worker.js?worker"))

  if (Capacitor.getPlatform() === "android") {
    setNip55Plugin(NostrSignerPlugin)
  }

  // Handle back button on mobile
  App.addListener("backButton", () => {
    if (window.history.length > 1) {
      window.history.back()
    } else {
      App.exitApp()
    }
  })

  handOffExternalNavigations()

  const closeDatabase = () => void EventDatabase.of(app.get().repository)?.close()

  // Not beforeunload, which Android's WebView also fires for an external link that leaves the page open
  window.addEventListener("pagehide", closeDatabase)

  const unsubscribe = lib.call(async () => {
    const unsubscribers: Unsubscriber[] = []

    // Building the app reads this
    await dufflepudUrl.ready

    // Attach the user before anything reads or decrypts on their behalf
    unsubscribers.push(await restoreSession())

    // As early as it can run, since the text size it mirrors comes from the user's settings
    await Promise.all([theme.ready, flTheme.ready])
    unsubscribers.push(syncTheme())

    // Set up logging, and logout in another tab
    unsubscribers.push(setupLogging(), syncLogout())

    // Boot code reads and writes these, e.g. the push transport is picked from the stored fallback flag
    await Promise.all([
      checked.ready,
      pendingCheckouts.ready,
      device.ready,
      shouldUnwrap.ready,
      wallet.ready,
      alertSettings.ready,
      pushRegistration.ready,
      useFallback.ready,
      forceHealthChecks.ready,
    ])

    await migratePushState()

    // Handle warm and cold start deep links
    unsubscribers.push(await setupDeepLinks())

    // Close the database connection on reload
    unsubscribers.push(closeDatabase)

    // History, navigation, application data
    unsubscribers.push(setupHistory(), setupAnalytics())

    // Listen for links shared into the app from elsewhere on the device
    unsubscribers.push(setupShareIntents())

    // Take the downloads the web view's own player offers, which it cannot carry out itself
    unsubscribers.push(
      setupWebViewDownloads(name =>
        pushToast({theme: "error", message: `${name} could not be downloaded.`}),
      ),
    )

    // Keep audio playing once the app is in the background or the screen is off
    unsubscribers.push(setupAudioPlayback())

    // Keep the microphone in a call once the app is in the background or the screen is off
    unsubscribers.push(syncCallService())

    // Initialize keyboard state tracking
    unsubscribers.push(syncKeyboard())

    // Subscribe to badge count for changes
    unsubscribers.push(syncBadges())

    // Subscribe to page history to update checked state
    unsubscribers.push(syncChecked())

    // Sync checked state across devices
    unsubscribers.push(syncCheckedRemote())

    // Open tapped notifications, listening before push can report a tap that launched the app
    unsubscribers.push(setupNotificationTaps())

    // Initialize background notifications
    unsubscribers.push(syncPush(), syncReminders())

    // Loading a relay's document waits for the saved copy rather than fetching it, so sync starts now, and again for each new app.
    let currentApp = app.get()

    syncApplicationData()

    unsubscribers.push(
      stopApplicationData,
      app.subscribe(nextApp => {
        if (nextApp !== currentApp) {
          currentApp = nextApp
          syncApplicationData()
        }
      }),
    )

    // Listen for signer errors, report to user via toast
    unsubscribers.push(syncSignerAlerts())

    return () => unsubscribers.forEach(lib.call)
  })

  // Cleanup on hot reload
  import.meta.hot?.dispose(() => {
    App.removeAllListeners()
    unsubscribe.then(lib.call)
  })

  $effect(() => {
    const count = $documentActive ? $unreadCount : $backgroundUnreadCount
    let current = true

    // A title can wait on the repository, by which time the page may have moved on
    getPageTitle($page).then(pageTitle => {
      const title = pageTitle || env.PLATFORM_NAME

      if (current) {
        document.title = count > 0 ? `(${count}) ${title}` : title
      }
    })

    return () => {
      current = false
    }
  })
</script>

<svelte:head>
  {#if !dev}
    <link rel="manifest" href="/manifest.webmanifest" />
  {/if}
</svelte:head>

<div class={isMobile ? "fl mobile" : "fl"} data-fl-theme={$flTheme}>
  {#await unsubscribe}
    <Startup />
  {:then}
    <AppContainer>
      {@render children()}
    </AppContainer>
    <ModalContainer />
    <div class="tippy-target"></div>
    <NewNotificationSound />
  {:catch error}
    <Startup {error} />
  {/await}
</div>
