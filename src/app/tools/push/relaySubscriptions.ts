import {equals, throttle} from "@welshman/lib"
import type {Filter} from "@welshman/util"
import {merged} from "@welshman/store"
import {User} from "@welshman/app"
import {app} from "@app/core/app"
import {messagingRelayLists, roomLists} from "@app/core/plugins"
import {userNotificationSettings} from "@app/tools/alerts/preferences"
import {getMessagePushFilters, getSpacePushFilters} from "@app/tools/alerts/policy"
import type {PushFilters} from "@app/tools/alerts/policy"

export type RelaySubscription = PushFilters & {relay: string}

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
