import {matchFilter, MESSAGE, WRAP, WRAPPED_KINDS} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"

const ALERT_TYPES = ["spaces", "mentions", "messages"] as const

export type AlertType = (typeof ALERT_TYPES)[number]

export const getAlertFilter = (type: AlertType, pubkey: string): Filter => {
  switch (type) {
    case "spaces":
      return {kinds: [MESSAGE]}
    case "mentions":
      return {kinds: [MESSAGE], "#p": [pubkey]}
    case "messages":
      return {kinds: WRAPPED_KINDS, "#p": [pubkey]}
  }
}

// A relay sees a direct message as the gift wrap, while we see the rumor inside it.
export const getAlertWireFilter = (type: AlertType, pubkey: string): Filter => {
  const filter = getAlertFilter(type, pubkey)

  return type === "messages" ? {...filter, kinds: [WRAP]} : filter
}

export const getAlertTypes = (event: TrustedEvent, pubkey: string): AlertType[] =>
  ALERT_TYPES.filter(type => matchFilter(getAlertFilter(type, pubkey), event))
