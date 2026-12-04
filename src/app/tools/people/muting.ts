import {derived} from "svelte/store"
import type {Maybe} from "@welshman/lib"
import {COMMENT, NOTE, getAddress, tagSpec, tagValue, tagValues, topicTags} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"
import {withGetter} from "@welshman/store"
import {user, userMuteList} from "@app/core/user"
import {profiles} from "@app/core/plugins"
import {getTargetKeys} from "@app/tools/targets"

export type MuteReason = "person" | "event" | "topic" | "word"

// Muted words reach only public notes and comments, never anything posted to a room in a space.
const isPublicPost = (e: TrustedEvent) =>
  [NOTE, COMMENT].includes(e.kind) && !tagValue(tagSpec("h"), e.tags)

export const getMuteReason = withGetter(
  derived([user, userMuteList], ([$user, $muteList]) => {
    const mutedEvents = new Set($muteList?.ids())
    const mutedPubkeys = new Set($muteList?.pubkeys())
    const mutedAddresses = new Set($muteList?.addresses())
    const mutedTopics = new Set($muteList?.topics())
    // Words come from any client, so a blank or a regex character must not mute everyone or throw.
    const mutedWords = ($muteList?.words() ?? [])
      .map(word => word.toLowerCase().trim())
      .filter(Boolean)
      .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    // \b only knows ASCII letters, and lookbehind needs iOS 16.4, so the boundaries are written out.
    const regex =
      mutedWords.length > 0
        ? new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${mutedWords.join("|")})(?![\\p{L}\\p{N}_])`, "u")
        : undefined

    return (e: TrustedEvent): Maybe<MuteReason> => {
      if (!$muteList || $user.pubkey === e.pubkey) {
        return undefined
      }
      if (mutedPubkeys.has(e.pubkey)) {
        return "person"
      }
      if (mutedEvents.has(e.id) || mutedAddresses.has(getAddress(e))) {
        return "event"
      }
      if (getTargetKeys(e).some(v => mutedEvents.has(v) || mutedAddresses.has(v))) {
        return "event"
      }
      if (tagValues(topicTags("t"), e.tags).some(t => mutedTopics.has(t))) {
        return "topic"
      }

      if (regex && isPublicPost(e)) {
        const profile = profiles.get().get(e.pubkey)

        if (e.content.toLowerCase().match(regex)) {
          return "word"
        }
        if (profile?.display().toLowerCase().match(regex)) {
          return "word"
        }
        if (profile?.nip05()?.toLowerCase().match(regex)) {
          return "word"
        }
      }

      return undefined
    }
  }),
)

export const isEventMuted = withGetter(
  derived(getMuteReason, $getMuteReason => (e: TrustedEvent) => Boolean($getMuteReason(e))),
)

export const derivePubkeyMuted = (pubkey: string) =>
  derived(userMuteList, $muteList => ($muteList?.pubkeys() ?? []).includes(pubkey))
