import {getPermissionMessage} from "@lib/push/permission"
import {app} from "@app/core/app"
import type {NotificationLevel} from "@app/core/settings"
import {sourceEvent} from "@app/core/sources"
import {navigate} from "@app/navigation/navigate"
import {pushToast} from "@app/navigation/toast"
import {goToEvent} from "@app/navigation/overlays"
import {requestSpacePush} from "@app/tools/push/actions"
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

export const saveSpaceNotifications = async (url: string, level: NotificationLevel) => {
  const refusedPermission = await requestSpacePush(url, level)

  if (refusedPermission) {
    pushToast({theme: "error", message: getPermissionMessage(refusedPermission)})
  }
}
