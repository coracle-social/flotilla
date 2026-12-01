import {synced, withGetter} from "@welshman/store"
import {kv} from "@app/core/storage"

// How this device alerts. What to alert about is synced, as the settings event's `notifications`.
export type AlertSettings = {
  push: boolean
  sound: boolean
  badge: boolean
  reminder_minutes: number[]
}

// What to alert about, as this device stored it before it was synced, read only to carry it over.
export type LegacyAlertTypes = {
  spaces?: boolean
  mentions?: boolean
  messages?: boolean
  events?: boolean
}

const defaultAlertSettings: AlertSettings = {
  push: false,
  sound: true,
  badge: false,
  reminder_minutes: [5],
}

// The stored key predates the name, and moving it would drop everyone's settings.
export const alertSettings = withGetter(
  synced<AlertSettings & LegacyAlertTypes>({
    key: "notificationSettings",
    storage: kv,
    defaultValue: defaultAlertSettings,
  }),
)

// synced restores the saved object whole, so fill in fields added since it was saved.
alertSettings.ready.then(() =>
  alertSettings.update(settings => ({...defaultAlertSettings, ...settings})),
)

export const updateAlertSettings = (values: Partial<AlertSettings>) =>
  alertSettings.update(settings => ({...settings, ...values}))
