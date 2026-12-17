import {derived, get, readable} from "svelte/store"
import type {Readable} from "svelte/store"

// A kind of call an area runs, such as a voice room or a direct call, and how to end it.
export type CallSource = {
  isActive: Readable<boolean>
  end: () => Promise<unknown>
}

const sources: CallSource[] = []

// Each area reports its calls here, so the app holds one call at a time without this tool importing any area.
export const registerCall = (source: CallSource) => {
  sources.push(source)
}

const getActiveSources = (except?: CallSource) =>
  sources.filter(source => source !== except && get(source.isActive))

export const isInCall = (except?: CallSource) => getActiveSources(except).length > 0

// Joined on first subscribe, since the areas register their calls after this module loads.
export const isAnyCallActive = readable(false, set =>
  derived(
    sources.map(source => source.isActive),
    $isActive => $isActive.includes(true),
  ).subscribe(set),
)

// Ends every call but `except`'s, which is the one an area is about to start.
export const endCalls = async (except?: CallSource) => {
  await Promise.all(getActiveSources(except).map(source => source.end()))
}
