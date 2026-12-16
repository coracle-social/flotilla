import {derived} from "svelte/store"
import {append, equals, omit, remove, spec} from "@welshman/lib"
import {withGetter} from "@welshman/store"
import {userSettingsValues} from "@app/core/settings"
import type {
  LegacySpaceAlerts,
  MessageNotificationLevel,
  NotificationPreference,
  NotificationSettings,
  SettingsChange,
  SettingsValues,
  SpaceNotificationOverride,
} from "@app/core/settings"
import {alertSettings} from "@app/tools/alerts/settings"
import type {LegacyAlertTypes} from "@app/tools/alerts/settings"

// What the Alerts page sets: the levels every space, room and conversation follows unless told otherwise.
export type NotificationDefaults = Required<NotificationPreference> & {
  messages: MessageNotificationLevel
}

const isEmpty = (preference: object) => Object.keys(preference).length === 0

// The values of a preference that differ from what it would inherit.
const withoutInherited = (
  {level, reminders}: NotificationPreference,
  inherited: Required<NotificationPreference>,
) => {
  const kept: NotificationPreference = {}

  if (level && level !== inherited.level) {
    kept.level = level
  }

  if (reminders !== undefined && reminders !== inherited.reminders) {
    kept.reminders = reminders
  }

  return kept
}

// Drops values that equal what their space or room would get anyway, and the overrides that leaves empty.
const pruneNotificationSettings = (settings: NotificationSettings): NotificationSettings => {
  const {overrides, ...defaults} = settings.spaces
  const pruned: Record<string, SpaceNotificationOverride> = {}

  for (const [url, override] of Object.entries(overrides)) {
    const space = withoutInherited(override, defaults)
    const rooms: Record<string, NotificationPreference> = {}

    for (const [h, room] of Object.entries(override.rooms ?? {})) {
      const kept = withoutInherited(room, {...defaults, ...space})

      if (!isEmpty(kept)) {
        rooms[h] = kept
      }
    }

    if (!isEmpty(rooms)) {
      pruned[url] = {...space, rooms}
    } else if (!isEmpty(space)) {
      pruned[url] = space
    }
  }

  return {...settings, spaces: {...defaults, overrides: pruned}}
}

// Maps each setting from before `notifications` to the level that behaves as it did, unread dots included.
const migrateNotificationSettings = (
  alerts: LegacySpaceAlerts[],
  types: LegacyAlertTypes,
): NotificationSettings => {
  const allMessages = types.spaces ?? true
  // Turning a space's notifications off left "Always notify me when mentioned" pushing
  const quietLevel = (types.mentions ?? true) ? "mentions" : "badges"
  const level = allMessages ? "all" : quietLevel
  const overrides: Record<string, SpaceNotificationOverride> = {}

  for (const {url, notify, exceptions = [], muted = []} of alerts) {
    const rooms: Record<string, NotificationPreference> = {}

    // Exceptions only switched pushes for every message, so they did nothing where those were off
    if (allMessages) {
      for (const h of exceptions) {
        rooms[h] = {level: notify ? "badges" : "all"}
      }
    }

    for (const h of muted) {
      rooms[h] = {level: "off"}
    }

    overrides[url] = notify ? {rooms} : {level: quietLevel, rooms}
  }

  return pruneNotificationSettings({
    messages: {level: (types.messages ?? true) ? "all" : "off"},
    spaces: {level, reminders: types.events ?? true, overrides},
  })
}

// Until the settings event has `notifications`, they come from what came before, and the first change writes them.
const readNotificationSettings = (values: SettingsValues, types: LegacyAlertTypes) =>
  values.notifications ?? migrateNotificationSettings(values.alerts, types)

export const userNotificationSettings = withGetter(
  derived([userSettingsValues, alertSettings], ([$values, $alertSettings]) =>
    readNotificationSettings($values, $alertSettings),
  ),
)

export const getNotificationDefaults = ({
  messages,
  spaces,
}: NotificationSettings): NotificationDefaults => ({
  level: spaces.level,
  reminders: spaces.reminders,
  messages: messages.level,
})

// What a space, or a room in it, sets for itself, without what it inherits.
export const getNotificationOverride = (
  settings: NotificationSettings,
  url: string,
  h?: string,
): NotificationPreference => {
  const {rooms, ...space} = settings.spaces.overrides[url] ?? {}

  return (h ? rooms?.[h] : space) ?? {}
}

// What applies to a space, or to a room in it: its own values over its space's over the defaults.
export const getResolvedNotificationPreference = (
  settings: NotificationSettings,
  url: string,
  h?: string,
): Required<NotificationPreference> => {
  const {overrides, ...defaults} = settings.spaces
  const {rooms, ...space} = overrides[url] ?? {}

  return {...defaults, ...space, ...(h ? rooms?.[h] : undefined)}
}

// Whether anything reminds about events: the defaults, or a space or room that sets it for itself.
export const hasReminders = ({spaces}: NotificationSettings) =>
  spaces.reminders ||
  Object.values(spaces.overrides).some(
    ({reminders, rooms = {}}) => reminders || Object.values(rooms).some(spec({reminders: true})),
  )

export const isConversationMuted = ({messages}: NotificationSettings, id: string) =>
  (messages.muted ?? []).includes(id)

// Settings with new defaults, and whatever they make redundant pruned.
export const withNotificationDefaults = (
  settings: NotificationSettings,
  {messages, level, reminders}: NotificationDefaults,
): NotificationSettings =>
  pruneNotificationSettings({
    messages: {...settings.messages, level: messages},
    spaces: {...settings.spaces, level, reminders},
  })

// Settings with a preference set on a space or room, and whatever that makes redundant pruned.
export const withNotificationOverride = (
  settings: NotificationSettings,
  url: string,
  h: string | undefined,
  preference: NotificationPreference,
): NotificationSettings => {
  const {overrides} = settings.spaces
  const {rooms = {}, ...space} = overrides[url] ?? {}
  const override = h
    ? {...space, rooms: {...rooms, [h]: {...rooms[h], ...preference}}}
    : {...space, ...preference, rooms}

  return pruneNotificationSettings({
    ...settings,
    spaces: {...settings.spaces, overrides: {...overrides, [url]: override}},
  })
}

// Changes nothing when the update leaves the notification settings as they were, even before the event has them.
const changeNotificationSettings =
  (update: (settings: NotificationSettings) => NotificationSettings): SettingsChange =>
  values => {
    const current = readNotificationSettings(values, alertSettings.get())
    const notifications = pruneNotificationSettings(update(current))

    return equals(notifications, current) ? {} : {notifications}
  }

export const setNotificationDefaults = (defaults: NotificationDefaults) =>
  changeNotificationSettings(settings => withNotificationDefaults(settings, defaults))

export const setMessageNotifications = (level: MessageNotificationLevel) =>
  changeNotificationSettings(settings => ({...settings, messages: {...settings.messages, level}}))

export const muteConversation = (id: string) =>
  changeNotificationSettings(({messages, ...settings}) => ({
    ...settings,
    messages: {...messages, muted: append(id, remove(id, messages.muted ?? []))},
  }))

export const unmuteConversation = (id: string) =>
  changeNotificationSettings(({messages, ...settings}) => ({
    ...settings,
    messages: {...messages, muted: remove(id, messages.muted ?? [])},
  }))

export const setNotificationOverride = (
  url: string,
  h: string | undefined,
  preference: NotificationPreference,
) => changeNotificationSettings(settings => withNotificationOverride(settings, url, h, preference))

// Drops what a space and its rooms set for themselves, so joining it again starts from the defaults.
export const clearNotificationOverride = (url: string) =>
  changeNotificationSettings(settings => ({
    ...settings,
    spaces: {...settings.spaces, overrides: omit([url], settings.spaces.overrides)},
  }))
