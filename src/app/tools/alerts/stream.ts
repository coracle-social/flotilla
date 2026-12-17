import {noop, now} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {MESSAGE, WRAPPED_KINDS, tagSpec, tagValue} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"
import type {IApp} from "@welshman/app"
import type {RepositoryUpdate, Unsubscriber} from "@welshman/store"
import {app} from "@app/core/app"
import type {NotificationSettings} from "@app/core/settings"
import {getAlertTypes} from "@app/tools/alerts/policy"
import type {AlertType} from "@app/tools/alerts/policy"
import {shouldAlert} from "@app/tools/alerts/levels"
import {
  getResolvedNotificationPreference,
  userNotificationSettings,
} from "@app/tools/alerts/preferences"

export type Alert = {event: TrustedEvent; types: AlertType[]}

type MessageAlertCheck = (event: TrustedEvent) => boolean

const messageAlertChecks: MessageAlertCheck[] = []

// The area that groups direct messages into conversations decides which of them alert, so this tool imports no area.
export const registerMessageAlerts = (check: MessageAlertCheck) => {
  messageAlertChecks.push(check)
}

// Whether the area that groups direct messages lets one alert, before the user's notification level applies.
export const isNotifyingMessage = (event: TrustedEvent) =>
  messageAlertChecks.every(check => check(event))

type Subscriber = (alert: Alert) => void

const subscribers = new Set<Subscriber>()

const notify = (alert: Alert) => {
  for (const subscriber of subscribers) {
    subscriber(alert)
  }
}

// An event's alert types when it alerts, which a space message does at its level in any space it came from.
const getAllowedTypes = (
  $app: IApp,
  settings: NotificationSettings,
  event: TrustedEvent,
  pubkey: string,
) => {
  const types = getAlertTypes(event, pubkey)

  if (types.includes("messages")) {
    const isAlert = settings.messages.level === "all" && isNotifyingMessage(event)

    return isAlert ? types : []
  }

  const h = tagValue(tagSpec("h"), event.tags)
  const urls = Array.from($app.repository.tracker.getRelays(event.id))
  const isAlert = urls.some(url =>
    shouldAlert(getResolvedNotificationPreference(settings, url, h).level, event, pubkey),
  )

  return isAlert ? types : []
}

const onUpdate = ($app: IApp, {added}: RepositoryUpdate) => {
  const pubkey = $app.user?.pubkey

  if (pubkey) {
    const settings = userNotificationSettings.get()

    for (const event of added) {
      if (event.pubkey !== pubkey) {
        const types = getAllowedTypes($app, settings, event, pubkey)

        if (types.length > 0) {
          notify({event, types})
        }
      }
    }
  }
}

const start = (): Unsubscriber => {
  let stopObserving: Unsubscriber = noop

  const unsubscribeApp = app.subscribe($app => {
    stopObserving()

    stopObserving = $app.repository.observe({
      // `since` is taken here and `onLoad` is ignored, so only events arriving from now on alert.
      filters: [{kinds: [MESSAGE, ...WRAPPED_KINDS], since: now()}],
      onLoad: noop,
      onUpdate: update => onUpdate($app, update),
    })
  })

  return () => {
    unsubscribeApp()
    stopObserving()
  }
}

let stopSharing: Maybe<Unsubscriber>

export const onAlert = (subscriber: Subscriber): Unsubscriber => {
  subscribers.add(subscriber)

  if (subscribers.size === 1) {
    stopSharing = start()
  }

  return () => {
    subscribers.delete(subscriber)

    if (subscribers.size === 0) {
      stopSharing?.()
      stopSharing = undefined
    }
  }
}
