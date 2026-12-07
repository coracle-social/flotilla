import {derived} from "svelte/store"
import type {Maybe} from "@welshman/lib"
import {COMMENT, NOTE, getAddress, tagValues, topicTags} from "@welshman/util"
import {withGetter} from "@welshman/store"
import {user, userMuteList} from "@app/core/user"
import {profiles} from "@app/core/plugins"
import {isNetworkEvent} from "@app/core/sources"
import type {Sourced} from "@app/core/sources"
import {getTargetKeys} from "@app/tools/targets"

export type MuteReason = "person" | "event" | "topic" | "word" | "name"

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

    return ({event, url}: Sourced): Maybe<MuteReason> => {
      if (!$muteList || $user.pubkey === event.pubkey) {
        return undefined
      }
      if (mutedPubkeys.has(event.pubkey)) {
        return "person"
      }
      if (mutedEvents.has(event.id) || mutedAddresses.has(getAddress(event))) {
        return "event"
      }
      if (getTargetKeys(event).some(v => mutedEvents.has(v) || mutedAddresses.has(v))) {
        return "event"
      }
      if (tagValues(topicTags("t"), event.tags).some(t => mutedTopics.has(t))) {
        return "topic"
      }

      // Muted words reach only what the network shows: notes and comments by their text, anything by its author's name.
      if (regex && !url && isNetworkEvent(event)) {
        const profile = profiles.get().get(event.pubkey)

        if ([NOTE, COMMENT].includes(event.kind) && event.content.toLowerCase().match(regex)) {
          return "word"
        }
        if (profile?.display().toLowerCase().match(regex)) {
          return "name"
        }
        if (profile?.nip05()?.toLowerCase().match(regex)) {
          return "name"
        }
      }

      return undefined
    }
  }),
)

export const isEventMuted = withGetter(
  derived(getMuteReason, $getMuteReason => (sourced: Sourced) => Boolean($getMuteReason(sourced))),
)

export const derivePubkeyMuted = (pubkey: string) =>
  derived(userMuteList, $muteList => ($muteList?.pubkeys() ?? []).includes(pubkey))
