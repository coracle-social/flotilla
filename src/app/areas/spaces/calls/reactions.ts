import {get, writable} from "svelte/store"
import {removeUndefined, spec, uniq} from "@welshman/lib"
import {pubkeyFromLiveKitIdentity} from "@app/areas/spaces/calls/participants"

// An emoji shown in the call, with everyone who sent it while it waited or showed.
export type CallReaction = {
  id: number
  emoji: string
  pubkeys: string[]
}

// The first is on screen, and the rest wait their turn.
export const callReactions = writable<CallReaction[]>([])

let nextId = 0
let expiry: ReturnType<typeof setTimeout> | undefined

const expire = () => {
  callReactions.update(reactions => reactions.slice(1))
  expiry = undefined

  if (get(callReactions).length > 0) {
    expiry = setTimeout(expire, 3000)
  }
}

export const addCallReaction = (liveKitIdentity: string, emoji: string) => {
  const pubkeys = removeUndefined([pubkeyFromLiveKitIdentity(liveKitIdentity)])

  callReactions.update(reactions => {
    const match = reactions.find(spec({emoji}))

    if (match) {
      return reactions.map(r =>
        r === match ? {...r, pubkeys: uniq([...r.pubkeys, ...pubkeys])} : r,
      )
    }

    return [...reactions, {id: nextId++, emoji, pubkeys}]
  })

  expiry ??= setTimeout(expire, 3000)
}

export const clearCallReactions = () => {
  clearTimeout(expiry)
  expiry = undefined
  callReactions.set([])
}
