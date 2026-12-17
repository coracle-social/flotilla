import {defer, ms, noop} from "@welshman/lib"
import type {Deferred} from "@welshman/lib"

// One member's connection, with the negotiation state the signaling around it needs.
export type Link = {
  pubkey: string
  connection: RTCPeerConnection
  stream: MediaStream
  inbox: RTCIceCandidateInit[]
  outbox?: RTCIceCandidateInit[]
  firstRemoteCandidate: Deferred<void>
  needsNegotiation: boolean
  queue: Promise<void>
}

export type LinkOptions = {
  pubkey: string
  config: RTCConfiguration
  localStream: MediaStream
  inbox: RTCIceCandidateInit[]
  onCandidate: (candidate: RTCIceCandidateInit) => void
  onConnectionChange: () => void
  onMediaChange: () => void
}

export const openLink = ({
  pubkey,
  config,
  localStream,
  inbox,
  onCandidate,
  onConnectionChange,
  onMediaChange,
}: LinkOptions): Link => {
  const connection = new RTCPeerConnection(config)
  const stream = new MediaStream()
  const firstRemoteCandidate = defer<void>()

  const onTrack = ({track}: RTCTrackEvent) => {
    if (!stream.getTrackById(track.id)) {
      stream.addTrack(track)
      track.addEventListener("mute", onMediaChange)
      track.addEventListener("unmute", onMediaChange)
      track.addEventListener("ended", () => {
        stream.removeTrack(track)
        onMediaChange()
      })
      onMediaChange()
    }
  }

  const onIceCandidate = ({candidate}: RTCPeerConnectionIceEvent) => {
    // Gathering ends with a null or empty candidate, which Amethyst neither sends nor expects
    if (candidate?.candidate) {
      onCandidate({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
      })
    }
  }

  for (const track of localStream.getTracks()) {
    connection.addTrack(track, localStream)
  }

  connection.addEventListener("track", onTrack)
  connection.addEventListener("icecandidate", onIceCandidate)
  connection.addEventListener("connectionstatechange", onConnectionChange)

  if (inbox.length > 0) {
    firstRemoteCandidate.resolve()
  }

  return {
    pubkey,
    connection,
    stream,
    inbox,
    outbox: [],
    firstRemoteCandidate,
    needsNegotiation: false,
    queue: Promise.resolve(),
  }
}

// Runs a link's negotiation steps one at a time, so an offer that arrives mid-step sees the signaling state the step leaves.
export const enqueue = (link: Link, step: () => Promise<void>) => {
  const result = link.queue.then(async () => {
    if (link.connection.signalingState !== "closed") {
      await step()
    }
  })

  link.queue = result.catch(noop)

  return result
}

export const hasRemoteDescription = (link: Link) => Boolean(link.connection.remoteDescription)

// Firefox adds a candidate from an ICE restart it hasn't applied to the current session, where the candidate fails, so it waits for the restart's description.
const isApplicable = (link: Link, candidate: RTCIceCandidateInit) => {
  const ufrag = candidate.candidate?.match(/ ufrag (\S+)/)?.[1]
  const remoteUfrag = link.connection.remoteDescription?.sdp.match(/^a=ice-ufrag:(\S+)/m)?.[1]

  return hasRemoteDescription(link) && (!ufrag || ufrag === remoteUfrag)
}

const getOrigin = (sdp = "") => sdp.match(/^o=\S+ (\d+) (\d+)/m)?.slice(1) ?? []

// Renegotiations can arrive out of order, and applying an older one would undo a newer ICE restart.
export const isStaleOffer = (link: Link, sdp: string) => {
  const [id, version] = getOrigin(sdp)
  const [currentId, currentVersion] = getOrigin(link.connection.remoteDescription?.sdp)

  return Boolean(id) && id === currentId && Number(version) <= Number(currentVersion)
}

export const addRemoteCandidate = async (link: Link, candidate: RTCIceCandidateInit) => {
  link.firstRemoteCandidate.resolve()

  if (isApplicable(link, candidate)) {
    await link.connection
      .addIceCandidate(candidate)
      .catch(error => console.warn("Ignoring an ICE candidate the connection refused", error))
  } else {
    link.inbox.push(candidate)
  }
}

const setRemoteDescription = async (link: Link, description: RTCSessionDescriptionInit) => {
  await link.connection.setRemoteDescription(description)

  for (const candidate of link.inbox.splice(0)) {
    await addRemoteCandidate(link, candidate)
  }
}

// Firefox fails ICE that runs five seconds without a candidate from the other side, and a signer that asks before each one is slower.
const awaitRemoteCandidate = async (link: Link, sdp: string) => {
  if (!hasRemoteDescription(link) && !/^a=candidate:/m.test(sdp)) {
    await link.firstRemoteCandidate
  }
}

const waitForGathering = (connection: RTCPeerConnection) =>
  new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(timeout)
      connection.removeEventListener("icegatheringstatechange", onChange)
      resolve()
    }

    const onChange = () => {
      if (connection.iceGatheringState === "complete") {
        done()
      }
    }

    const timeout = setTimeout(done, ms(5))

    connection.addEventListener("icegatheringstatechange", onChange)
    onChange()
  })

// Without trickle the description carries every candidate gathered within the timeout.
const getLocalSdp = async (link: Link, shouldTrickle: boolean) => {
  if (!shouldTrickle) {
    await waitForGathering(link.connection)
  }

  return link.connection.localDescription?.sdp ?? ""
}

export const createOffer = async (link: Link, shouldTrickle: boolean) => {
  await link.connection.setLocalDescription()

  return getLocalSdp(link, shouldTrickle)
}

export const answerOffer = async (link: Link, sdp: string, shouldTrickle: boolean) => {
  await awaitRemoteCandidate(link, sdp)
  await setRemoteDescription(link, {type: "offer", sdp})
  await link.connection.setLocalDescription()

  return getLocalSdp(link, shouldTrickle)
}

export const applyAnswer = async (link: Link, sdp: string) => {
  await awaitRemoteCandidate(link, sdp)
  await setRemoteDescription(link, {type: "answer", sdp})
}

export const rollback = (link: Link) => link.connection.setLocalDescription({type: "rollback"})

// Sends a track on the idle transceiver of its kind that a removed track or the other side's offer left, or on a new one.
export const attachTrack = async (link: Link, track: MediaStreamTrack, stream: MediaStream) => {
  const transceiver = link.connection
    .getTransceivers()
    .find(t => t.receiver.track.kind === track.kind && !t.sender.track && t.direction !== "stopped")

  if (transceiver) {
    await transceiver.sender.replaceTrack(track)
    transceiver.direction = "sendrecv"
  } else {
    link.connection.addTrack(track, stream)
  }
}

export const detachTrack = (link: Link, track: MediaStreamTrack) => {
  for (const sender of link.connection.getSenders()) {
    if (sender.track === track) {
      link.connection.removeTrack(sender)
    }
  }
}

export const hasVideo = (link: Link) => link.stream.getVideoTracks().some(track => !track.muted)

export const closeLink = (link: Link) => {
  link.connection.close()
  // A step waiting for a candidate goes on to fail against the closed connection
  link.firstRemoteCandidate.resolve()
}
