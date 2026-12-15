import type {Unsubscriber} from "svelte/store"
import {ellipsize} from "@welshman/lib"
import type {TrustedEvent} from "@welshman/util"
import {isGranted, toPermission} from "@lib/push/permission"
import type {PushPermission} from "@lib/push/permission"
import {PLATFORM_LOGO} from "@app/core/env"
import {sourceEvent} from "@app/core/sources"
import {alertSettings} from "@app/tools/alerts/settings"
import {onAlert} from "@app/tools/alerts/stream"
import type {PushAdapter} from "@app/tools/push/adapter"
import {tapNotification} from "@app/tools/push/taps"
import type {NotificationClick} from "@app/tools/push/taps"
import {renderEventAsSummary} from "@app/tools/render"
import {getEventPath} from "@app/navigation/locations"

export type Notify = (event: TrustedEvent, title: string, body: string) => void

const getPermission = (): PushPermission =>
  typeof Notification === "undefined" ? "unavailable" : toPermission(Notification.permission)

const notifyInBrowser: Notify = async (event, title, body) => {
  try {
    const options = {body, tag: event.id, icon: PLATFORM_LOGO}
    const click: NotificationClick = {
      type: "notificationclick",
      id: event.id,
      path: getEventPath(sourceEvent(event)),
    }
    const registration = await navigator.serviceWorker?.getRegistration()
    let close: () => void

    // Chrome for Android throws from the constructor, so a page with an active service worker shows through its registration.
    if (registration?.active) {
      await registration.showNotification(title, {...options, data: click})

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
        tapNotification(click)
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
