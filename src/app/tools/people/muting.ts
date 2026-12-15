import {derived} from "svelte/store"
import type {Maybe} from "@welshman/lib"
import {COMMENT, NOTE} from "@welshman/util"
import type {MuteReason} from "@welshman/domain"
import {withGetter} from "@welshman/store"
import {user, userMuteList} from "@app/core/user"
import {profiles} from "@app/core/plugins"
import {isNetworkEvent} from "@app/core/sources"
import type {Sourced} from "@app/core/sources"
import {getTargetKeys} from "@app/tools/targets"

export const getMuteReason = withGetter(
  derived([user, userMuteList], ([$user, $muteList]) => ({event, url}: Sourced) => {
    let reason: Maybe<MuteReason>

    if ($muteList && $user.pubkey !== event.pubkey) {
      // Muted words reach only what the network shows: notes and comments by their text, anything by its author's name.
      const isWordMatched = !url && isNetworkEvent(event)
      const isTextMatched = isWordMatched && [NOTE, COMMENT].includes(event.kind)

      reason = $muteList.match(event, {
        targets: getTargetKeys(event),
        text: isTextMatched ? event.content : undefined,
        profile: isWordMatched ? profiles.get().get(event.pubkey) : undefined,
      })
    }

    return reason
  }),
)

export const isEventMuted = withGetter(
  derived(getMuteReason, $getMuteReason => (sourced: Sourced) => Boolean($getMuteReason(sourced))),
)

export const derivePubkeyMuted = (pubkey: string) =>
  derived(userMuteList, $muteList => ($muteList?.pubkeys() ?? []).includes(pubkey))
