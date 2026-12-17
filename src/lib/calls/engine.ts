import {
  LRUCache,
  ago,
  equals,
  ms,
  now,
  partition,
  pluck,
  sort,
  spec,
  uniq,
  without,
} from "@welshman/lib"
import {derived, get, readonly, writable} from "@welshman/store"
import {
  CALL_ANSWER,
  CALL_HANGUP,
  CALL_ICE_CANDIDATE,
  CALL_OFFER,
  CALL_REJECT,
  CALL_RENEGOTIATE,
  CALL_SIGNAL_MAX_AGE,
  getCallId,
  getCallMembers,
  getCallType,
  makeCallAnswer,
  makeCallCandidate,
  makeCallHangup,
  makeCallOffer,
  makeCallReject,
  makeCallRenegotiate,
  parseCandidate,
} from "@welshman/util"
import type {CallType, SignedEvent, StampedEvent, TrustedEvent} from "@welshman/util"
import {UserError} from "@lib/util"
import {
  addRemoteCandidate,
  answerOffer,
  applyAnswer,
  attachTrack,
  closeLink,
  createOffer,
  detachTrack,
  enqueue,
  hasRemoteDescription,
  hasVideo,
  isStaleOffer,
  openLink,
  rollback,
} from "@lib/calls/link"
import type {Link} from "@lib/calls/link"
import {CONNECTION_FAILED} from "@lib/calls/history"
import {isJoinable, isLiveCall} from "@lib/calls/state"
import type {Call, CallPeer, CallState, EndReason} from "@lib/calls/state"

// Each person connects to every other one, so a call stops at six people.
export const MAX_CALL_PEERS = 5

export class CallError extends UserError {}

export type CallEngineOptions = {
  pubkey: string
  sign: (template: StampedEvent) => Promise<SignedEvent>
  send: (event: SignedEvent, recipients: string[]) => Promise<unknown> | void
  shouldRing: (offer: TrustedEvent) => boolean
  isBusy?: () => boolean
  rtcConfig: RTCConfiguration
  // Read as each description or candidate goes out, since the app can learn how the user signs after making the engine
  shouldTrickle?: () => boolean
  maxPeers?: number
  capture?: (constraints: MediaStreamConstraints) => Promise<MediaStream>
}

type EarlyCandidate = {
  callId: string
  pubkey: string
  candidate: RTCIceCandidateInit
}

const idle: CallState = {status: "idle"}

const stopTracks = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop())

// Runs NIP-AC calls: one call at a time, with a connection to each other member of the call.
export const makeCallEngine = ({
  pubkey,
  sign,
  send,
  shouldRing,
  isBusy = () => false,
  rtcConfig,
  shouldTrickle = () => true,
  maxPeers = MAX_CALL_PEERS,
  capture = constraints => navigator.mediaDevices.getUserMedia(constraints),
}: CallEngineOptions) => {
  const state = writable<CallState>(idle)
  const localStream = writable<MediaStream | undefined>(undefined)
  const remoteStreams = writable(new Map<string, MediaStream>())
  const isMuted = writable(false)
  const isCameraOn = derived(localStream, $localStream =>
    Boolean($localStream?.getVideoTracks().length),
  )
  const links = new Map<string, Link>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  // Members whose answers arrived while the user's device rang, to connect to once the user answers
  const discovered = new Set<string>()
  // Members the user's own offer rings, who get a hangup when they don't answer in time
  const invited = new Set<string>()
  const seenIds = new LRUCache<string, boolean>(1000)
  const endedCallIds = new LRUCache<string, boolean>(1000)

  let current: CallState = idle
  let local: MediaStream | undefined
  let offer: TrustedEvent | undefined
  // Candidates from members the user has no connection to yet, such as a caller while the call rings
  let earlyCandidates: EarlyCandidate[] = []

  const update = (next: CallState) => {
    current = next
    state.set(next)
  }

  const getLiveCall = () => (isLiveCall(current) ? current : undefined)

  const isLive = (callId: string) => getLiveCall()?.id === callId

  const getPeerPubkeys = () => (current.status === "idle" ? [] : pluck("pubkey", current.peers))

  const hasPeer = (member: string) => getPeerPubkeys().includes(member)

  const setPeer = (member: string, values: Partial<CallPeer>) => {
    if (current.status !== "idle") {
      const next = current.peers.map(peer => (peer.pubkey === member ? {...peer, ...values} : peer))

      update({...current, peers: next})
    }
  }

  const schedule = (key: string, delay: number, f: () => void) => {
    clearTimeout(timers.get(key))
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key)
        f()
      }, delay),
    )
  }

  const cancel = (key: string) => {
    clearTimeout(timers.get(key))
    timers.delete(key)
  }

  const publish = async (template: StampedEvent, recipients: string[]) => {
    const event = await sign(template)

    await send(event, recipients)
  }

  const captureMedia = (type: CallType) => capture({audio: true, video: type === "video"})

  const openMedia = (stream: MediaStream) => {
    for (const track of stream.getAudioTracks()) {
      track.enabled = !get(isMuted)
    }

    local = stream
    localStream.set(stream)
  }

  const closeMedia = () => {
    if (local) {
      stopTracks(local)
    }

    local = undefined
    localStream.set(undefined)
    isMuted.set(false)
  }

  // Signals aren't stored, so a lost one can leave a member who joined with no connection to the user.
  const awaitLink = (member: string) => {
    if (links.get(member)?.connection.connectionState === "connected") {
      cancel(`link:${member}`)
    } else {
      schedule(`link:${member}`, ms(30), () => abandon(member))
    }
  }

  // Marks a member as in the call, adding one the user hadn't heard of.
  const join = (member: string) => {
    cancel(`peer:${member}`)
    invited.delete(member)

    if (hasPeer(member)) {
      setPeer(member, {isJoined: true})
    } else if (current.status !== "idle") {
      const peer = {pubkey: member, isJoined: true, hasVideo: false}

      update({...current, peers: [...current.peers, peer]})
    }

    if (local) {
      awaitLink(member)
    }
  }

  const drop = (member: string) => {
    const link = links.get(member)

    if (link) {
      closeLink(link)
      links.delete(member)
    }

    cancel(`peer:${member}`)
    cancel(`link:${member}`)
    invited.delete(member)
    discovered.delete(member)
    earlyCandidates = earlyCandidates.filter(early => early.pubkey !== member)
    remoteStreams.update(streams => new Map([...streams].filter(([key]) => key !== member)))

    if (current.status !== "idle") {
      update({...current, peers: current.peers.filter(peer => peer.pubkey !== member)})
    }
  }

  const teardown = () => {
    for (const link of links.values()) {
      closeLink(link)
    }

    for (const timer of timers.values()) {
      clearTimeout(timer)
    }

    links.clear()
    timers.clear()
    discovered.clear()
    invited.clear()
    earlyCandidates = []
    offer = undefined
    remoteStreams.set(new Map())
    closeMedia()
  }

  const end = (reason: EndReason) => {
    const call = getLiveCall()

    if (call) {
      endedCallIds.set(call.id, true)
      teardown()
      update({...call, status: "ended", reason})
      schedule("reset", ms(2), () => update(idle))
    }
  }

  // Drops a member, and ends the call when nobody is left in it or ringing for the user's offer.
  const leave = (member: string, reason: EndReason) => {
    const call = getLiveCall()

    if (call?.peers.some(spec({pubkey: member}))) {
      const isAnyoneLeft = call.peers.some(
        peer => peer.pubkey !== member && (peer.isJoined || invited.has(peer.pubkey)),
      )

      if (isAnyoneLeft) {
        drop(member)
      } else {
        end(reason)
      }
    }
  }

  const sendHangup = (callId: string, members: string[], reason?: string) =>
    publish(makeCallHangup(members, callId, reason), members).catch(error =>
      console.warn("Failed to send a hangup", error),
    )

  // Drops a member who didn't join in time, and stops the ringing when the user's offer is what rings.
  const expire = (member: string) => {
    const call = getLiveCall()

    if (call && invited.has(member)) {
      sendHangup(call.id, [member])
    }

    leave(member, "timeout")
  }

  // Drops a member the user couldn't connect to, and tells them so they stop waiting for the user.
  const abandon = (member: string) => {
    const call = getLiveCall()

    if (call && hasPeer(member)) {
      sendHangup(call.id, [member], call.startedAt ? undefined : CONNECTION_FAILED)
    }

    leave(member, "failed")
  }

  // Ends a call that never connected, and tells the others so they stop waiting for the user.
  const fail = () => {
    const call = getLiveCall()
    const peerPubkeys = getPeerPubkeys()

    if (call) {
      end("failed")
      sendHangup(call.id, peerPubkeys, CONNECTION_FAILED)
    }
  }

  const takeEarlyCandidates = (callId: string, member: string) => {
    const [taken, rest] = partition(spec({callId, pubkey: member}), earlyCandidates)

    earlyCandidates = rest

    return taken.map(early => early.candidate)
  }

  const sendCandidate = (callId: string, link: Link, candidate: RTCIceCandidateInit) => {
    if (shouldTrickle() && links.get(link.pubkey) === link) {
      if (link.outbox) {
        link.outbox.push(candidate)
      } else {
        publish(makeCallCandidate(candidate, link.pubkey, callId), [link.pubkey]).catch(error =>
          console.warn("Failed to send an ICE candidate", error),
        )
      }
    }
  }

  // Sends the candidates gathered while the offer or answer they belong to was on its way.
  const flushOutbox = (callId: string, link: Link) => {
    const outbox = link.outbox ?? []

    link.outbox = undefined

    for (const candidate of outbox) {
      sendCandidate(callId, link, candidate)
    }
  }

  const onConnectionChange = (link: Link) => {
    const connectionState = link.connection.connectionState

    if (links.get(link.pubkey) === link) {
      setPeer(link.pubkey, {connectionState})

      if (connectionState === "connected") {
        join(link.pubkey)

        if (current.status === "connecting") {
          cancel("connect")
          update({...current, status: "connected", startedAt: now()})
        }
      } else if (connectionState === "failed") {
        abandon(link.pubkey)
      }
    }
  }

  const connect = (callId: string, member: string, stream: MediaStream) => {
    const link: Link = openLink({
      pubkey: member,
      config: rtcConfig,
      localStream: stream,
      inbox: takeEarlyCandidates(callId, member),
      onCandidate: candidate => sendCandidate(callId, link, candidate),
      onConnectionChange: () => onConnectionChange(link),
      onMediaChange: () => setPeer(member, {hasVideo: hasVideo(link)}),
    })

    links.set(member, link)
    remoteStreams.update(streams => new Map(streams).set(member, link.stream))
    setPeer(member, {connectionState: link.connection.connectionState})

    return link
  }

  // Runs a step of a link's negotiation, and drops its member when the step fails.
  const negotiate = (link: Link, step: () => Promise<void>) =>
    enqueue(link, step).catch(error => {
      if (links.get(link.pubkey) === link) {
        console.error(error)
        abandon(link.pubkey)
      }
    })

  const offerTo = (callId: string, type: CallType, member: string, stream: MediaStream) => {
    const link = connect(callId, member, stream)

    return negotiate(link, async () => {
      const sdp = await createOffer(link, shouldTrickle())

      await publish(makeCallOffer(sdp, getPeerPubkeys(), callId, type), [member])
      flushOutbox(callId, link)
    })
  }

  // Offers a new description once the exchange in progress, if any, has settled.
  const renegotiate = (callId: string, link: Link) => {
    link.needsNegotiation = true

    return negotiate(link, async () => {
      const isSettled = hasRemoteDescription(link) && link.connection.signalingState === "stable"

      if (link.needsNegotiation && isSettled) {
        link.needsNegotiation = false

        const sdp = await createOffer(link, shouldTrickle())

        await publish(makeCallRenegotiate(sdp, getPeerPubkeys(), callId), [link.pubkey])
      }
    })
  }

  const ring = (event: TrustedEvent, callId: string) => {
    const members = without([pubkey], getCallMembers(event))

    offer = event
    earlyCandidates = earlyCandidates.filter(spec({callId}))
    cancel("reset")
    update({
      status: "incoming",
      id: callId,
      type: getCallType(event),
      caller: event.pubkey,
      members,
      peers: members.map(member => ({
        pubkey: member,
        isJoined: member === event.pubkey,
        hasVideo: false,
      })),
    })
    schedule("ring", ms(60), () => end("timeout"))
  }

  // Answers another member who connects to the user mid-call, because one of them joined after the other.
  const acceptMeshOffer = async (event: TrustedEvent, callId: string) => {
    const member = event.pubkey

    if (local && !links.has(member)) {
      join(member)

      const link = connect(callId, member, local)

      await negotiate(link, async () => {
        const sdp = await answerOffer(link, event.content, shouldTrickle())

        await publish(makeCallAnswer(sdp, getPeerPubkeys(), callId), [member])
        flushOutbox(callId, link)
      })
    }
  }

  // People who call each other at once each get the other's offer while their own rings.
  const isCrossingOffer = (call: Call, event: TrustedEvent) =>
    call.status === "offering" &&
    equals(sort(call.members), sort(without([pubkey], getCallMembers(event))))

  const onOffer = async (event: TrustedEvent, callId: string) => {
    const call = getLiveCall()

    if (call?.id === callId) {
      if (isJoinable(call)) {
        await acceptMeshOffer(event, callId)
      }
    } else if (!endedCallIds.has(callId) && shouldRing(event)) {
      if (call && isCrossingOffer(call, event) && event.pubkey > pubkey) {
        // The higher pubkey's call goes ahead, so the user's own gives way and theirs rings instead
        const peerPubkeys = getPeerPubkeys()

        end("hangup")
        ring(event, callId)
        await sendHangup(call.id, peerPubkeys)
      } else if (!call && !isBusy()) {
        ring(event, callId)
      } else {
        // The caller gives up on a busy reply, so the user's other devices stop ringing too
        await publish(makeCallReject([event.pubkey], callId, "busy"), [event.pubkey, pubkey])
      }
    }
  }

  const onPeerAnswer = async (call: Call, event: TrustedEvent) => {
    const member = event.pubkey
    const isMember = hasPeer(member)
    const link = links.get(member)

    join(member)

    if (current.status === "offering") {
      schedule("connect", ms(30), fail)
      update({...current, status: "connecting"})
    }

    if (link) {
      await negotiate(link, async () => {
        if (link.connection.signalingState === "have-local-offer") {
          await applyAnswer(link, event.content)

          if (link.needsNegotiation) {
            renegotiate(call.id, link)
          }
        }
      })
    } else if (local) {
      // A member who joins mid-call waits for everyone's offer; members who join together leave it to the lower pubkey
      if (!isMember || pubkey < member) {
        await offerTo(call.id, call.type, member, local)
      }
    } else {
      // The user is still accepting, and offers to the members discovered meanwhile once the media is open
      discovered.add(member)
    }
  }

  const onAnswer = async (event: TrustedEvent, callId: string) => {
    const call = getLiveCall()

    if (call?.id === callId) {
      if (event.pubkey === pubkey) {
        if (call.status === "incoming") {
          end("answered-elsewhere")
        }
      } else if (call.status === "incoming") {
        discovered.add(event.pubkey)
        join(event.pubkey)
      } else {
        await onPeerAnswer(call, event)
      }
    } else if (event.pubkey === pubkey) {
      endedCallIds.set(callId, true)
    }
  }

  const onReject = (event: TrustedEvent, callId: string) => {
    const call = getLiveCall()

    if (call?.id === callId) {
      if (event.pubkey === pubkey) {
        if (call.status === "incoming") {
          end("rejected")
        }
      } else if (call.peers.some(spec({pubkey: event.pubkey, isJoined: false}))) {
        // A reject from a member already in the call comes from another of their devices
        leave(event.pubkey, event.content === "busy" ? "busy" : "peer-rejected")
      }
    } else {
      endedCallIds.set(callId, true)
    }
  }

  const onHangup = (event: TrustedEvent, callId: string) => {
    if (isLive(callId)) {
      leave(event.pubkey, "peer-hangup")
    } else {
      endedCallIds.set(callId, true)
    }
  }

  const onCandidate = async (event: TrustedEvent, callId: string) => {
    const candidate = parseCandidate(event.content)
    const link = links.get(event.pubkey)

    if (candidate) {
      if (link && isLive(callId)) {
        await addRemoteCandidate(link, candidate)
      } else if (!getLiveCall() || isLive(callId)) {
        earlyCandidates.push({callId, pubkey: event.pubkey, candidate})
        earlyCandidates = earlyCandidates.slice(-100)
      }
    }
  }

  const onRenegotiate = async (event: TrustedEvent, callId: string) => {
    const call = getLiveCall()
    const link = links.get(event.pubkey)

    if (link && call?.id === callId && call.status !== "offering" && call.status !== "incoming") {
      await negotiate(link, async () => {
        const isGlare = link.connection.signalingState === "have-local-offer"

        // In glare the higher pubkey's offer wins, and the other side rolls its own back
        if (!isStaleOffer(link, event.content) && (!isGlare || event.pubkey > pubkey)) {
          if (isGlare) {
            await rollback(link)
            link.needsNegotiation = true
          }

          const sdp = await answerOffer(link, event.content, shouldTrickle())

          await publish(makeCallAnswer(sdp, getPeerPubkeys(), callId), [event.pubkey])

          if (link.needsNegotiation) {
            renegotiate(callId, link)
          }
        }
      })
    }
  }

  // The user's answers and rejects stop their other devices ringing; their other signals are only echoes.
  const isEcho = (event: TrustedEvent) =>
    event.pubkey === pubkey && event.kind !== CALL_ANSWER && event.kind !== CALL_REJECT

  const dispatch = (event: TrustedEvent, callId: string) => {
    switch (event.kind) {
      case CALL_OFFER:
        return onOffer(event, callId)
      case CALL_ANSWER:
        return onAnswer(event, callId)
      case CALL_ICE_CANDIDATE:
        return onCandidate(event, callId)
      case CALL_HANGUP:
        return onHangup(event, callId)
      case CALL_REJECT:
        return onReject(event, callId)
      case CALL_RENEGOTIATE:
        return onRenegotiate(event, callId)
    }
  }

  // Resolves once the signal is handled, which can wait on a later candidate, so callers don't hold one signal back for another.
  const receive = async (event: TrustedEvent) => {
    const callId = getCallId(event)
    const isFresh = event.created_at >= ago(CALL_SIGNAL_MAX_AGE) && !seenIds.has(event.id)

    if (callId && isFresh && !isEcho(event)) {
      seenIds.set(event.id, true)

      try {
        await dispatch(event, callId)
      } catch (error) {
        console.error(error)
      }
    }
  }

  const start = async (pubkeys: string[], type: CallType) => {
    const callees = without([pubkey], uniq(pubkeys))
    const id = crypto.randomUUID()

    if (getLiveCall()) {
      throw new CallError("You're already in a call.")
    }

    if (callees.length === 0 || callees.length > maxPeers) {
      throw new CallError(`A call needs one to ${maxPeers} other people.`)
    }

    cancel("reset")
    update({
      status: "offering",
      id,
      type,
      caller: pubkey,
      members: callees,
      peers: callees.map(callee => ({pubkey: callee, isJoined: false, hasVideo: false})),
    })

    try {
      const stream = await captureMedia(type)

      if (isLive(id)) {
        openMedia(stream)

        for (const callee of callees) {
          invited.add(callee)
          schedule(`peer:${callee}`, ms(30), () => expire(callee))
        }

        await Promise.all(callees.map(callee => offerTo(id, type, callee, stream)))
      } else {
        stopTracks(stream)
      }
    } catch (error) {
      if (isLive(id)) {
        end("failed")
        throw error
      }
    }
  }

  const accept = async () => {
    const call = current

    if (call.status === "incoming" && offer) {
      const {id, type, caller} = call
      const sdp = offer.content

      offer = undefined
      cancel("ring")
      schedule("connect", ms(30), fail)
      update({...call, status: "connecting"})

      for (const peer of call.peers) {
        if (!peer.isJoined) {
          schedule(`peer:${peer.pubkey}`, ms(30), () => expire(peer.pubkey))
        }
      }

      try {
        const stream = await captureMedia(type)

        if (isLive(id)) {
          openMedia(stream)

          for (const peer of getLiveCall()?.peers ?? []) {
            if (peer.isJoined) {
              awaitLink(peer.pubkey)
            }
          }

          const link = connect(id, caller, stream)

          await enqueue(link, async () => {
            const answer = await answerOffer(link, sdp, shouldTrickle())
            const peerPubkeys = getPeerPubkeys()

            await publish(makeCallAnswer(answer, peerPubkeys, id), [...peerPubkeys, pubkey])
            flushOutbox(id, link)
          })

          const members = Array.from(discovered).filter(
            member => pubkey < member && !links.has(member),
          )

          discovered.clear()

          await Promise.all(members.map(member => offerTo(id, type, member, stream)))
        } else {
          stopTracks(stream)
        }
      } catch (error) {
        if (isLive(id)) {
          fail()
          throw error
        }
      }
    }
  }

  const reject = async () => {
    const call = current

    if (call.status === "incoming") {
      const peerPubkeys = getPeerPubkeys()

      end("rejected")
      await publish(makeCallReject(peerPubkeys, call.id), [...peerPubkeys, pubkey])
    }
  }

  const hangup = async () => {
    const call = getLiveCall()

    if (call && call.status !== "incoming") {
      const peerPubkeys = getPeerPubkeys()

      end("hangup")
      await publish(makeCallHangup(peerPubkeys, call.id), peerPubkeys)
    }
  }

  const invite = async (member: string) => {
    const call = getLiveCall()

    if (local && call && isJoinable(call) && member !== pubkey && !hasPeer(member)) {
      if (call.peers.length >= maxPeers) {
        throw new CallError(`A call can have at most ${maxPeers} other people.`)
      }

      const peer = {pubkey: member, isJoined: false, hasVideo: false}

      update({...call, peers: [...call.peers, peer]})
      invited.add(member)
      schedule(`peer:${member}`, ms(30), () => expire(member))

      await offerTo(call.id, call.type, member, local)
    }
  }

  const setMuted = (value: boolean) => {
    for (const track of local?.getAudioTracks() ?? []) {
      track.enabled = !value
    }

    isMuted.set(value)
  }

  const setCamera = async (isOn: boolean) => {
    const call = getLiveCall()
    const stream = local
    const tracks = stream?.getVideoTracks() ?? []

    if (call && stream && call.status !== "incoming") {
      if (isOn && tracks.length === 0) {
        const media = await capture({video: true})
        const [track] = media.getVideoTracks()

        if (isLive(call.id) && track) {
          stream.addTrack(track)
          localStream.set(stream)

          await Promise.all(Array.from(links.values(), link => attachTrack(link, track, stream)))
          await Promise.all(Array.from(links.values(), link => renegotiate(call.id, link)))
        } else {
          stopTracks(media)
        }
      } else if (!isOn && tracks.length > 0) {
        for (const track of tracks) {
          for (const link of links.values()) {
            detachTrack(link, track)
          }

          track.stop()
          stream.removeTrack(track)
        }

        localStream.set(stream)

        await Promise.all(Array.from(links.values(), link => renegotiate(call.id, link)))
      }
    }
  }

  const reset = () => {
    teardown()
    update(idle)
  }

  return {
    state: readonly(state),
    localStream: readonly(localStream),
    remoteStreams: readonly(remoteStreams),
    isMuted: readonly(isMuted),
    isCameraOn,
    receive,
    start,
    accept,
    reject,
    hangup,
    invite,
    setMuted,
    setCamera,
    reset,
  }
}

export type CallEngine = ReturnType<typeof makeCallEngine>
