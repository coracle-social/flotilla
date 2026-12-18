import {describe, expect, it, vi} from "vitest"
import {ms, now, pluck, sleep} from "@welshman/lib"
import {get} from "@welshman/store"
import {
  CALL_ANSWER,
  CALL_HANGUP,
  CALL_ICE_CANDIDATE,
  CALL_OFFER,
  CALL_REJECT,
  CALL_RENEGOTIATE,
  getCallId,
  hexTags,
  makeCallAnswer,
  makeCallCandidate,
  makeCallHangup,
  makeCallOffer,
  makeCallRenegotiate,
  tagValues,
} from "@welshman/util"
import {getCallHistory} from "@lib/calls/history"
import {
  ALICE,
  BOB,
  CAROL,
  FakePeerConnection,
  answeredCall,
  makeNetwork,
  opened,
  settle,
  stamp,
} from "@lib/calls/__tests__/fakes"

describe("one-to-one calls", () => {
  it("rings, answers, connects, hangs up and resets", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const [alicePc] = await opened(() => alice.start([BOB], "video"))
    const [offer] = net.find(CALL_OFFER)
    const callId = getCallId(offer.event)

    expect(get(alice.state)).toMatchObject({
      status: "offering",
      id: callId,
      type: "video",
      caller: ALICE,
      peers: [{pubkey: BOB, isJoined: false}],
    })
    expect(offer.recipients).toEqual([BOB])
    expect(tagValues(hexTags("p"), offer.event.tags)).toEqual([BOB])
    expect(offer.event.content).toBe(alicePc.localDescription?.sdp)

    await net.flush()

    expect(get(bob.state)).toMatchObject({
      status: "incoming",
      id: callId,
      type: "video",
      caller: ALICE,
      peers: [{pubkey: ALICE, isJoined: true}],
    })

    const [bobPc] = await opened(() => bob.accept())
    const [answer] = net.find(CALL_ANSWER)

    expect(get(bob.state)).toMatchObject({status: "connecting", type: "video"})
    expect(answer.recipients).toEqual([ALICE, BOB])
    expect(tagValues(hexTags("p"), answer.event.tags)).toEqual([ALICE])
    expect(bobPc.remoteDescription).toEqual({type: "offer", sdp: offer.event.content})

    await net.flush()

    expect(get(alice.state)).toMatchObject({status: "connecting", peers: [{isJoined: true}]})
    expect(alicePc.remoteDescription).toEqual({type: "answer", sdp: answer.event.content})
    expect(get(bob.state).status).toBe("connecting")

    alicePc.setConnectionState("connected")
    bobPc.setConnectionState("connected")

    expect(get(alice.state)).toMatchObject({
      status: "connected",
      type: "video",
      startedAt: now(),
      peers: [{pubkey: BOB, connectionState: "connected"}],
    })
    expect(get(alice.remoteStreams).has(BOB)).toBe(true)

    const tracks = get(alice.localStream)!.getTracks()

    await bob.hangup()

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "hangup"})
    expect(net.find(CALL_HANGUP).map(s => s.recipients)).toEqual([[ALICE]])

    await net.flush()

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "peer-hangup"})
    expect(alicePc.signalingState).toBe("closed")
    expect(tracks.map(track => track.readyState)).toEqual(["ended", "ended"])
    expect(get(alice.localStream)).toBeUndefined()
    expect(get(alice.remoteStreams).size).toBe(0)

    await vi.advanceTimersByTimeAsync(ms(2))

    expect(get(alice.state)).toEqual({status: "idle"})
  })

  it("ignores a call the ring check turns down", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB, {shouldRing: () => false})

    await alice.start([BOB], "voice")
    await net.flush()

    expect(get(bob.state)).toEqual({status: "idle"})
    expect(net.sent).toHaveLength(1)
  })

  it("ends the call for both when the callee rejects it", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await alice.start([BOB], "voice")
    await net.flush()
    await bob.reject()

    const [reject] = net.find(CALL_REJECT)

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "rejected"})
    expect(reject.recipients).toEqual([ALICE, BOB])
    expect(tagValues(hexTags("p"), reject.event.tags)).toEqual([ALICE])

    await net.flush()

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "peer-rejected"})
  })

  it("ends the call when the caller hangs up while it rings", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await alice.start([BOB], "voice")
    await net.flush()
    await alice.hangup()

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "hangup"})

    await net.flush()

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "peer-hangup"})
  })

  it("does nothing on hangup without a call", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)

    await alice.hangup()

    expect(get(alice.state)).toEqual({status: "idle"})
    expect(net.sent).toEqual([])
  })

  it("resets to idle at once, closing everything without signaling", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const [alicePc] = await opened(() => alice.start([BOB], "voice"))
    const tracks = get(alice.localStream)!.getTracks()

    alice.reset()

    expect(get(alice.state)).toEqual({status: "idle"})
    expect(alicePc.signalingState).toBe("closed")
    expect(tracks.map(track => track.readyState)).toEqual(["ended"])
    expect(net.sent).toHaveLength(1)
  })
})

describe("busy", () => {
  it("rejects another call as busy and stays in the current one", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const carol = net.add(CAROL)
    const {alicePc, bobPc, callId} = await answeredCall(net, alice, bob, "voice")

    alicePc.setConnectionState("connected")
    bobPc.setConnectionState("connected")

    await carol.start([BOB], "voice")
    await net.flush()

    const [busy] = net.find(CALL_REJECT, BOB)

    expect(busy.event.content).toBe("busy")
    expect(busy.recipients).toEqual([CAROL, BOB])
    expect(get(bob.state)).toMatchObject({status: "connected", id: callId})
    expect(get(carol.state)).toMatchObject({status: "ended", reason: "busy"})
  })

  it("rejects a call as busy while the app holds a call elsewhere, which stops the user's other devices ringing", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB, {isBusy: () => true})
    const bobTablet = net.add(BOB)

    await alice.start([BOB], "voice")
    await net.flush()

    expect(get(bob.state)).toEqual({status: "idle"})
    expect(net.find(CALL_REJECT, BOB)[0].event.content).toBe("busy")
    expect(get(bobTablet.state)).toMatchObject({status: "ended", reason: "rejected"})
  })

  it("rings for a call that arrives while the last one still shows as ended", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await alice.start([BOB], "voice")
    await net.flush()
    await bob.reject()
    await net.flush()
    await alice.start([BOB], "voice")
    await net.flush()

    const [, offer] = net.find(CALL_OFFER, ALICE)

    expect(net.find(CALL_REJECT, BOB)).toHaveLength(1)
    expect(get(bob.state)).toMatchObject({status: "incoming", id: getCallId(offer.event)})

    await vi.advanceTimersByTimeAsync(ms(2))

    expect(get(bob.state).status).toBe("incoming")
  })

  it("rings the higher pubkey's call when two people call each other at once", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await alice.start([BOB], "voice")
    await bob.start([ALICE], "voice")
    await net.flush()

    const [offer] = net.find(CALL_OFFER, BOB)
    const [hangup] = net.find(CALL_HANGUP, ALICE)

    expect(get(alice.state)).toMatchObject({status: "incoming", id: getCallId(offer.event)})
    expect(get(bob.state)).toMatchObject({status: "offering", id: getCallId(offer.event)})
    expect(hangup.recipients).toEqual([BOB])

    await alice.accept()
    await net.flush()

    expect(get(bob.state)).toMatchObject({status: "connecting", id: getCallId(offer.event)})
  })

  // DMC-4: calling each other at once leaves false busy and missed entries
  it.fails(
    "records only the call that went ahead when two people call each other at once",
    async () => {
      const net = makeNetwork()
      const alice = net.add(ALICE)
      const bob = net.add(BOB)

      await alice.start([BOB], "voice")
      await bob.start([ALICE], "voice")
      await net.flush()
      await alice.accept()
      await net.flush()

      const events = pluck("event", net.sent)
      const outcomes = [ALICE, BOB].map(pubkey => pluck("outcome", getCallHistory(events, pubkey)))

      expect(outcomes).toEqual([["completed"], ["completed"]])
    },
  )
})

describe("filtering", () => {
  it("ignores signals older than 20 seconds", async () => {
    const net = makeNetwork()
    const bob = net.add(BOB)
    const offer = (age: number) =>
      stamp(
        {...makeCallOffer("offer", [BOB], crypto.randomUUID(), "voice"), created_at: now() - age},
        ALICE,
      )

    await bob.receive(offer(21))

    expect(get(bob.state)).toEqual({status: "idle"})

    await bob.receive(offer(19))

    expect(get(bob.state).status).toBe("incoming")
  })

  // DMC-12: a signal's timestamp is set before a slow signer approves it
  it.fails("rings for an offer the caller took 25 seconds to approve", async () => {
    const net = makeNetwork()
    let isApproved = false
    const alice = net.add(ALICE, {
      sign: async template => {
        // Only the first approval is slow, as when the user has to find the signer
        if (!isApproved) {
          await sleep(ms(25))
          isApproved = true
        }

        return stamp(template, ALICE)
      },
    })
    const bob = net.add(BOB)
    const starting = alice.start([BOB], "voice")

    await vi.advanceTimersByTimeAsync(ms(25))
    await starting
    await net.flush()

    expect(get(bob.state).status).toBe("incoming")
  })

  it("handles a signal delivered twice only once", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const [alicePc] = await opened(() => alice.start([BOB], "voice"))

    alicePc.emitCandidate("candidate:1")
    await net.flush()
    await bob.receive(net.find(CALL_ICE_CANDIDATE, ALICE)[0].event)

    const [bobPc] = await opened(() => bob.accept())

    expect(bobPc.addedCandidates).toEqual([
      {candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0},
    ])
  })

  it("ignores the user's own offers, candidates and hangups", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const laptop = net.add(BOB)

    await laptop.receive(
      stamp(makeCallOffer("offer", [ALICE, BOB], crypto.randomUUID(), "voice"), BOB),
    )

    expect(get(laptop.state)).toEqual({status: "idle"})

    const {alicePc, bobPc, callId} = await answeredCall(net, alice, bob, "voice")

    alicePc.setConnectionState("connected")
    bobPc.setConnectionState("connected")
    bobPc.emitCandidate("candidate:own")
    await settle()
    await bob.receive(net.find(CALL_ICE_CANDIDATE, BOB)[0].event)
    await bob.receive(stamp(makeCallHangup([ALICE], callId), BOB))

    expect(bobPc.addedCandidates).toEqual([])
    expect(get(bob.state).status).toBe("connected")
  })

  it("ignores answers and hangups for another call", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await alice.start([BOB], "voice")
    await alice.receive(stamp(makeCallAnswer("answer", [ALICE], crypto.randomUUID()), BOB))

    expect(get(alice.state).status).toBe("offering")

    await net.flush()
    await bob.accept()
    await net.flush()
    await alice.receive(stamp(makeCallHangup([ALICE], crypto.randomUUID()), BOB))

    expect(get(alice.state).status).toBe("connecting")
  })
})

describe("several devices", () => {
  it("stops the user's other devices ringing when one answers", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const phone = net.add(BOB)
    const laptop = net.add(BOB)

    await alice.start([BOB], "voice")
    await net.flush()

    expect([get(phone.state).status, get(laptop.state).status]).toEqual(["incoming", "incoming"])

    await phone.accept()
    await net.flush()

    expect(get(laptop.state)).toMatchObject({status: "ended", reason: "answered-elsewhere"})
    expect(get(phone.state).status).toBe("connecting")
    expect(get(alice.state).status).toBe("connecting")
  })

  it("stops the user's other devices ringing when one rejects", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const phone = net.add(BOB)
    const laptop = net.add(BOB)

    await alice.start([BOB], "voice")
    await net.flush()
    await phone.reject()
    await net.flush()

    expect(get(laptop.state)).toMatchObject({status: "ended", reason: "rejected"})
    expect(get(alice.state)).toMatchObject({status: "ended", reason: "peer-rejected"})
  })

  it("ignores the user's own answer while placing a call", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)

    await alice.start([BOB], "voice")

    const callId = getCallId(net.find(CALL_OFFER)[0].event)!

    await alice.receive(stamp(makeCallAnswer("answer", [BOB], callId), ALICE))

    expect(get(alice.state).status).toBe("offering")
  })

  // DMC-9: accepting on two devices can end the call 30 s later
  it.fails(
    "keeps the call when another of the callee's devices accepted too and can't connect",
    async () => {
      const net = makeNetwork()
      const alice = net.add(ALICE)
      const phone = net.add(BOB)
      const laptop = net.add(BOB)
      const [alicePc] = await opened(() => alice.start([BOB], "voice"))

      await net.flush()

      const [phonePc] = await opened(() => phone.accept())

      await laptop.accept()
      await net.flush()
      alicePc.setConnectionState("connected")
      phonePc.setConnectionState("connected")
      await vi.advanceTimersByTimeAsync(ms(30))
      await net.flush()

      expect(get(alice.state).status).toBe("connected")
      expect(get(phone.state).status).toBe("connected")
    },
  )
})

describe("failed connections", () => {
  it("hangs up on a member whose connection fails", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const {alicePc} = await answeredCall(net, alice, bob, "voice")

    alicePc.setConnectionState("failed")
    await settle()

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "failed"})
    expect(net.find(CALL_HANGUP, ALICE)[0].recipients).toEqual([BOB])
  })

  // DMC-5: the peer's connection failure shows as Call ended
  it.fails("ends the call as failed for a member told the connection failed", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const {alicePc} = await answeredCall(net, alice, bob, "voice")

    alicePc.setConnectionState("failed")
    await net.flush()

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "failed"})
  })

  // DMC-2: nothing restarts ICE, so a call whose network changes never recovers
  it.fails("restarts ICE from one side when a connection stays disconnected", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const {alicePc, bobPc} = await answeredCall(net, alice, bob, "voice")

    alicePc.setConnectionState("connected")
    bobPc.setConnectionState("connected")
    alicePc.setConnectionState("disconnected")
    bobPc.setConnectionState("disconnected")
    await vi.advanceTimersByTimeAsync(ms(10))

    expect([alicePc.iceRestarts, bobPc.iceRestarts].sort()).toEqual([0, 1])
    expect(net.find(CALL_RENEGOTIATE)).toHaveLength(1)

    await net.flush()

    expect([alicePc.signalingState, bobPc.signalingState]).toEqual(["stable", "stable"])
  })

  it("records a call that never connected as failed", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const {alicePc, callId} = await answeredCall(net, alice, bob, "voice")

    alicePc.setConnectionState("failed")
    await settle()

    const [entry] = getCallHistory(pluck("event", net.sent), ALICE)

    expect(entry).toMatchObject({id: callId, outcome: "failed"})
    expect(entry.duration).toBeUndefined()
  })

  it("hangs up without a reason on a member whose connection drops after it joined", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const {alicePc} = await answeredCall(net, alice, bob, "voice")

    alicePc.setConnectionState("connected")
    await settle()
    alicePc.setConnectionState("failed")
    await settle()

    expect(net.find(CALL_HANGUP, ALICE)[0].event.content).toBe("")
  })

  it("hangs up on a caller whose candidates never arrive", async () => {
    const net = makeNetwork()
    const bob = net.add(BOB)

    await bob.receive(stamp(makeCallOffer("offer", [BOB], crypto.randomUUID(), "voice"), ALICE))

    const accepting = bob.accept()

    await vi.advanceTimersByTimeAsync(ms(30))
    await accepting

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "failed"})
    expect(net.find(CALL_HANGUP, BOB)[0].recipients).toEqual([ALICE])
  })
})

describe("timeouts", () => {
  it("gives up on an unanswered call after 30 seconds and stops it ringing", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await alice.start([BOB], "voice")
    await net.flush()
    await vi.advanceTimersByTimeAsync(ms(30))

    const [hangup] = net.find(CALL_HANGUP, ALICE)

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "timeout"})
    expect(hangup.recipients).toEqual([BOB])

    await net.flush()

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "peer-hangup"})
  })

  it("stops ringing after 60 seconds", async () => {
    const net = makeNetwork()
    const bob = net.add(BOB)

    await bob.receive(stamp(makeCallOffer("offer", [BOB], crypto.randomUUID(), "voice"), ALICE))
    await vi.advanceTimersByTimeAsync(ms(59))

    expect(get(bob.state).status).toBe("incoming")

    await vi.advanceTimersByTimeAsync(ms(1))

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "timeout"})
  })

  it("ends a call that doesn't connect within 30 seconds as failed", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await answeredCall(net, alice, bob, "voice")
    await vi.advanceTimersByTimeAsync(ms(30))

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "failed"})
    expect(get(bob.state)).toMatchObject({status: "ended", reason: "failed"})
  })
})

describe("ICE candidates", () => {
  it("keeps the caller's candidates while ringing and adds them once the offer is applied", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const [alicePc] = await opened(() => alice.start([BOB], "voice"))

    alicePc.emitCandidate("candidate:1")
    alicePc.emitCandidate("candidate:2")
    await net.flush()

    expect(get(bob.state).status).toBe("incoming")
    expect(FakePeerConnection.instances).toHaveLength(1)

    const [bobPc] = await opened(() => bob.accept())

    expect(bobPc.addedCandidates.map(c => c.candidate)).toEqual(["candidate:1", "candidate:2"])

    bobPc.emitCandidate("candidate:3")
    await net.flush()

    expect(alicePc.addedCandidates.map(c => c.candidate)).toEqual(["candidate:3"])
  })

  it("holds candidates that arrive before the answer until it's applied", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const [alicePc] = await opened(() => alice.start([BOB], "voice"))
    const callId = getCallId(net.find(CALL_OFFER)[0].event)!

    await alice.receive(stamp(makeCallCandidate({candidate: "candidate:b"}, ALICE, callId), BOB))

    expect(alicePc.addedCandidates).toEqual([])

    await alice.receive(stamp(makeCallAnswer("answer", [ALICE], callId), BOB))

    expect(alicePc.addedCandidates.map(c => c.candidate)).toEqual(["candidate:b"])
  })

  it("answers an offer without candidates once the caller's first candidate arrives", async () => {
    const net = makeNetwork()
    const bob = net.add(BOB)
    const callId = crypto.randomUUID()

    await bob.receive(stamp(makeCallOffer("offer", [BOB], callId, "voice"), ALICE))

    const accepting = bob.accept()

    await settle()

    const [bobPc] = FakePeerConnection.instances

    expect(bobPc.localDescription).toBeUndefined()
    expect(net.find(CALL_ANSWER)).toEqual([])

    await bob.receive(stamp(makeCallCandidate({candidate: "candidate:a"}, BOB, callId), ALICE))
    await accepting

    expect(bobPc.addedCandidates.map(c => c.candidate)).toEqual(["candidate:a"])
    expect(net.find(CALL_ANSWER, BOB)).toHaveLength(1)
  })

  it("applies an answer without candidates once the callee's first candidate arrives", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const [alicePc] = await opened(() => alice.start([BOB], "voice"))
    const callId = getCallId(net.find(CALL_OFFER)[0].event)!
    const answering = alice.receive(stamp(makeCallAnswer("answer", [ALICE], callId), BOB))

    await settle()

    expect(alicePc.remoteDescription).toBeUndefined()

    await alice.receive(stamp(makeCallCandidate({candidate: "candidate:b"}, ALICE, callId), BOB))
    await answering

    expect(alicePc.remoteDescription).toEqual({type: "answer", sdp: "answer"})
    expect(alicePc.addedCandidates.map(c => c.candidate)).toEqual(["candidate:b"])
  })

  it("holds a candidate for a new ICE session until its renegotiation arrives", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const {alicePc, callId} = await answeredCall(net, alice, bob, "voice")
    const restart = "candidate:2 1 udp 1 192.0.2.2 2 typ host ufrag next"

    await alice.receive(stamp(makeCallCandidate({candidate: restart}, ALICE, callId), BOB))

    expect(alicePc.addedCandidates).toEqual([])

    await alice.receive(
      stamp(makeCallRenegotiate("o=- 1 3 IN IP4 0.0.0.0\na=ice-ufrag:next", [ALICE], callId), BOB),
    )

    expect(alicePc.addedCandidates.map(c => c.candidate)).toEqual([restart])
  })

  it("ignores a renegotiation older than one it applied", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const {alicePc, callId} = await answeredCall(net, alice, bob, "voice")
    const renegotiation = (version: number) =>
      stamp(makeCallRenegotiate(`o=- 1 ${version} IN IP4 0.0.0.0`, [ALICE], callId), BOB)

    await alice.receive(renegotiation(4))
    await alice.receive(renegotiation(3))

    expect(alicePc.remoteDescription?.sdp).toBe("o=- 1 4 IN IP4 0.0.0.0")
    expect(net.find(CALL_ANSWER, ALICE)).toHaveLength(1)
  })

  it("keeps candidates that arrive before the offer apart for each sender", async () => {
    const net = makeNetwork()
    const bob = net.add(BOB)
    const callId = crypto.randomUUID()
    const candidate = (content: string, author: string) =>
      stamp(makeCallCandidate({candidate: content}, BOB, callId), author)

    await bob.receive(candidate("from-alice", ALICE))
    await bob.receive(candidate("from-carol", CAROL))
    await bob.receive(stamp(makeCallOffer("offer", [BOB, CAROL], callId, "voice"), ALICE))

    const [bobToAlice] = await opened(() => bob.accept())

    expect(bobToAlice.addedCandidates.map(c => c.candidate)).toEqual(["from-alice"])

    const meshOffer = stamp(makeCallOffer("offer", [ALICE, BOB], callId, "voice"), CAROL)
    const [bobToCarol] = await opened(() => bob.receive(meshOffer))

    expect(bobToCarol.addedCandidates.map(c => c.candidate)).toEqual(["from-carol"])
  })

  // DMC-10: the winner's early candidates are dropped after a glare
  it.fails(
    "keeps a candidate that arrives before the offer of a call that wins a glare",
    async () => {
      const net = makeNetwork()
      const alice = net.add(ALICE)
      const callId = crypto.randomUUID()

      await alice.start([BOB], "voice")
      await alice.receive(stamp(makeCallCandidate({candidate: "candidate:b"}, ALICE, callId), BOB))
      await alice.receive(stamp(makeCallOffer("offer", [ALICE], callId, "voice"), BOB))

      expect(get(alice.state)).toMatchObject({status: "incoming", id: callId})

      const accepting = alice.accept()

      await settle()

      const alicePc = FakePeerConnection.instances.at(-1)!

      expect(alicePc.addedCandidates.map(c => c.candidate)).toEqual(["candidate:b"])
      expect(net.find(CALL_ANSWER, ALICE)).toHaveLength(1)

      await accepting
    },
  )

  it("sends a connection's candidates only after its offer", async () => {
    let release = () => {}
    const gate = new Promise<void>(resolve => {
      release = resolve
    })
    const net = makeNetwork()
    const alice = net.add(ALICE, {
      sign: async template => {
        if (template.kind === CALL_OFFER) {
          await gate
        }

        return stamp(template, ALICE)
      },
    })
    const starting = alice.start([BOB], "voice")

    await settle()
    FakePeerConnection.instances[0].emitCandidate("candidate:1")
    await settle()

    expect(net.sent).toEqual([])

    release()
    await starting
    await settle()

    expect(net.sent.map(({event}) => event.kind)).toEqual([CALL_OFFER, CALL_ICE_CANDIDATE])
  })

  // DMC-11: restart-answer candidates go out before the answer
  it.fails("sends a connection's candidates only after its answer to a renegotiation", async () => {
    let gate = Promise.resolve()
    let release = () => {}
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB, {
      sign: async template => {
        if (template.kind === CALL_ANSWER) {
          await gate
        }

        return stamp(template, BOB)
      },
    })
    const {bobPc, callId} = await answeredCall(net, alice, bob, "voice")
    const count = net.sent.length
    const restart = makeCallRenegotiate("o=- 1 3 IN IP4 0.0.0.0\na=ice-ufrag:next", [BOB], callId)

    gate = new Promise<void>(resolve => {
      release = resolve
    })

    const answering = bob.receive(stamp(restart, ALICE))

    await settle()
    bobPc.emitCandidate("candidate:1")
    await settle()
    release()
    await answering

    const kinds = net.sent.slice(count).map(({event}) => event.kind)

    expect(kinds).toEqual([CALL_ANSWER, CALL_ICE_CANDIDATE])
  })

  it("puts candidates in the offer instead of trickling them when asked to", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE, {shouldTrickle: () => false})
    const starting = alice.start([BOB], "voice")

    await settle()

    const [alicePc] = FakePeerConnection.instances

    alicePc.emitCandidate("candidate:1")
    await settle()

    expect(net.sent).toEqual([])

    alicePc.completeGathering()
    await starting

    expect(net.find(CALL_OFFER)[0].event.content).toContain("candidate:1")
    expect(net.find(CALL_ICE_CANDIDATE)).toEqual([])
  })

  it("sends what it gathered when gathering takes longer than five seconds", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE, {shouldTrickle: () => false})
    const starting = alice.start([BOB], "voice")

    await settle()
    await vi.advanceTimersByTimeAsync(ms(5))
    await starting

    expect(net.find(CALL_OFFER)).toHaveLength(1)
  })
})
