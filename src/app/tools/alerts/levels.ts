import type {Maybe} from "@welshman/lib"
import {matchFilter} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"
import type {NotificationLevel} from "@app/core/settings"
import {getAlertFilter} from "@app/tools/alerts/policy"
import type {AlertType} from "@app/tools/alerts/policy"

// All alerts about every message in a space, Mentions about those that mention you, and the others about none.
const getLevelAlertType = (level: NotificationLevel): Maybe<AlertType> => {
  switch (level) {
    case "all":
      return "spaces"
    case "mentions":
      return "mentions"
    default:
      return undefined
  }
}

export const isAlerting = (level: NotificationLevel) => Boolean(getLevelAlertType(level))

// Every message in a space includes the ones that mention you, so All alerts about more than Mentions.
export const alertsLessThan = (level: NotificationLevel, other: NotificationLevel) => {
  switch (other) {
    case "all":
      return level !== "all"
    case "mentions":
      return !isAlerting(level)
    default:
      return false
  }
}

// The space messages that alert at a level, as relays are asked to push them and as the app checks them.
export const getLevelFilter = (level: NotificationLevel, pubkey: string): Maybe<Filter> => {
  const type = getLevelAlertType(level)

  return type ? getAlertFilter(type, pubkey) : undefined
}

export const shouldAlert = (level: NotificationLevel, event: TrustedEvent, pubkey: string) => {
  const filter = getLevelFilter(level, pubkey)

  return Boolean(filter && matchFilter(filter, event))
}

// Badges only keeps unread dots, and Off hides them too.
export const showsDots = (level: NotificationLevel) => level !== "off"
