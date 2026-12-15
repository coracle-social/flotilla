import type {Unsubscriber} from "svelte/store"
import {ms, parseJson, poll} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {LOCAL_RELAY_URL} from "@welshman/net"
import {getIdFilters, verifyEvent, WRAP} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"
import {app} from "@app/core/app"
import {network} from "@app/core/plugins"
import {sourceEvent} from "@app/core/sources"
import {getEventPath} from "@app/navigation/locations"
import {getMessagesPath, makeSpaceEntryPath} from "@app/navigation/history"

// A notification this page showed, with the path its event had when it was shown.
export type NotificationClick = {type: "notificationclick"; id: string; path: string}

// A push the device showed, which carries its event when it fit.
export type NotificationAction = {type: "push"; relay: string; id: string; event?: string}

export type NotificationTap = NotificationClick | NotificationAction

type Subscriber = (tap: NotificationTap) => void

const subscribers = new Set<Subscriber>()

export const tapNotification = (tap: NotificationTap) => {
  for (const subscriber of subscribers) {
    subscriber(tap)
  }
}

// The service worker hears a click on a notification shown through its registration, and passes it on as a message.
const onServiceWorkerMessage = ({data}: MessageEvent<Maybe<NotificationClick>>) => {
  if (data?.type === "notificationclick") {
    tapNotification(data)
  }
}

export const onNotificationTap = (subscriber: Subscriber): Unsubscriber => {
  subscribers.add(subscriber)

  if (subscribers.size === 1) {
    navigator.serviceWorker?.addEventListener("message", onServiceWorkerMessage)
  }

  return () => {
    subscribers.delete(subscriber)

    if (subscribers.size === 0) {
      navigator.serviceWorker?.removeEventListener("message", onServiceWorkerMessage)
    }
  }
}

const ingestNotification = async (relay: string, id: string, json?: string) => {
  const pushed = parseJson<TrustedEvent>(json)

  if (pushed && verifyEvent(pushed)) {
    await app.get().ingestEvent(pushed, relay)

    return pushed
  }

  const events = await network.get().load({
    filters: getIdFilters([id]),
    relays: [relay, LOCAL_RELAY_URL],
    // The local relay closes immediately, so anything less waits on it alone
    threshold: 1,
    signal: AbortSignal.timeout(ms(5)),
  })

  return events[0]
}

// Wraps are ingested into the repository and unwrapped in the background, so wait for the rumor
const loadNotificationRumor = async (wrap: TrustedEvent) => {
  const {wrapManager} = app.get()

  await poll({condition: () => wrapManager.hasWrap(wrap.id), signal: AbortSignal.timeout(ms(5))})

  return wrapManager.getRumor(wrap.id)
}

export const resolveNotificationPath = async ({relay, id, event: json}: NotificationAction) => {
  const event = await ingestNotification(relay, id, json)

  if (event?.kind === WRAP) {
    const rumor = await loadNotificationRumor(event)

    return rumor ? getEventPath({event: rumor}) : getMessagesPath()
  } else if (event) {
    // A push names the space it came from, which the user's room list may not hold yet
    return getEventPath(sourceEvent(event, relay))
  } else {
    return makeSpaceEntryPath(relay)
  }
}
