import {get, writable} from "svelte/store"
import {ago, now, spec, uniq} from "@welshman/lib"

// An emoji shown in the call, with everyone who sent it while it waited or showed.
export type CallReaction = {
  id: number
  emoji: string
  pubkeys: string[]
}

// The first is on screen, and the rest wait their turn.
export const callReactions = writable<CallReaction[]>([])

const reactedAtByPubkey = new Map<string, number[]>()

let nextId = 0
let expiry: ReturnType<typeof setTimeout> | undefined

const expire = () => {
  callReactions.update(reactions => reactions.slice(1))
  expiry = undefined

  if (get(callReactions).length > 0) {
    expiry = setTimeout(expire, 3000)
  }
}

export const allowCallReaction = (pubkey: string) => {
  const recent = (reactedAtByPubkey.get(pubkey) ?? []).filter(t => t > ago(10))

  if (recent.length < 5) {
    reactedAtByPubkey.set(pubkey, [...recent, now()])

    return true
  }

  return false
}

export const addCallReaction = (pubkey: string, emoji: string) => {
  callReactions.update(reactions => {
    const match = reactions.find(spec({emoji}))

    if (match) {
      return reactions.map(r => (r === match ? {...r, pubkeys: uniq([...r.pubkeys, pubkey])} : r))
    }

    return [...reactions, {id: nextId++, emoji, pubkeys: [pubkey]}]
  })

  expiry ??= setTimeout(expire, 3000)
}

export const clearCallReactions = () => {
  clearTimeout(expiry)
  expiry = undefined
  callReactions.set([])
  reactedAtByPubkey.clear()
}
