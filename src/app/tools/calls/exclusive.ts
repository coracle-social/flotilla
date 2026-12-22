import {derived, get, readable} from "svelte/store"
import type {Readable} from "svelte/store"

// A kind of call an area runs, such as a voice room or a direct call, and how to end it.
export type CallSource = {
  isActive: Readable<boolean>
  isIncoming: Readable<boolean>
  end: () => Promise<unknown>
}

const sources: CallSource[] = []

// Each area reports its calls here, so the app holds one call at a time without this tool importing any area.
export const registerCall = (source: CallSource) => {
  sources.push(source)
}

const getActiveSources = (except?: CallSource) =>
  sources.filter(source => source !== except && get(source.isActive))

// A call still ringing for the user isn't one they're in until they answer it.
export const isInCall = (except?: CallSource) =>
  getActiveSources(except).some(source => !get(source.isIncoming))

// Joined on first subscribe, since the areas register their calls after this module loads.
export const isAnyCallActive = readable(false, set =>
  derived(
    sources.map(source => source.isActive),
    $isActive => $isActive.includes(true),
  ).subscribe(set),
)

// A call the user has answered, started or joined, which a ringing one isn't yet.
export const isCallJoined = readable(false, set =>
  derived(
    sources.map(source =>
      derived(
        [source.isActive, source.isIncoming],
        ([$isActive, $isIncoming]) => $isActive && !$isIncoming,
      ),
    ),
    $isJoined => $isJoined.includes(true),
  ).subscribe(set),
)

// Ends every call but `except`'s, which is the one an area is about to start.
export const endCalls = async (except?: CallSource) => {
  await Promise.all(getActiveSources(except).map(source => source.end()))
}
