import {now, removeUndefined} from "@welshman/lib"
import {EVENT_RSVP, EVENT_TIME, getAddress, getIdFilters} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"
import {CalendarRsvp, TimeEvent} from "@welshman/domain"
import {app} from "@app/core/app"
import {network, roomLists} from "@app/core/plugins"
import {reader} from "@app/core/domain"
import {sourceEvent} from "@app/core/sources"
import {clearReminders, isReminded, scheduleReminders} from "@app/tools/reminders"
import type {ReminderSource, Upcoming} from "@app/tools/reminders"
import {getEventStart, isAttending} from "@app/areas/spaces/calendar"

const getEventTitle = (event: TrustedEvent) => reader(TimeEvent)(event).title() || "Upcoming event"

const getEventRoom = (event: TrustedEvent) => reader(TimeEvent)(event).room()

const loadAttendedEvents = async (pubkey: string) => {
  const $network = network.get()
  const rsvpFilter = {kinds: [EVENT_RSVP], authors: [pubkey]}
  const hostedFilter = {kinds: [EVENT_TIME], authors: [pubkey]}
  const relays = await roomLists
    .get()
    .index.read(pubkey)
    .then(l => l?.urls() ?? [])

  await $network.load({relays, filters: [rsvpFilter, hostedFilter]})

  const {repository} = app.get()
  const [storedRsvps, storedHosted] = await Promise.all([
    repository.query([rsvpFilter]),
    repository.query([hostedFilter]),
  ])

  const rsvps = storedRsvps.flatMap(rsvp => {
    const rsvpReader = reader(CalendarRsvp)(rsvp)
    const address = rsvpReader.calendarEvent()

    return address ? [{address, attending: isAttending(rsvpReader.status())}] : []
  })

  const attended = rsvps.filter(({attending}) => attending).map(({address}) => address)
  const answered = new Set(rsvps.map(({address}) => address))

  // A host attends their own event, unless they have answered its RSVP otherwise.
  const hosted = storedHosted.filter(event => !answered.has(getAddress(event)))

  if (attended.length > 0) {
    await $network.load({relays, filters: getIdFilters(attended)})
  }

  const rsvped = await Promise.all(attended.map(address => repository.getEvent(address)))

  return [...removeUndefined(rsvped), ...hosted].flatMap((event): Upcoming[] => {
    const relay = sourceEvent(event).url
    const start = getEventStart(event)

    return relay && start && start > now()
      ? [{event, relay, h: getEventRoom(event), start, title: getEventTitle(event)}]
      : []
  })
}

export const calendarReminders: ReminderSource = {
  load: loadAttendedEvents,
}

export const setEventReminders = async (relay: string, event: TrustedEvent, attending: boolean) => {
  const start = getEventStart(event)

  const h = getEventRoom(event)

  if (attending && start && isReminded({relay, h})) {
    await scheduleReminders({event, relay, h, start, title: getEventTitle(event)})
  } else {
    await clearReminders({event, relay})
  }
}
