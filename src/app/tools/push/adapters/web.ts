import type {Unsubscriber} from "svelte/store"
import {ellipsize} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import type {TrustedEvent} from "@welshman/util"
import {isGranted, toPermission} from "@lib/push/permission"
import type {PushPermission} from "@lib/push/permission"
import {app} from "@app/core/app"
import {PLATFORM_LOGO} from "@app/core/env"
import {sourceEvent} from "@app/core/sources"
import {alertSettings} from "@app/tools/alerts/settings"
import {onAlert} from "@app/tools/alerts/stream"
import type {PushAdapter} from "@app/tools/push/adapter"
import {renderEventAsSummary} from "@app/tools/render"
import {navigate} from "@app/navigation/navigate"
import {pushToast} from "@app/navigation/toast"
import {getEventPath, goToEvent} from "@app/navigation/locations"

export type Notify = (event: TrustedEvent, title: string, body: string) => void

type NotificationClick = {type: string; id: string; path: string}

const getPermission = (): PushPermission =>
  typeof Notification === "undefined" ? "unavailable" : toPermission(Notification.permission)

const notifyInBrowser: Notify = async (event, title, body) => {
  try {
    const options = {body, tag: event.id, icon: PLATFORM_LOGO}
    const registration = await navigator.serviceWorker?.getRegistration()
    let close: () => void

    // Chrome for Android throws from the constructor, so a page with an active service worker shows through its registration.
    if (registration?.active) {
      const data = {id: event.id, path: getEventPath(sourceEvent(event))}

      await registration.showNotification(title, {...options, data})

      close = () => {
        registration
          .getNotifications({tag: event.id})
          .then(notifications => notifications.forEach(notification => notification.close()))
          .catch(console.error)
      }
    } else {
      const notification = new Notification(title, options)

      notification.onclick = () => {
        window.focus()
        goToEvent(sourceEvent(event))
        notification.close()
      }

      close = () => notification.close()
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        close()
        document.removeEventListener("visibilitychange", onVisibilityChange)
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange)
  } catch (e) {
    console.error(e)
  }
}

const openNotification = async ({id, path}: NotificationClick) => {
  const event = await app.get().repository.getEvent(id)

  if (event) {
    goToEvent(sourceEvent(event))
  } else {
    navigate(path)
  }
}

export const setupNotificationClicks = () => {
  const onMessage = ({data}: MessageEvent<Maybe<NotificationClick>>) => {
    if (data?.type === "notificationclick") {
      openNotification(data).catch(error => {
        console.error(error)
        pushToast({message: "Unable to open the notification", theme: "error"})
      })
    }
  }

  navigator.serviceWorker?.addEventListener("message", onMessage)

  return () => navigator.serviceWorker?.removeEventListener("message", onMessage)
}

export const createWebNotifications = (notify: Notify = notifyInBrowser): PushAdapter => {
  let unsubscriber: Unsubscriber | undefined

  const check = async () => getPermission()

  const request = async () => {
    if (getPermission() === "prompt") {
      await Notification.requestPermission()
    }

    return getPermission()
  }

  const enable = async () => {
    if (!unsubscriber) {
      unsubscriber = onAlert(({event, types}) => {
        if (alertSettings.get().push && document.hidden && isGranted(getPermission())) {
          const preview = ellipsize(renderEventAsSummary(event), 120, "…")

          if (types.includes("messages")) {
            notify(event, "New direct message", preview || "Someone sent you a direct message.")
          } else if (types.includes("mentions")) {
            notify(event, "Someone mentioned you", preview || "Someone tagged you in a message.")
          } else {
            notify(event, "New message", preview || "Someone posted a new message.")
          }
        }
      })
    }
  }

  const disable = async () => {
    unsubscriber?.()
    unsubscriber = undefined
  }

  return {check, request, enable, disable}
}
