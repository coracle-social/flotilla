import {groupBy, remove, sortBy, spec} from "@welshman/lib"
import {
  CALL_ANSWER,
  CALL_HANGUP,
  CALL_OFFER,
  CALL_REJECT,
  hexTags,
  sortEventsAsc,
  tagValues,
  getCallId,
  getCallMembers,
  getCallType,
} from "@welshman/util"
import type {TrustedEvent, CallType} from "@welshman/util"

// The signals that tell how a call went, unlike the candidates and renegotiations that set it up.
export const CALL_HISTORY_KINDS = [CALL_OFFER, CALL_ANSWER, CALL_REJECT, CALL_HANGUP]

// The reason a hangup gives when the call never connected after it was answered.
export const CONNECTION_FAILED = "Connection failed"

// How a call went for the user: an incoming one is missed, declined or completed, and an outgoing one unanswered, declined, busy or completed, and an answered one can fail to connect.
export type CallOutcome = "missed" | "declined" | "unanswered" | "busy" | "completed" | "failed"

export type CallHistoryEntry = {
  id: string
  caller: string
  type: CallType
  members: string[]
  startedAt: number
  outcome: CallOutcome
  // Seconds from the first answer to the hangup that ended the call for the user, when the device saw both
  duration?: number
}

const isReply = (event: TrustedEvent) => event.kind === CALL_ANSWER || event.kind === CALL_REJECT

// A device that missed the offer, such as a closed one, tells the caller from what the others sent.
const getCaller = (events: TrustedEvent[], members: string[], pubkey: string) => {
  const offer = events.find(spec({kind: CALL_OFFER}))
  const others = remove(pubkey, members)
  const theirs = events.filter(event => event.pubkey !== pubkey)

  if (offer) {
    return offer.pubkey
  }

  // Between two people, the other one answers or declines only an offer the user made from another device
  if (others.length === 1 && theirs.some(isReply)) {
    return pubkey
  }

  return theirs[0]?.pubkey ?? others[0] ?? pubkey
}

// A hangup the user sent only to people who never answered stopped their ringing rather than the call.
const getEnd = (events: TrustedEvent[], joined: Set<string>, pubkey: string) => {
  const hangups = events.filter(spec({kind: CALL_HANGUP}))
  const isFinal = (hangup: TrustedEvent) =>
    tagValues(hexTags("p"), hangup.tags).some(member => joined.has(member))
  const mine = hangups.filter(hangup => hangup.pubkey === pubkey && isFinal(hangup))
  const theirs = hangups.filter(hangup => hangup.pubkey !== pubkey)

  return mine.at(-1) ?? theirs.at(-1)
}

const getOutcome = (isOutgoing: boolean, replies: TrustedEvent[]): CallOutcome => {
  const answers = replies.filter(spec({kind: CALL_ANSWER}))
  const rejects = replies.filter(spec({kind: CALL_REJECT}))

  if (answers.length > 0) {
    return "completed"
  } else if (rejects.some(reject => reject.content !== "busy")) {
    return "declined"
  } else if (isOutgoing) {
    return rejects.length > 0 ? "busy" : "unanswered"
  } else {
    return "missed"
  }
}

// One call from its signals, oldest first, as the user saw it.
const getEntry = (id: string, events: TrustedEvent[], pubkey: string): CallHistoryEntry => {
  const offer = events.find(spec({kind: CALL_OFFER}))
  const opening = offer ?? events[0]
  const members = getCallMembers(opening)
  const caller = getCaller(events, members, pubkey)
  const isOutgoing = caller === pubkey
  // An outgoing call waits on the others' replies, and an incoming one on the user's, from any of their devices
  const replies = events.filter(event => isReply(event) && isOutgoing !== (event.pubkey === pubkey))
  const outcome = getOutcome(isOutgoing, replies)
  const answer = replies.find(spec({kind: CALL_ANSWER}))
  const joined = new Set([caller, ...events.filter(spec({kind: CALL_ANSWER})).map(e => e.pubkey)])
  const end = answer && getEnd(events, joined, pubkey)
  const entry = {id, caller, type: getCallType(opening), members, startedAt: opening.created_at}

  if (end?.content === CONNECTION_FAILED) {
    return {...entry, outcome: "failed"}
  } else if (answer && end) {
    return {...entry, outcome, duration: Math.max(0, end.created_at - answer.created_at)}
  } else {
    return {...entry, outcome}
  }
}

// Every call in the events, newest first, one per call-id.
export const getCallHistory = (events: TrustedEvent[], pubkey: string) => {
  const eventsByCallId = groupBy(getCallId, sortEventsAsc(events))
  const entries: CallHistoryEntry[] = []

  for (const [id, callEvents] of eventsByCallId) {
    if (id) {
      entries.push(getEntry(id, callEvents, pubkey))
    }
  }

  return sortBy(entry => -entry.startedAt, entries)
}
