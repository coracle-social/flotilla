import {derived, get} from "svelte/store"
import type {Readable} from "svelte/store"
import type {Maybe} from "@welshman/lib"
import {
  CLASSIFIED,
  COMMENT,
  EVENT_TIME,
  LONG_FORM,
  MESSAGE,
  PINBOARD,
  POLL,
  THREAD,
  ZAP_GOAL,
  getIdOrAddress,
  sortEventsDesc,
  tagSpec,
  tagValue,
} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"
import {Comment} from "@welshman/domain"
import {Events} from "@welshman/app"
import {app, fromApp} from "@app/core/app"
import {reader} from "@app/core/domain"
import {userSpaceUrls} from "@app/core/user"

// The kinds that each have a section of their own in a space.
export const CONTENT_KINDS = [ZAP_GOAL, EVENT_TIME, THREAD, CLASSIFIED, POLL, PINBOARD, LONG_FORM]

// How a view asks a relay for events: as one of its spaces, or as part of the network.
export type SourceRole = "space" | "network"

// An event and the space a view read it from; without a url it came from the network.
export type Sourced = {event: TrustedEvent; url?: string}

const getSeenRelays = (event: TrustedEvent) =>
  Array.from(app.get().repository.tracker.getRelays(event.id))

// Where to point at an event: the space it was read from, or the relays it was seen on.
export const getSourceRelays = ({event, url}: Sourced) => (url ? [url] : getSeenRelays(event))

export const fromSpace = (url: string, events: TrustedEvent[]): Sourced[] =>
  events.map(event => ({event, url}))

// A network relay can't hold a room, so a room event is never the network's.
export const isNetworkEvent = (event: TrustedEvent) => !tagValue(tagSpec("h"), event.tags)

export const fromNetwork = (events: TrustedEvent[]): Sourced[] =>
  events.filter(isNetworkEvent).map(event => ({event}))

// What an event is activity on: the root a comment sits under, or the event itself.
export const getActivityTarget = (event: TrustedEvent) => {
  if (event.kind === COMMENT) {
    const root = reader(Comment)(event).root()
    const idOrAddress = root?.getAddressOrId()

    if (root?.kind && idOrAddress) {
      return {kind: root.kind, idOrAddress}
    }
  }

  return {kind: event.kind, idOrAddress: getIdOrAddress(event)}
}

// A space relay may also be an outbox, so an event outside a room is a space's only where the space has a page for it.
const hasSpacePage = (event: TrustedEvent) => {
  const {kind} = getActivityTarget(event)

  return kind === MESSAGE || CONTENT_KINDS.includes(kind)
}

// An event whose read was lost is in the hinted space if that space sent it, else in the first of the user's spaces that did, else, for a room event, in whichever relay did.
export const sourceEvent = (event: TrustedEvent, hint?: string): Sourced => {
  const relays = getSeenRelays(event)
  const spaceUrls = get(userSpaceUrls)
  const url = hint && relays.includes(hint) ? hint : relays.find(relay => spaceUrls.includes(relay))

  if (isNetworkEvent(event)) {
    return url && hasSpacePage(event) ? {event, url} : {event}
  } else {
    return {event, url: url ?? relays[0]}
  }
}

// What a view reads for these filters, newest first: what its space sent, or the network's events less room events.
export const deriveEventsFrom = (filters: Filter[], url?: string): Readable<TrustedEvent[]> =>
  url
    ? derived(
        fromApp($app => $app.use(Events).forUrl(url, filters).$),
        sortEventsDesc,
      )
    : derived(
        fromApp($app => $app.use(Events).desc(filters).$),
        $events => $events.filter(isNetworkEvent),
      )

// The event a view is about, loaded from these relays: as its space has it, or the network's unless it's a room event.
export const deriveEventFrom = (
  idOrAddress: string,
  relays: string[],
  url?: string,
): Readable<Maybe<TrustedEvent>> => {
  const event = fromApp($app => $app.use(Events).one(idOrAddress, relays).$)

  return url
    ? event
    : derived(event, $event => ($event && isNetworkEvent($event) ? $event : undefined))
}
