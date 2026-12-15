import {derived, writable} from "svelte/store"
import {synced} from "@welshman/store"
import type {Room as LiveKitRoom} from "livekit-client"
import {kv} from "@app/core/storage"
import type {CallParticipant} from "@app/areas/spaces/calls/participants"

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
}

export enum CallStatus {
  Idle = "idle",
  Joining = "joining",
  Connected = "connected",
  Reconnecting = "reconnecting",
}

// The user's call. A native screen share publishes from a second connection, so whether one is on is kept here rather than read from LiveKit.
export type CallState =
  | {status: CallStatus.Idle}
  | {status: CallStatus.Joining; url: string; h: string}
  | {
      status: CallStatus.Connected
      url: string
      h: string
      livekit: LiveKitRoom
      screenShareOn: boolean
      canPublishData: boolean
    }
  | {status: CallStatus.Reconnecting; url: string; h: string; attempt: number; media: JoinMedia}

export type ConnectedCall = Extract<CallState, {status: CallStatus.Connected}>

export enum DeviceKind {
  AudioInput = "audioinput",
  AudioOutput = "audiooutput",
  VideoInput = "videoinput",
}

const idleCall: CallState = {status: CallStatus.Idle}

export const callState = writable<CallState>(idleCall)

export const isCallActive = derived(callState, $state => $state.status !== CallStatus.Idle)

export const isCallConnecting = (state: CallState) =>
  state.status === CallStatus.Joining || state.status === CallStatus.Reconnecting

const isCallIn = (state: CallState, url: string | undefined, h: string | undefined) =>
  state.status !== CallStatus.Idle && state.url === url && state.h === h

// The user's call as one room sees it, which is idle unless the call is in that room.
export const deriveRoomCallState = (url: string, h?: string) =>
  derived(callState, $state => (isCallIn($state, url, h) ? $state : idleCall))

export const deriveIsCallActiveElsewhere = (url: string | undefined, h: string | undefined) =>
  derived(callState, $state => $state.status !== CallStatus.Idle && !isCallIn($state, url, h))

export const speakingParticipants = writable<CallParticipant[]>([])

// Everyone's mic and camera in the call, the user's own included, as LiveKit reports them.
export const participantMediaState = writable(new Map<string, ParticipantMediaState>())

const mediaOff: ParticipantMediaState = {muted: true, cameraOn: false}

export const mediaStateByIdentity = derived(
  participantMediaState,
  $media => (liveKitIdentity: string) => $media.get(liveKitIdentity) ?? mediaOff,
)

export const localCallMedia = derived([callState, participantMediaState], ([$state, $media]) => {
  if ($state.status === CallStatus.Connected) {
    return $media.get($state.livekit.localParticipant.identity) ?? mediaOff
  }

  return mediaOff
})

export const videoTrackRevision = writable(0)

export const triggerVideoTrackRevision = () => {
  videoTrackRevision.update(n => n + 1)
}
