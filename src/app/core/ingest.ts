import {writable} from "svelte/store"
import {call, pushToMapKey, uniq} from "@welshman/lib"
import type {TrustedEvent} from "@welshman/util"
import {Logger, makeAppPolicyIngest} from "@welshman/app"
import type {AppPolicy} from "@welshman/app"
import {appPolicies} from "@app/core/app"
import {Settings} from "@app/core/settings"

// Relays sending events with empty signatures, which the user has yet to decide whether to trust.
export const relaysPendingTrust = writable<string[]>([])

// A relay the user trusts may strip signatures, and an unsigned event from any other waits until they decide.
const ingestPolicy: AppPolicy = app => {
  const settings = app.use(Settings).values
  const held = new Map<string, TrustedEvent[]>()

  const hold = (event: TrustedEvent, url: string) => {
    if (!event.sig) {
      app.use(Logger).log("ingestPolicy", {url, event})

      if (!held.has(url)) {
        relaysPendingTrust.update($urls => uniq([...$urls, url]))
      }

      pushToMapKey(held, url, event)
    }
  }

  const unsubscribers = [
    makeAppPolicyIngest({
      isTrusted: url => settings.get().trusted_relays.includes(url),
      onUnverified: hold,
    })(app),
    settings.$.subscribe($settings => {
      for (const url of $settings.trusted_relays) {
        for (const event of held.get(url) ?? []) {
          app.ingestEvent(event, url)
        }

        held.delete(url)
      }

      relaysPendingTrust.update($urls => $urls.filter(url => held.has(url)))
    }),
  ]

  return () => {
    unsubscribers.forEach(call)
    relaysPendingTrust.set([])
  }
}

export const registerIngest = () => {
  appPolicies.push(ingestPolicy)
}
