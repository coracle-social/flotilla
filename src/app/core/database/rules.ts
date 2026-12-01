import {MONTH, int, isDefined, max, now} from "@welshman/lib"
import {
  BLOSSOM_SERVERS,
  FOLLOWS,
  MESSAGING_RELAYS,
  MUTES,
  PROFILE,
  RELAYS,
  isReplaceable,
} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"
import type {Retention} from "@app/core/database/retention"

// A ttl bounds an event by how long ago it was cached, and a maxAge by its own age.
type RetentionRule = {
  match: (event: TrustedEvent, pubkey: string) => boolean
  maxAge?: number
  ttl?: number
  // Anything the app reads through a relay is useless without the provenance keying it to one.
  provenance?: boolean
}

// Profiles and the lists every part of the app reads; everything else is registered by its owner.
const rules: RetentionRule[] = [
  {
    match: event =>
      [PROFILE, FOLLOWS, MUTES, RELAYS, BLOSSOM_SERVERS, MESSAGING_RELAYS].includes(event.kind),
    ttl: int(1, MONTH),
  },
]

export const registerRetention = (rule: RetentionRule) => {
  rules.push(rule)
}

// The user's own events are state rather than cache, so no ttl expires them.
const getDeadline = ({maxAge, ttl}: RetentionRule, event: TrustedEvent, pubkey: string) => {
  const deadlines: number[] = []

  if (maxAge) {
    deadlines.push(event.created_at + maxAge)
  }

  if (ttl && event.pubkey !== pubkey) {
    deadlines.push(now() + ttl)
  }

  return deadlines.length > 0 ? Math.min(...deadlines) : undefined
}

// Kept no longer than the next sweep
export const release = (id: string): Retention => ({id, keepUntil: now(), provenance: false})

// The longest any rule keeps the event, and provenance only if every rule keeping it needs it.
export const getRetention = (event: TrustedEvent, pubkey: string): Retention => {
  const matching = rules.filter(rule => rule.match(event, pubkey))
  const deadlines = matching.map(rule => getDeadline(rule, event, pubkey))

  if (matching.length > 0) {
    return {
      id: event.id,
      // A rule without a deadline keeps what it matches for good
      keepUntil: deadlines.every(isDefined) ? max(deadlines) : undefined,
      provenance: matching.every(rule => rule.provenance),
    }
  }

  return release(event.id)
}

// Whether a rule keeps the event past now, which is what earns it a place in sqlite
const isKept = (event: TrustedEvent, pubkey: string) => {
  const matching = rules.filter(rule => rule.match(event, pubkey))

  return matching.some(rule => {
    const deadline = getDeadline(rule, event, pubkey)

    return !deadline || deadline > now()
  })
}

// Every version of an address must reach the same child, so sqlite takes every replaceable
export const isStored = (event: TrustedEvent, pubkey: string) =>
  isReplaceable(event) || isKept(event, pubkey)
