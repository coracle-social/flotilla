import {registerPlugin} from "@capacitor/core"
import type {Unsubscriber} from "svelte/store"
import {app} from "@app/core/app"
import {PLATFORM_LOGO} from "@app/core/env"
import {sourceEvent} from "@app/core/sources"
import type {PushAdapter} from "@app/tools/push/adapter"
import {createWebNotifications} from "@app/tools/push/adapters/web"
import type {Notify} from "@app/tools/push/adapters/web"
import {tapNotification} from "@app/tools/push/taps"
import {getEventPath} from "@app/navigation/locations"

const DesktopWindow = registerPlugin<{show: () => Promise<void>}>("DesktopWindow")

export const createElectronNotifications = (): PushAdapter => {
  const notifications = new Set<Notification>()
  let unsubscribeApp: Unsubscriber | undefined

  const closeNotifications = () => {
    for (const notification of notifications) {
      notification.close()
    }
    notifications.clear()
  }

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      closeNotifications()
    }
  }

  const notify: Notify = (event, title, body) => {
    const owner = app.get()
    const notification = new Notification(title, {
      body,
      tag: event.id,
      icon: PLATFORM_LOGO,
    })

    notifications.add(notification)
    notification.onclose = () => notifications.delete(notification)
    notification.onclick = async () => {
      try {
        if (app.get() === owner) {
          await DesktopWindow.show()
          if (app.get() === owner) {
            tapNotification({
              type: "notificationclick",
              id: event.id,
              path: getEventPath(sourceEvent(event)),
            })
          }
        }
      } catch (error) {
        console.error(error)
      } finally {
        notification.close()
        notifications.delete(notification)
      }
    }
  }

  const web = createWebNotifications(notify)

  const enable = async () => {
    if (!unsubscribeApp) {
      unsubscribeApp = app.subscribe(closeNotifications)
      document.addEventListener("visibilitychange", onVisibilityChange)
    }

    await web.enable()
  }

  const disable = async () => {
    unsubscribeApp?.()
    unsubscribeApp = undefined
    document.removeEventListener("visibilitychange", onVisibilityChange)
    closeNotifications()
    await web.disable()
  }

  return {...web, enable, disable}
}
