import {uniq} from "@welshman/lib"
import {CALL_OFFER, getCallId} from "@welshman/util"
import type {CallType, SignedEvent, StampedEvent} from "@welshman/util"
import {makeCallEngine} from "@lib/calls/engine"
import type {CallEngine, CallEngineOptions} from "@lib/calls/engine"

export const ALICE = "a".repeat(64)
export const BOB = "b".repeat(64)
export const CAROL = "c".repeat(64)

let trackCount = 0

export class FakeTrack extends EventTarget {
  id = `track-${++trackCount}`
  kind: string
  enabled = true
  muted = false
  readyState: MediaStreamTrackState = "live"

  constructor(kind: string) {
    super()
    this.kind = kind
  }

  stop() {
    this.readyState = "ended"
  }

  setMuted(muted: boolean) {
    this.muted = muted
    this.dispatchEvent(new Event(muted ? "mute" : "unmute"))
  }
}

export class FakeStream {
  tracks: FakeTrack[]

  constructor(tracks: FakeTrack[] = []) {
    this.tracks = tracks
  }

  getTracks() {
    return [...this.tracks]
  }

  getAudioTracks() {
    return this.tracks.filter(track => track.kind === "audio")
  }

  getVideoTracks() {
    return this.tracks.filter(track => track.kind === "video")
  }

  getTrackById(id: string) {
    return this.tracks.find(track => track.id === id)
  }

  addTrack(track: FakeTrack) {
    if (!this.tracks.includes(track)) {
      this.tracks.push(track)
    }
  }

  removeTrack(track: FakeTrack) {
    this.tracks = this.tracks.filter(t => t !== track)
  }
}

class FakeSender {
  track?: FakeTrack

  constructor(track?: FakeTrack) {
    this.track = track
  }

  async replaceTrack(track: FakeTrack) {
    this.track = track
  }
}

class FakeTransceiver {
  direction: RTCRtpTransceiverDirection
  sender: FakeSender
  receiver: {track: FakeTrack}

  constructor(kind: string, track?: FakeTrack) {
    this.direction = track ? "sendrecv" : "recvonly"
    this.sender = new FakeSender(track)
    this.receiver = {track: new FakeTrack(kind)}
  }
}

// Just enough of RTCPeerConnection for the engine: descriptions are labels, and ICE happens when a test says so.
export class FakePeerConnection extends EventTarget {
  static instances: FakePeerConnection[] = []

  config: RTCConfiguration
  index: number
  signalingState: RTCSignalingState = "stable"
  connectionState: RTCPeerConnectionState = "new"
  iceGatheringState: RTCIceGatheringState = "new"
  localDescription?: RTCSessionDescriptionInit
  remoteDescription?: RTCSessionDescriptionInit
  transceivers: FakeTransceiver[] = []
  addedCandidates: RTCIceCandidateInit[] = []
  rollbacks = 0
  iceRestarts = 0
  stableLocalDescription?: RTCSessionDescriptionInit
  descriptionCount = 0

  constructor(config: RTCConfiguration) {
    super()
    this.config = config
    this.index = FakePeerConnection.instances.push(this)
  }

  addTrack(track: FakeTrack) {
    const transceiver = new FakeTransceiver(track.kind, track)

    this.transceivers.push(transceiver)

    return transceiver.sender
  }

  removeTrack(sender: FakeSender) {
    const transceiver = this.transceivers.find(t => t.sender === sender)

    sender.track = undefined

    if (transceiver) {
      transceiver.direction = "recvonly"
    }
  }

  getSenders() {
    return this.transceivers.map(t => t.sender)
  }

  getTransceivers() {
    return [...this.transceivers]
  }

  // A description carries a host candidate, so the other side starts ICE without waiting for a trickled one.
  describe(type: string) {
    const media = this.transceivers.map(t => `${t.receiver.track.kind}:${t.direction}`)

    return `${type} ${this.index}.${++this.descriptionCount} ${media.join(" ")}\na=candidate:host`
  }

  async setLocalDescription(description?: RTCSessionDescriptionInit) {
    if (description?.type === "rollback") {
      this.rollbacks++
      this.signalingState = "stable"
      this.localDescription = this.stableLocalDescription
    } else if (this.signalingState === "have-remote-offer") {
      this.localDescription = {type: "answer", sdp: this.describe("answer")}
      this.stableLocalDescription = this.localDescription
      this.signalingState = "stable"
    } else {
      this.localDescription = {type: "offer", sdp: this.describe("offer")}
      this.signalingState = "have-local-offer"
    }

    this.iceGatheringState = "gathering"
  }

  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    if (description.type === "offer") {
      if (this.signalingState !== "stable") {
        throw new Error(`An offer can't be applied in ${this.signalingState}`)
      }

      this.signalingState = "have-remote-offer"

      const hasVideo = this.transceivers.some(t => t.receiver.track.kind === "video")

      if (description.sdp?.includes("video") && !hasVideo) {
        this.transceivers.push(new FakeTransceiver("video"))
      }
    } else {
      if (this.signalingState !== "have-local-offer") {
        throw new Error(`An answer can't be applied in ${this.signalingState}`)
      }

      this.signalingState = "stable"
      this.stableLocalDescription = this.localDescription
    }

    this.remoteDescription = description
  }

  async addIceCandidate(candidate: RTCIceCandidateInit) {
    if (!this.remoteDescription) {
      throw new Error("A candidate can't be added before the remote description")
    }

    this.addedCandidates.push(candidate)
  }

  restartIce() {
    this.iceRestarts++
  }

  close() {
    this.signalingState = "closed"
    this.connectionState = "closed"
  }

  emitCandidate(candidate: string) {
    if (this.localDescription) {
      this.localDescription = {
        ...this.localDescription,
        sdp: `${this.localDescription.sdp} ${candidate}`,
      }
    }

    const event = Object.assign(new Event("icecandidate"), {
      candidate: {candidate, sdpMid: "0", sdpMLineIndex: 0},
    })

    this.dispatchEvent(event)
  }

  completeGathering() {
    this.iceGatheringState = "complete"
    this.dispatchEvent(new Event("icegatheringstatechange"))
  }

  setConnectionState(state: RTCPeerConnectionState) {
    this.connectionState = state
    this.dispatchEvent(new Event("connectionstatechange"))
  }

  emitTrack(track: FakeTrack) {
    this.dispatchEvent(Object.assign(new Event("track"), {track}))
  }
}

export const makeStream = ({audio, video}: MediaStreamConstraints) => {
  const tracks: FakeTrack[] = []

  if (audio) {
    tracks.push(new FakeTrack("audio"))
  }

  if (video) {
    tracks.push(new FakeTrack("video"))
  }

  return new FakeStream(tracks) as unknown as MediaStream
}

export const stamp = (template: StampedEvent, pubkey: string): SignedEvent => ({
  ...template,
  pubkey,
  id: crypto.randomUUID(),
  sig: "",
})

// The connections an action opens, in the order it opens them.
export const opened = async (action: () => Promise<unknown>) => {
  const count = FakePeerConnection.instances.length

  await action()

  return FakePeerConnection.instances.slice(count)
}

export const settle = () => new Promise(resolve => setImmediate(resolve))

export type Signal = {
  event: SignedEvent
  recipients: string[]
}

// Engines that deliver each other's signals, every device of a recipient's pubkey getting a copy.
export const makeNetwork = () => {
  const devices: {pubkey: string; engine: CallEngine}[] = []
  const pending: Signal[] = []
  const sent: Signal[] = []

  const add = (pubkey: string, options: Partial<CallEngineOptions> = {}) => {
    const engine = makeCallEngine({
      pubkey,
      sign: async template => stamp(template, pubkey),
      send: (event, recipients) => {
        pending.push({event, recipients})
        sent.push({event, recipients})
      },
      shouldRing: () => true,
      rtcConfig: {iceServers: []},
      capture: async constraints => makeStream(constraints),
      ...options,
    })

    devices.push({pubkey, engine})

    return engine
  }

  const flush = async () => {
    await settle()

    while (pending.length > 0) {
      const {event, recipients} = pending.shift()!

      for (const recipient of uniq(recipients)) {
        for (const device of devices.filter(d => d.pubkey === recipient)) {
          await device.engine.receive(event)
        }
      }

      await settle()
    }
  }

  // Signals sent so far, optionally only those of a kind or from an author.
  const find = (kind: number, author?: string) =>
    sent.filter(({event}) => event.kind === kind && (!author || event.pubkey === author))

  return {add, flush, find, sent}
}

// Alice calls Bob and Bob answers, leaving both connecting.
export const answeredCall = async (
  net: ReturnType<typeof makeNetwork>,
  alice: CallEngine,
  bob: CallEngine,
  type: CallType,
) => {
  const [alicePc] = await opened(() => alice.start([BOB], type))
  const callId = getCallId(net.find(CALL_OFFER, ALICE)[0].event)!

  await net.flush()

  const [bobPc] = await opened(() => bob.accept())

  await net.flush()

  return {alicePc, bobPc, callId}
}
