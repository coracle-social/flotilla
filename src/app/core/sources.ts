import {derived} from "svelte/store"
import type {Readable} from "svelte/store"
import type {Maybe} from "@welshman/lib"
import {sortEventsDesc, tagSpec, tagValue} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"
import {Events} from "@welshman/app"
import {app, fromApp} from "@app/core/app"

// How a view asks a relay for events: as one of its spaces, or as part of the network.
export type RelayRole = "space" | "network"

// An event and the space a view read it from; without a url it came from the network.
export type Sourced = {event: TrustedEvent; url?: string}

// Where to point at an event: the space it was read from, or the relays it was seen on.
export const getRelayHints = ({event, url}: Sourced) =>
  url ? [url] : Array.from(app.get().repository.tracker.getRelays(event.id))

export const fromSpace = (url: string, events: TrustedEvent[]): Sourced[] =>
  events.map(event => ({event, url}))

// A network relay can't hold a room, so a room event is never the network's.
export const isNetworkEvent = (event: TrustedEvent) => !tagValue(tagSpec("h"), event.tags)

export const fromNetwork = (events: TrustedEvent[]): Sourced[] =>
  events.filter(isNetworkEvent).map(event => ({event}))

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
