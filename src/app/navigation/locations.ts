import {get, writable} from "svelte/store"
import * as nip19 from "nostr-tools/nip19"
import {page} from "$app/state"
import {tryCatch} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import type {TrustedEvent} from "@welshman/util"
import {
  COMMENT,
  LONG_FORM,
  MESSAGE,
  Address,
  EventRef,
  POLL,
  getIdOrAddress,
  hexTags,
  tagSpec,
  tagValue,
  tagValues,
} from "@welshman/util"
import {Comment} from "@welshman/domain"
import {DM_KINDS} from "@lib/util"
import {app} from "@app/core/app"
import {reader} from "@app/core/domain"
import {PLATFORM_URL} from "@app/core/env"
import {getRelayHints} from "@app/core/sources"
import type {Sourced} from "@app/core/sources"
import {userSpaceUrls} from "@app/core/user"
import {navigate} from "@app/navigation/navigate"
import type {NavigateOptions} from "@app/navigation/navigate"
import {openEventNote} from "@app/navigation/overlays"
import * as pages from "@app/navigation/pages"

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

const getMessagePath = (url: string, event: TrustedEvent) => {
  const h = tagValue(tagSpec("h"), event.tags)
  const at = event.created_at

  return h ? pages.room.path({url, h, at}) : pages.spaceChat.path({url, at})
}

const getSeenRelays = (event: TrustedEvent) =>
  Array.from(app.get().repository.tracker.getRelays(event.id))

// An event found by a link or a lookup is in the first of the user's spaces that sent it, or else in the relay that sent a room event, since only a space holds one.
export const sourceEvent = (event: TrustedEvent, relays = getSeenRelays(event)): Sourced => {
  const spaceUrls = get(userSpaceUrls)
  const url = relays.find(relay => spaceUrls.includes(relay))

  if (url) {
    return {event, url}
  } else if (tagValue(tagSpec("h"), event.tags)) {
    return {event, url: relays[0]}
  } else {
    return {event}
  }
}

// The page an event has of its own, in its space or on the network.
export const getEventPage = ({event, url}: Sourced): Maybe<string> => {
  if (DM_KINDS.includes(event.kind)) {
    return pages.conversation.path({
      pubkeys: [event.pubkey, ...tagValues(hexTags("p"), event.tags)],
    })
  }

  const {kind, idOrAddress} = getActivityTarget(event)

  // A comment inherits the h of the message it answers, so both anchor the same transcript.
  if (url) {
    return kind === MESSAGE
      ? getMessagePath(url, event)
      : pages.makeContentPath(url, kind, idOrAddress)
  }

  if (kind === LONG_FORM && idOrAddress && Address.isAddress(idOrAddress)) {
    return pages.networkArticle.path({
      address: idOrAddress,
      relays: getSeenRelays(event).slice(0, 3),
    })
  }
}

// Where an event opens: its own page, or else the note route, which shows anything over home.
export const getEventPath = (sourced: Sourced) => {
  const {event, url} = sourced
  const relays = getRelayHints(sourced).slice(0, 3)

  return getEventPage(sourced) ?? pages.note.path({ref: EventRef.fromEvent(event, relays), url})
}

export const makeEventPermalink = (sourced: Sourced) => {
  const path = getEventPath(sourced)
  const pointer = nip19.neventEncode({id: sourced.event.id, relays: getRelayHints(sourced)})

  return `${PLATFORM_URL}${path}${path.includes("?") ? "&" : "?"}event=${pointer}`
}

export const getPermalinkTarget = (url: URL) => {
  const pointer = url.searchParams.get("event")
  const decoded = pointer ? tryCatch(() => nip19.decode(pointer)) : undefined

  return decoded?.type === "nevent" ? decoded.data.id : undefined
}

// A store rather than a class on the node, which each row's class attribute would overwrite.
export const highlightedEvent = writable<string | undefined>(undefined)

export const scrollToEvent = (id: string) => {
  const element = document.querySelector(`[data-event="${id}"]`)

  if (element instanceof HTMLElement) {
    element.scrollIntoView({behavior: "smooth", block: "center"})
    highlightedEvent.set(id)
  }

  return element instanceof HTMLElement
}

// The page goToEvent navigates to, which a poll skips since it opens as a card over the page wherever it turns up.
export const getEventDestination = (sourced: Sourced) =>
  sourced.event.kind === POLL ? undefined : getEventPage(sourced)

export const goToEvent = (sourced: Sourced, options: NavigateOptions = {}) => {
  const {event} = sourced
  const path = getEventDestination(sourced)

  if (path) {
    if (!scrollToEvent(event.id)) {
      // A message's transcript anchors on its timestamp, so the pointer lets the jump wait
      // for this exact event instead of landing on whatever sits at or after the anchor.
      const pointer =
        event.kind === MESSAGE
          ? nip19.neventEncode({id: event.id, relays: getRelayHints(sourced)})
          : undefined
      const target = pointer ? `${path}${path.includes("?") ? "&" : "?"}event=${pointer}` : path
      const replaceState = target.replace(/\?.*$/, "") === page.url.pathname

      navigate(target, {replaceState, ...options})
    }
  } else {
    // An event with no page of its own opens over whatever is on screen.
    openEventNote(sourced, {replaceState: options.replaceState})
  }
}
