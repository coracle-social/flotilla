import {derived} from "svelte/store"
import {first, groupBy, uniqBy} from "@welshman/lib"
import {getIdentifier, sortEventsDesc, tagSpec, tagValues} from "@welshman/util"
import {deriveDeduplicated} from "@welshman/store"
import {Events, Rooms, makeRoomKey} from "@welshman/app"
import {fromApp} from "@app/core/app"
import {network} from "@app/core/plugins"
import {activeSpaceUrls} from "@app/core/user"
import {RoomType, getRoomType} from "@app/areas/spaces/rooms/room"
import {
  callTargetRoom,
  participantMediaState,
  speakingParticipants,
} from "@app/areas/spaces/calls/state"

export const LIVEKIT_PARTICIPANTS = 39004

export type CallParticipant = {pubkey?: string; liveKitIdentity: string}

export const isParticipantSpeaking = derived(
  speakingParticipants,
  $participants => (p: CallParticipant) =>
    $participants.some(sp => participantKey(sp) === participantKey(p)),
)

export const loadCallParticipants = (url: string, h: string) =>
  network.get().load({
    relays: [url],
    filters: [{kinds: [LIVEKIT_PARTICIPANTS], "#d": [h]}],
  })

export const deriveCallParticipants = (url: string, h: string) =>
  // We use the livekit identity list while in a call, and fall back to the list in kind 39004.
  derived(
    [
      participantMediaState,
      callTargetRoom,
      deriveDeduplicated(
        fromApp(
          $app => $app.use(Events).forUrl(url, [{kinds: [LIVEKIT_PARTICIPANTS], "#d": [h]}]).$,
        ),
        events => first(sortEventsDesc(events)),
      ),
    ],
    ([$participantMediaState, $callTargetRoom, $publishedParticipantList]) => {
      const inCall = $participantMediaState.size > 0 && $callTargetRoom?.id === makeRoomKey(url, h)

      const identities = inCall
        ? [...$participantMediaState.keys()]
        : tagValues(tagSpec("participant"), $publishedParticipantList?.tags ?? [])

      return uniqBy(
        (p: CallParticipant) => participantKey(p),
        identities.map(participantFromLiveKitIdentity),
      )
    },
  )

// Voice rooms in the user's spaces whose latest participant list names someone.
export const ongoingCallRooms = derived(
  [
    activeSpaceUrls,
    fromApp($app => $app.use(Rooms).byUrl.$),
    fromApp($app => $app.use(Events).byIdByUrl([{kinds: [LIVEKIT_PARTICIPANTS]}]).$),
  ],
  ([$activeSpaceUrls, $roomsByUrl, $eventsByIdByUrl]) =>
    $activeSpaceUrls.flatMap(url => {
      const events = sortEventsDesc($eventsByIdByUrl.get(url)?.values() ?? [])
      const participantListsByH = groupBy(getIdentifier, events)

      return ($roomsByUrl.get(url) ?? []).filter(room => {
        const participantList = first(participantListsByH.get(room.h) ?? [])
        const participants = tagValues(tagSpec("participant"), participantList?.tags ?? [])

        return getRoomType(room) === RoomType.Voice && participants.length > 0
      })
    }),
)

export const pubkeyFromLiveKitIdentity = (liveKitIdentity: string): string | undefined =>
  /^[a-f0-9]{64}$/.test(liveKitIdentity.slice(0, 64)) ? liveKitIdentity.slice(0, 64) : undefined

export const participantFromLiveKitIdentity = (liveKitIdentity: string): CallParticipant => {
  const pk = pubkeyFromLiveKitIdentity(liveKitIdentity)
  return pk ? {pubkey: pk, liveKitIdentity} : {liveKitIdentity}
}

export const participantKey = (p: CallParticipant) => p.pubkey ?? p.liveKitIdentity
