import {equals, throttle} from "@welshman/lib"
import type {Filter} from "@welshman/util"
import {merged} from "@welshman/store"
import {User} from "@welshman/app"
import {app} from "@app/core/app"
import {messagingRelayLists, roomLists} from "@app/core/plugins"
import {NOTIFICATION_LEVELS} from "@app/core/settings"
import type {NotificationSettings} from "@app/core/settings"
import {
  getResolvedNotificationPreference,
  userNotificationSettings,
} from "@app/tools/alerts/preferences"
import {getAlertWireFilter} from "@app/tools/alerts/policy"
import {alertsLessThan, getLevelFilter} from "@app/tools/alerts/levels"

type PushFilters = {key: string; filters: Filter[]; ignore: Filter[]}

export type RelaySubscription = PushFilters & {relay: string}

// NIP-9a ignores apply to a whole subscription, so rooms that alert about less than their space need one of their own.
const getSpacePushFilters = (
  settings: NotificationSettings,
  url: string,
  pubkey: string,
): PushFilters[] => {
  const {level} = getResolvedNotificationPreference(settings, url)
  const spaceFilter = getLevelFilter(level, pubkey)
  const rooms = Object.entries(settings.spaces.overrides[url]?.rooms ?? {})
  const filters = spaceFilter ? [spaceFilter] : []
  const quieterRooms: string[] = []
  const quieterSubscriptions: PushFilters[] = []

  for (const roomLevel of NOTIFICATION_LEVELS) {
    const roomsAtLevel = rooms.flatMap(([h, room]) => (room.level === roomLevel ? [h] : []))
    const roomFilter = getLevelFilter(roomLevel, pubkey)

    if (alertsLessThan(roomLevel, level)) {
      quieterRooms.push(...roomsAtLevel)

      if (roomFilter && roomsAtLevel.length > 0) {
        quieterSubscriptions.push({
          key: roomLevel,
          filters: [{...roomFilter, "#h": roomsAtLevel}],
          ignore: [],
        })
      }
    } else if (roomFilter && roomsAtLevel.length > 0 && alertsLessThan(level, roomLevel)) {
      filters.push({...roomFilter, "#h": roomsAtLevel})
    }
  }

  const ignore = quieterRooms.length > 0 ? [{"#h": quieterRooms}] : []

  return [{key: "spaces", filters, ignore}, ...quieterSubscriptions]
}

const getMessagePushFilters = (settings: NotificationSettings, pubkey: string): Filter[] =>
  settings.messages.level === "all" ? [getAlertWireFilter("messages", pubkey)] : []

const diffRelaySubscriptions = (
  current: Map<string, RelaySubscription>,
  next: Map<string, RelaySubscription>,
): {added: RelaySubscription[]; removed: RelaySubscription[]} => {
  const added: RelaySubscription[] = []
  const removed: RelaySubscription[] = []

  for (const [id, subscription] of next) {
    if (!equals(subscription, current.get(id))) {
      added.push(subscription)
    }
  }

  for (const [id, subscription] of current) {
    if (!next.has(id)) {
      removed.push(subscription)
    }
  }

  return {added, removed}
}

// NIP-9a: asks a relay to post matching events to the push server's callback
export const syncRelaySubscriptions = (
  signal: AbortSignal,
  sync: (changes: {
    subscriptions: RelaySubscription[]
    added: RelaySubscription[]
    removed: RelaySubscription[]
  }) => void,
) => {
  const $pubkey = User.require(app.get()).pubkey
  let subscriptions = new Map<string, RelaySubscription>()

  const unsubscribe = merged([
    roomLists.get().urls($pubkey).$,
    messagingRelayLists.get().urls($pubkey).$,
    userNotificationSettings,
  ]).subscribe(
    throttle(3000, ([$spaceUrls, $messagingUrls, $settings]) => {
      const next = new Map<string, RelaySubscription>()
      const messageFilters = getMessagePushFilters($settings, $pubkey)

      const addSubscription = (relay: string, key: string, filters: Filter[], ignore: Filter[]) => {
        if (filters.length > 0) {
          next.set(`${relay}:${key}`, {relay, key, filters, ignore})
        }
      }

      for (const url of $spaceUrls) {
        for (const {key, filters, ignore} of getSpacePushFilters($settings, url, $pubkey)) {
          addSubscription(url, key, filters, ignore)
        }
      }

      for (const url of $messagingUrls) {
        addSubscription(url, "messages", messageFilters, [])
      }

      const {added, removed} = diffRelaySubscriptions(subscriptions, next)

      subscriptions = next

      if (added.length > 0 || removed.length > 0) {
        sync({subscriptions: Array.from(next.values()), added, removed})
      }
    }),
  )

  signal.addEventListener("abort", unsubscribe)
}
