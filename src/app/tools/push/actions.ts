import type {Maybe} from "@welshman/lib"
import {isGranted} from "@lib/push/permission"
import type {PushPermission} from "@lib/push/permission"
import {updateSettings} from "@app/core/settings"
import type {NotificationLevel} from "@app/core/settings"
import {isAlerting} from "@app/tools/alerts/levels"
import {setMessageNotifications, setNotificationOverride} from "@app/tools/alerts/preferences"
import {alertSettings, updateAlertSettings} from "@app/tools/alerts/settings"
import type {AlertSettings} from "@app/tools/alerts/settings"
import {checkPushPermission, requestPushPermission} from "@app/tools/push/push"

// Saves a space's level, asking first for the push permission an alerting level needs, and returns the permission if refused.
export const requestSpacePush = async (url: string, level: NotificationLevel) => {
  let refusedPermission: Maybe<PushPermission>

  if (isAlerting(level) && alertSettings.get().push) {
    const permission = await requestPushPermission()

    // A refused permission leaves the space's own choice alone, for when notifications are allowed.
    if (!isGranted(permission)) {
      updateAlertSettings({push: false})
      refusedPermission = permission
    }
  }

  await updateSettings(setNotificationOverride(url, undefined, {level}))

  return refusedPermission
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
    await updateSettings(setMessageNotifications("all"))
  }

  return permission
}
