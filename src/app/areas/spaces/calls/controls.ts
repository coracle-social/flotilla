import {readable} from "svelte/store"
import {endCalls} from "@app/tools/calls"
import type {CallSource} from "@app/tools/calls"
import type {PickSource} from "@app/areas/spaces/calls/screenShare"
import {isCallActive} from "@app/areas/spaces/calls/state"
import type {DeviceKind, JoinMedia} from "@app/areas/spaces/calls/state"

// The engine holds livekit, so it loads with the first call operation rather than at startup.
const loadEngine = () => import("@app/areas/spaces/calls/engine")

export const leaveVoiceRoom = async () => {
  const engine = await loadEngine()

  return engine.leaveVoiceRoom()
}

export const voiceRoomCall: CallSource = {
  isActive: isCallActive,
  isIncoming: readable(false),
  end: leaveVoiceRoom,
}

// A room switch leaves the last room itself, so only the user's other calls end first.
export const joinVoiceRoom = async (url: string, h: string, media: JoinMedia) => {
  await endCalls(voiceRoomCall)

  const engine = await loadEngine()

  return engine.joinVoiceRoom(url, h, media)
}

export const cancelJoinVoiceRoom = async () => {
  const engine = await loadEngine()

  return engine.cancelJoinVoiceRoom()
}

export const toggleMute = async () => {
  const engine = await loadEngine()

  return engine.toggleMute()
}

export const toggleCamera = async () => {
  const engine = await loadEngine()

  return engine.toggleCamera()
}

export const toggleScreenShare = async (pickSource: PickSource) => {
  const engine = await loadEngine()

  return engine.toggleScreenShare(pickSource)
}

export const switchCallActiveDevice = async (kind: DeviceKind, targetDeviceId: string) => {
  const engine = await loadEngine()

  return engine.switchCallActiveDevice(kind, targetDeviceId)
}

export const startCallAudio = async () => {
  const engine = await loadEngine()

  return engine.startCallAudio()
}

export const sendCallReaction = async (emoji: string) => {
  const engine = await loadEngine()

  return engine.sendCallReaction(emoji)
}
