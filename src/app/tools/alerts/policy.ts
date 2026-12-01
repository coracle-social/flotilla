import {matchFilter, MESSAGE, WRAP} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"
import {DM_KINDS} from "@lib/util"
import type {NotificationLevel, NotificationSettings} from "@app/core/settings"
import {getResolvedNotificationPreference, isSilent} from "@app/tools/alerts/preferences"

const ALERT_TYPES = ["spaces", "mentions", "messages"] as const

export type AlertType = (typeof ALERT_TYPES)[number]

export type PushFilters = {key: string; filters: Filter[]; ignore: Filter[]}

const getAlertTypeFilter = (type: AlertType, pubkey: string): Filter => {
  switch (type) {
    case "spaces":
      return {kinds: [MESSAGE]}
    case "mentions":
      return {kinds: [MESSAGE], "#p": [pubkey]}
    case "messages":
      return {kinds: DM_KINDS, "#p": [pubkey]}
  }
}

// A relay sees a direct message as the gift wrap, while we see the rumor inside it.
export const getAlertWireFilter = (type: AlertType, pubkey: string): Filter => {
  const filter = getAlertTypeFilter(type, pubkey)

  return type === "messages" ? {...filter, kinds: [WRAP]} : filter
}

export const getAlertTypes = (event: TrustedEvent, pubkey: string): AlertType[] =>
  ALERT_TYPES.filter(type => matchFilter(getAlertTypeFilter(type, pubkey), event))

// NIP-9a ignores apply to a whole subscription, so Mentions rooms in an All space need a second one.
export const getSpacePushFilters = (
  settings: NotificationSettings,
  url: string,
  pubkey: string,
): PushFilters[] => {
  const {level} = getResolvedNotificationPreference(settings, url)
  const rooms = Object.entries(settings.spaces.overrides[url]?.rooms ?? {})
  const roomsWhere = (match: (level: NotificationLevel) => boolean) =>
    rooms.flatMap(([h, room]) => (room.level && match(room.level) ? [h] : []))
  const everything = getAlertWireFilter("spaces", pubkey)
  const mentions = getAlertWireFilter("mentions", pubkey)
  const allRooms = roomsWhere(level => level === "all")
  const mentionRooms = roomsWhere(level => level === "mentions")
  const silentRooms = roomsWhere(isSilent)
  const subscriptions: PushFilters[] = []

  if (level === "all") {
    const quieter = [...mentionRooms, ...silentRooms]

    subscriptions.push({
      key: "spaces",
      filters: [everything],
      ignore: quieter.length > 0 ? [{"#h": quieter}] : [],
    })

    if (mentionRooms.length > 0) {
      subscriptions.push({
        key: "mentions",
        filters: [{...mentions, "#h": mentionRooms}],
        ignore: [],
      })
    }
  } else if (level === "mentions") {
    const filters = [mentions]

    if (allRooms.length > 0) {
      filters.push({...everything, "#h": allRooms})
    }

    subscriptions.push({
      key: "spaces",
      filters,
      ignore: silentRooms.length > 0 ? [{"#h": silentRooms}] : [],
    })
  } else {
    const filters: Filter[] = []

    if (allRooms.length > 0) {
      filters.push({...everything, "#h": allRooms})
    }

    if (mentionRooms.length > 0) {
      filters.push({...mentions, "#h": mentionRooms})
    }

    subscriptions.push({key: "spaces", filters, ignore: []})
  }

  return subscriptions
}

export const getMessagePushFilters = (settings: NotificationSettings, pubkey: string): Filter[] =>
  settings.messages.level === "all" ? [getAlertWireFilter("messages", pubkey)] : []
