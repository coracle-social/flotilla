import {derived, writable} from "svelte/store"
import {synced} from "@welshman/store"
import type {Room} from "@welshman/app"
import type {Room as LiveKitRoom} from "livekit-client"
import {kv} from "@app/core/storage"
import type {CallParticipant} from "@app/areas/spaces/calls/participants"

export type CallSession = {
  url: string
  h: string
  livekit: LiveKitRoom
  cameraOn: boolean
  screenShareOn: boolean
  // Going to the background turned the camera off, rather than the user, so coming back turns it on again.
  cameraOffInBackground: boolean
}

/** Mic mute state is separate so toggling it does not re-render video tiles. */
export const callMicMuted = writable(true)

export const callAudioBlocked = writable(false)

export type ParticipantMediaState = {
  muted: boolean
  cameraOn: boolean
}

// The mic and camera the join dialog last joined with on this device, which it starts from next time.
export const lastJoinMedia = synced<ParticipantMediaState>({
  key: "lastJoinMedia",
  storage: kv,
  defaultValue: {muted: true, cameraOn: false},
})

// The mic and camera to join a call with, on the default devices unless ids are given.
export type JoinMedia = ParticipantMediaState & {
  micDeviceId?: string
  cameraDeviceId?: string
  cameraOffInBackground?: boolean
}

export enum CallState {
  Joining = "joining",
  Connected = "connected",
  Disconnected = "disconnected",
}

export enum DeviceKind {
  AudioInput = "audioinput",
  AudioOutput = "audiooutput",
  VideoInput = "videoinput",
}

export const currentCallSession = writable<CallSession | undefined>(undefined)

export const callState = writable<CallState>(CallState.Disconnected)

export const callTargetRoom = writable<Room | undefined>(undefined)

export const isCallActive = derived(
  callState,
  $state => $state === CallState.Joining || $state === CallState.Connected,
)

export const deriveRoomCallState = (url: string, h?: string) =>
  derived([callState, callTargetRoom], ([$callState, $targetRoom]) =>
    $targetRoom?.url === url && $targetRoom.h === h ? $callState : CallState.Disconnected,
  )

export const deriveIsCallActiveElsewhere = (url: string | undefined, h: string | undefined) =>
  derived(
    [isCallActive, callTargetRoom],
    ([$isCallActive, $targetRoom]) =>
      $isCallActive &&
      $targetRoom !== undefined &&
      !($targetRoom.url === url && $targetRoom.h === h),
  )

export const speakingParticipants = writable<CallParticipant[]>([])

export const participantMediaState = writable(new Map<string, ParticipantMediaState>())

export const mediaStateByIdentity = derived(
  [participantMediaState, currentCallSession, callMicMuted],
  ([$media, $session, $micMuted]) =>
    (liveKitIdentity: string) => {
      if ($session?.livekit.localParticipant.identity === liveKitIdentity) {
        return {muted: $micMuted, cameraOn: $session.cameraOn}
      }
      return $media.get(liveKitIdentity) ?? {muted: true, cameraOn: false}
    },
)

export const videoTrackRevision = writable(0)

export const triggerVideoTrackRevision = () => {
  videoTrackRevision.update(n => n + 1)
}
