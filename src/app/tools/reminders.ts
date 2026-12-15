import {MINUTE, formatTimestampRelative, int, now, uniq} from "@welshman/lib"
import {getIdOrAddress, isSignedEvent} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"
import {merged} from "@welshman/store"
import {UserError} from "@lib/util"
import {app} from "@app/core/app"
import type {NotificationSettings} from "@app/core/settings"
import {
  getResolvedNotificationPreference,
  userNotificationSettings,
} from "@app/tools/alerts/preferences"
import {alertSettings} from "@app/tools/alerts/settings"
import {deleteReminderSchedule, putReminderSchedule} from "@app/tools/push/server"
import type {Reminder} from "@app/tools/push/server"
import {pushRegistration} from "@app/tools/push/registration"

// Something the user can be reminded of: where it is, when it starts, and what to call it.
export type Upcoming = {
  event: TrustedEvent
  relay: string
  h?: string
  start: number
  title: string
}

export type ReminderSource = {
  load: (pubkey: string) => Promise<Upcoming[]>
}

const sources: ReminderSource[] = []

export const registerReminders = (source: ReminderSource) => {
  sources.push(source)
}

// Whether the space or room something is in wants reminders.
export const isReminded = ({relay, h}: Pick<Upcoming, "relay" | "h">) =>
  getResolvedNotificationPreference(userNotificationSettings.get(), relay, h).reminders

export class ReminderError extends UserError {}

const makeReminders = ({start, title}: Upcoming): Reminder[] =>
  uniq(alertSettings.get().reminder_minutes)
    .map(minutes => ({
      at: start - int(minutes, MINUTE),
      title,
      body: `Starts ${formatTimestampRelative(now() + int(minutes, MINUTE))}`,
    }))
    .filter(({at}) => at > now())

const putSchedule = async (
  {event, relay}: Pick<Upcoming, "event" | "relay">,
  reminders: Reminder[],
) => {
  const {subscription} = pushRegistration.get()

  if (subscription && alertSettings.get().push) {
    try {
      const res = await putReminderSchedule(subscription.key, {
        id: getIdOrAddress(event),
        relay,
        event: isSignedEvent(event) ? event : undefined,
        notifications: reminders,
      })

      if (!res.ok) {
        console.warn(`Failed to schedule reminders (status ${res.status})`)
      }
    } catch (e) {
      throw new ReminderError("Your reminders couldn't be set.", {cause: e})
    }
  }
}

export const scheduleReminders = (upcoming: Upcoming) =>
  putSchedule(upcoming, makeReminders(upcoming))

export const clearReminders = (target: Pick<Upcoming, "event" | "relay">) => putSchedule(target, [])

const rebuildReminders = async () => {
  const {subscription} = pushRegistration.get()
  const pubkey = app.get().user?.pubkey

  if (subscription && pubkey && alertSettings.get().push) {
    const res = await deleteReminderSchedule(subscription.key)

    if (!res.ok) {
      console.warn(`Failed to clear reminders (status ${res.status})`)
    }

    if (alertSettings.get().reminder_minutes.length > 0) {
      for (const source of sources) {
        const loaded = await source.load(pubkey)

        for (const upcoming of loaded.filter(isReminded)) {
          await scheduleReminders(upcoming).catch(console.error)
        }
      }
    }
  }
}

// Only the reminders values decide which events get reminders, so other notification changes rebuild nothing.
const getReminderPreferences = ({spaces}: NotificationSettings) => [
  spaces.reminders,
  Object.entries(spaces.overrides).map(([url, {reminders, rooms = {}}]) => [
    url,
    reminders,
    Object.entries(rooms).map(([h, room]) => [h, room.reminders]),
  ]),
]

// Every schedule the push server holds was built from these settings, so rebuild them on any change.
export const syncReminders = () => {
  let syncedFor: string | undefined

  return merged([pushRegistration, alertSettings, userNotificationSettings]).subscribe(
    ([{subscription}, settings, notifications]) => {
      const next = JSON.stringify([
        subscription?.key,
        settings.push,
        settings.reminder_minutes,
        getReminderPreferences(notifications),
      ])

      if (next !== syncedFor) {
        syncedFor = next
        rebuildReminders().catch(console.error)
      }
    },
  )
}
