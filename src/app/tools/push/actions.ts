import {getPermissionMessage, isGranted} from "@lib/push/permission"
import type {NotificationLevel} from "@app/core/settings"
import {
  getNotificationOverride,
  getResolvedNotificationPreference,
  isSilent,
  setMessageNotifications,
  setNotificationOverride,
  userNotificationSettings,
} from "@app/tools/alerts/preferences"
import {alertSettings, updateAlertSettings} from "@app/tools/alerts/settings"
import type {AlertSettings} from "@app/tools/alerts/settings"
import {checkPushPermission, requestPushPermission} from "@app/tools/push/push"
import {pushToast} from "@app/navigation/toast"

export const optInSpaceNotifications = async (url: string, level: NotificationLevel) => {
  if (!isSilent(level) && alertSettings.get().push) {
    const permission = await requestPushPermission()

    // A refused permission leaves the space's own choice alone, for when notifications are allowed.
    if (!isGranted(permission)) {
      updateAlertSettings({push: false})
      pushToast({theme: "error", message: getPermissionMessage(permission)})
    }
  }

  const settings = userNotificationSettings.get()

  // Joining at the level the space would get anyway writes nothing.
  if (level !== getResolvedNotificationPreference(settings, url).level) {
    await setNotificationOverride(url, undefined, {
      ...getNotificationOverride(settings, url),
      level,
    })
  }
}

export const saveAlertSettings = async (values: AlertSettings) => {
  const permission = values.push ? await requestPushPermission() : await checkPushPermission()
  const push = values.push && isGranted(permission)

  alertSettings.set({...values, push})

  return permission
}

export const enableMessageNotifications = async () => {
  const permission = await requestPushPermission()

  if (isGranted(permission)) {
    updateAlertSettings({push: true})
    await setMessageNotifications("all")
  }

  return permission
}
