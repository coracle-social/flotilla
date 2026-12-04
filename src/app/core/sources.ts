import {tagSpec, tagValue} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"

// How a view asks a relay for events: as one of its spaces, or as part of the network.
export type RelayRole = "space" | "network"

// An event and the space a view read it from; without a url it came from the network.
export type Sourced = {event: TrustedEvent; url?: string}

export const fromSpace = (url: string, events: TrustedEvent[]): Sourced[] =>
  events.map(event => ({event, url}))

// A network relay can't hold a room, so a room event read from one is left out.
export const fromNetwork = (events: TrustedEvent[]): Sourced[] =>
  events.filter(event => !tagValue(tagSpec("h"), event.tags)).map(event => ({event}))
