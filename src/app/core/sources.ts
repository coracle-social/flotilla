import {derived} from "svelte/store"
import type {Readable} from "svelte/store"
import {pluck} from "@welshman/lib"
import {sortEventsDesc, tagSpec, tagValue} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"
import {Events} from "@welshman/app"
import {fromApp} from "@app/core/app"

// How a view asks a relay for events: as one of its spaces, or as part of the network.
export type RelayRole = "space" | "network"

// An event and the space a view read it from; without a url it came from the network.
export type Sourced = {event: TrustedEvent; url?: string}

export const fromSpace = (url: string, events: TrustedEvent[]): Sourced[] =>
  events.map(event => ({event, url}))

// A network relay can't hold a room, so a room event read from one is left out.
export const fromNetwork = (events: TrustedEvent[]): Sourced[] =>
  events.filter(event => !tagValue(tagSpec("h"), event.tags)).map(event => ({event}))

// What a view reads for these filters, newest first: what its space sent, or the network's events less room events.
export const deriveEventsFrom = (filters: Filter[], url?: string): Readable<TrustedEvent[]> =>
  url
    ? derived(
        fromApp($app => $app.use(Events).forUrl(url, filters).$),
        sortEventsDesc,
      )
    : derived(
        fromApp($app => $app.use(Events).desc(filters).$),
        $events => pluck("event", fromNetwork($events)),
      )
