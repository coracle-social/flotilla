import {get} from "svelte/store"
import {uniq} from "@welshman/lib"
import {isCode, parse} from "@welshman/content"
import {insertEntities, type Draft, type Entity} from "@lib/editor"
import {profiles, relayLists} from "@app/core/plugins"

const getProfileNames = (pubkey: string) => {
  const profile = profiles.get().get(pubkey)

  if (profile) {
    const nip05 = profile.nip05() ?? ""

    return [profile.display(), nip05, nip05.split("@")[0]]
      .filter(name => name)
      .map(name => name.toLowerCase())
  }

  return []
}

// A name links only when it is the whole name or handle of exactly one person.
const findMentionedPubkey = (search: (term: string) => string[], term: string) => {
  const name = term.toLowerCase()
  const pubkeys = uniq(search(term).filter(pubkey => getProfileNames(pubkey).includes(name)))

  if (pubkeys.length === 1) {
    return pubkeys[0]
  }
}

// The parser reads the trimmed text, so its pieces start after the leading whitespace.
const getCodeRanges = (text: string) => {
  const ranges: {start: number; end: number}[] = []

  let start = text.length - text.trimStart().length

  for (const piece of text.trim() ? parse({content: text}) : []) {
    const end = start + piece.raw.length

    if (isCode(piece)) {
      ranges.push({start, end})
    }

    start = end
  }

  return ranges
}

// Dictation, pasting and phone keyboards never open the suggestion list, so link the names they leave.
export const resolveMentions = (draft: Draft): Draft => {
  const matches = [...draft.text.matchAll(/(?:^|\s)@([\p{L}\p{N}_.-]+)/gu)]
  const mentions: Entity[] = []

  if (matches.length > 0) {
    // Each build of the search indexes every profile, so the names share one.
    const {searchValues} = get(profiles.get().getSearch())
    const occupied = [...draft.entities, ...getCodeRanges(draft.text)]

    for (const match of matches) {
      const term = match[1]
      const end = match.index + match[0].length
      const start = end - term.length - 1
      const isOccupied = occupied.some(range => range.start < end && start < range.end)
      const pubkey = isOccupied ? undefined : findMentionedPubkey(searchValues, term)

      if (pubkey) {
        const relays = relayLists.get().writeUrls(pubkey).get()

        mentions.push({type: "profile", value: {pubkey, relays}, start, end})
      }
    }
  }

  return {...draft, entities: insertEntities(draft.entities, mentions)}
}
