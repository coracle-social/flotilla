import type {CallType} from "@welshman/util"

export type EndReason =
  | "hangup"
  | "rejected"
  | "peer-hangup"
  | "peer-rejected"
  | "busy"
  | "timeout"
  | "failed"
  | "answered-elsewhere"

export type CallPeer = {
  pubkey: string
  isJoined: boolean
  connectionState?: RTCPeerConnectionState
  hasVideo: boolean
}

// A call as the user sees it, whose peers are everyone in it but the user.
export type Call = {
  id: string
  type: CallType
  caller: string
  // Everyone but the user that the call began with, which stays the same as people join and leave
  members: string[]
  peers: CallPeer[]
  startedAt?: number
} & (
  | {status: "offering"}
  | {status: "incoming"}
  | {status: "connecting"}
  | {status: "connected"}
  | {status: "ended"; reason: EndReason}
)

export type CallState = Call | {status: "idle"}

export const isLiveCall = (state: CallState): state is Call =>
  state.status !== "idle" && state.status !== "ended"

export const isJoinable = (state: CallState) =>
  state.status === "connecting" || state.status === "connected"
