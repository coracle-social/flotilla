import {app} from "@app/core/app"
import {sourceEvent} from "@app/core/sources"
import {navigate} from "@app/navigation/navigate"
import {pushToast} from "@app/navigation/toast"
import {goToEvent} from "@app/navigation/locations"
import {onNotificationTap, resolveNotificationPath} from "@app/tools/push/taps"
import type {NotificationTap} from "@app/tools/push/taps"

export const openNotification = async (tap: NotificationTap) => {
  try {
    if (tap.type === "notificationclick") {
      const event = await app.get().repository.getEvent(tap.id)

      if (event) {
        goToEvent(sourceEvent(event))
      } else {
        navigate(tap.path)
      }
    } else {
      const path = await resolveNotificationPath(tap)

      navigate(path)
    }
  } catch (error) {
    console.error(error)
    pushToast({theme: "error", message: "Unable to open the notification"})
  }
}

export const setupNotificationTaps = () => onNotificationTap(openNotification)
