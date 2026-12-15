import * as nip19 from "nostr-tools/nip19"
import {EventRef, MESSAGE} from "@welshman/util"
import type {IEventRef} from "@welshman/util"
import {goto, pushState, replaceState} from "$app/navigation"
import {page} from "$app/state"
import {getSourceRelays} from "@app/core/sources"
import type {Sourced} from "@app/core/sources"
import {popHistory, traverse} from "@app/navigation/dialogs"
import {getHomePath} from "@app/navigation/history"
import {getEventDestination, scrollToEvent} from "@app/navigation/locations"
import {navigate} from "@app/navigation/navigate"
import type {NavigateOptions} from "@app/navigation/navigate"
import {decodeRelay, encodeRelay} from "@app/navigation/pages"

// A note opens over the page with its pointer and its space in the url, so it survives a reload and can be shared.
const withNote = (url: URL, nevent?: string, space?: string) => {
  const next = new URL(url)

  if (nevent) {
    next.searchParams.set("note", nevent)
  } else {
    next.searchParams.delete("note")
  }

  if (space) {
    next.searchParams.set("space", space)
  } else {
    next.searchParams.delete("space")
  }

  return next
}

// Shallow routing keeps page.url at the page's own url, so only a real load reads the note from it.
export const getNoteOverlay = () => {
  const nevent = page.state.note ?? page.url.searchParams.get("note")
  const space = page.state.note ? page.state.noteSpace : page.url.searchParams.get("space")
  const ref = nevent ? EventRef.fromNip19(nevent) : undefined

  if (ref) {
    return {ref, url: space ? decodeRelay(space) : undefined, reply: Boolean(page.state.reply)}
  }
}

export type OpenNoteOptions = {
  // The space the note was read from, which its replies and reactions go to.
  url?: string
  reply?: boolean
  replaceState?: boolean
}

// The note covers any dialog that was open, which comes back once the note is closed.
export const openNote = (ref: IEventRef, options: OpenNoteOptions = {}) =>
  traverse(() => {
    const note = new EventRef(ref).toNip19()
    const noteSpace = options.url ? encodeRelay(options.url) : undefined
    const url = withNote(page.url, note, noteSpace)
    const state = {...page.state, modals: [], note, noteSpace, reply: options.reply}

    if (options.replaceState) {
      replaceState(url, {...state, ownsNote: Boolean(page.state.ownsNote)})
    } else {
      pushState(url, {...state, ownsNote: true})
    }
  })

// An event already on screen opens as a note in the space it was read from, or pointed at the relays it was seen on.
export const openEventNote = (sourced: Sourced, options: Omit<OpenNoteOptions, "url"> = {}) =>
  openNote(EventRef.fromEvent(sourced.event, getSourceRelays(sourced)), {
    ...options,
    url: sourced.url,
  })

// A note opened by a link or a reload has no entry of its own, so closing it reloads the page without it.
export const closeNote = () =>
  traverse(async () => {
    if (page.state.ownsNote) {
      await popHistory()
    } else {
      await goto(withNote(page.url), {replaceState: true, noScroll: true, keepFocus: true})
    }
  })

// A url resolving to a note has nothing on screen to open it over, so the app goes behind it.
export const goToNote = (ref: IEventRef, url?: string) => {
  const nevent = new EventRef(ref).toNip19()
  const next = withNote(
    new URL(getHomePath(), page.url),
    nevent,
    url ? encodeRelay(url) : undefined,
  )

  return navigate(next.pathname + next.search, {replaceState: true})
}

export const goToEvent = (sourced: Sourced, options: NavigateOptions = {}) => {
  const {event} = sourced
  const path = getEventDestination(sourced)

  if (path) {
    if (!scrollToEvent(event.id)) {
      // A message's transcript anchors on its timestamp, so the pointer lets the jump wait
      // for this exact event instead of landing on whatever sits at or after the anchor.
      const pointer =
        event.kind === MESSAGE
          ? nip19.neventEncode({id: event.id, relays: getSourceRelays(sourced)})
          : undefined
      const target = pointer ? `${path}${path.includes("?") ? "&" : "?"}event=${pointer}` : path
      const isCurrentPage = target.replace(/\?.*$/, "") === page.url.pathname

      navigate(target, {replaceState: isCurrentPage, ...options})
    }
  } else {
    // An event with no page of its own opens over whatever is on screen.
    openEventNote(sourced, {replaceState: options.replaceState})
  }
}
