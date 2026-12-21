import type {Unsubscriber} from "svelte/store"
import {call, tryCatch} from "@welshman/lib"
import {synced, withGetter} from "@welshman/store"
import type {AppPolicy} from "@welshman/app"
import {UserError} from "@lib/util"
import {appPolicies} from "@app/core/app"
import {DUFFLEPUD_URL} from "@app/core/env"
import {Settings} from "@app/core/settings"
import {kv} from "@app/core/storage"

// The user's server, or empty when it's off. Kept on the device, so a restart doesn't use the default until the settings load.
export const dufflepudUrl = withGetter(
  synced({key: "dufflepudUrl", storage: kv, defaultValue: DUFFLEPUD_URL}),
)

export const normalizeDufflepudUrl = (value: string) => {
  const trimmed = value.trim()

  if (trimmed) {
    const url = tryCatch(() => new URL(trimmed))

    if (url?.protocol !== "https:" && url?.protocol !== "http:") {
      throw new UserError("Enter a Dufflepud server address that starts with https:// or http://.")
    }

    return (url.origin + url.pathname).replace(/\/+$/, "")
  }

  return ""
}

const dufflepudPolicy: AppPolicy = $app => {
  const pubkey = $app.user?.pubkey
  const unsubscribers: Unsubscriber[] = [
    dufflepudUrl.subscribe($dufflepudUrl => {
      $app.config.dufflepudUrl = $dufflepudUrl
    }),
  ]

  if (pubkey) {
    const settings = $app.use(Settings)

    unsubscribers.push(
      settings.index.subscribe($settings => {
        // Until the settings load their values are only the defaults
        if ($settings.has(pubkey)) {
          dufflepudUrl.set(settings.values.get().dufflepud_url)
        }
      }),
    )
  }

  return () => unsubscribers.forEach(call)
}

export const registerDufflepud = () => {
  appPolicies.push(dufflepudPolicy)
}
