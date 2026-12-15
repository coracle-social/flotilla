import {ago, now, spec, uniq} from "@welshman/lib"

// An emoji shown in the call, with everyone who sent it while it waited or showed.
export type CallReaction = {
  id: number
  emoji: string
  pubkeys: string[]
}

const reactedAtByPubkey = new Map<string, number[]>()

export const allowCallReaction = (pubkey: string) => {
  const recent = (reactedAtByPubkey.get(pubkey) ?? []).filter(t => t > ago(10))

  if (recent.length < 5) {
    reactedAtByPubkey.set(pubkey, [...recent, now()])

    return true
  }

  return false
}

export const clearCallReactionLimits = () => reactedAtByPubkey.clear()

// Adds a reaction to the queue, or its senders to the one already there with the same emoji.
export const mergeCallReaction = (reactions: CallReaction[], reaction: CallReaction) => {
  const match = reactions.find(spec({emoji: reaction.emoji}))

  if (match) {
    return reactions.map(r =>
      r === match ? {...r, pubkeys: uniq([...r.pubkeys, ...reaction.pubkeys])} : r,
    )
  }

  return [...reactions, reaction]
}
