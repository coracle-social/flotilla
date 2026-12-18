import {describe, expect, it} from "vitest"
import {get} from "@welshman/store"
import {CALL_ANSWER, CALL_RENEGOTIATE, getCallId} from "@welshman/util"
import type {CallType} from "@welshman/util"
import {
  ALICE,
  BOB,
  FakeTrack,
  answeredCall,
  makeNetwork,
  makeStream,
} from "@lib/calls/__tests__/fakes"

// Alice calls Bob, Bob answers, and both connect.
const connectedCall = async (type: CallType) => {
  const net = makeNetwork()
  const alice = net.add(ALICE)
  const bob = net.add(BOB)
  const {alicePc, bobPc, callId} = await answeredCall(net, alice, bob, type)

  alicePc.setConnectionState("connected")
  bobPc.setConnectionState("connected")

  return {net, alice, bob, alicePc, bobPc, callId}
}

describe("mute", () => {
  it("disables the microphone without signaling", async () => {
    const {net, alice} = await connectedCall("voice")
    const count = net.sent.length

    alice.setMuted(true)

    expect(get(alice.isMuted)).toBe(true)
    expect(
      get(alice.localStream)!
        .getAudioTracks()
        .map(track => track.enabled),
    ).toEqual([false])
    expect(net.sent).toHaveLength(count)
  })
})

describe("camera", () => {
  it("turns the camera on mid-call by renegotiating, which the peer answers with a call answer", async () => {
    const {net, alice, bob, alicePc, bobPc, callId} = await connectedCall("voice")

    await alice.setCamera(true)

    const [renegotiate] = net.find(CALL_RENEGOTIATE, ALICE)

    expect(get(alice.isCameraOn)).toBe(true)
    expect(get(alice.localStream)!.getVideoTracks()).toHaveLength(1)
    expect(renegotiate.recipients).toEqual([BOB])
    expect(getCallId(renegotiate.event)).toBe(callId)
    expect(alicePc.signalingState).toBe("have-local-offer")

    await net.flush()

    const answer = net.find(CALL_ANSWER, BOB).at(-1)!

    expect(net.find(CALL_RENEGOTIATE, BOB)).toEqual([])
    expect(answer.recipients).toEqual([ALICE])
    expect(alicePc.signalingState).toBe("stable")
    expect(alicePc.remoteDescription).toEqual({type: "answer", sdp: answer.event.content})

    const track = new FakeTrack("video")

    bobPc.emitTrack(track)

    expect(get(bob.state)).toMatchObject({peers: [{pubkey: ALICE, hasVideo: true}]})

    track.setMuted(true)

    expect(get(bob.state)).toMatchObject({peers: [{pubkey: ALICE, hasVideo: false}]})
  })

  it("turns the camera off by removing its track and renegotiating", async () => {
    const {net, alice, alicePc} = await connectedCall("video")
    const [track] = get(alice.localStream)!.getVideoTracks()

    await alice.setCamera(false)

    expect(get(alice.isCameraOn)).toBe(false)
    expect(track.readyState).toBe("ended")
    expect(alicePc.getSenders().map(sender => sender.track?.kind)).toEqual(["audio", undefined])
    expect(net.find(CALL_RENEGOTIATE, ALICE)).toHaveLength(1)

    await net.flush()

    expect(alicePc.signalingState).toBe("stable")
  })

  it("resolves renegotiation glare for the higher pubkey, the lower one rolling back and trying again", async () => {
    const {net, alice, bob, alicePc, bobPc} = await connectedCall("voice")

    await Promise.all([alice.setCamera(true), bob.setCamera(true)])

    expect([alicePc.signalingState, bobPc.signalingState]).toEqual([
      "have-local-offer",
      "have-local-offer",
    ])

    await net.flush()

    const renegotiates = net.find(CALL_RENEGOTIATE)
    const answers = net.find(CALL_ANSWER).slice(1)

    expect(alicePc.rollbacks).toBe(1)
    expect(bobPc.rollbacks).toBe(0)
    expect(renegotiates.map(({event}) => event.pubkey)).toEqual([ALICE, BOB, ALICE])
    expect(answers.map(({event}) => event.pubkey)).toEqual([ALICE, BOB])
    expect(bobPc.remoteDescription).toEqual({type: "offer", sdp: renegotiates[2].event.content})
    expect(alicePc.remoteDescription).toEqual({type: "answer", sdp: answers[1].event.content})
    expect([alicePc.signalingState, bobPc.signalingState]).toEqual(["stable", "stable"])
  })

  // DMC-1: a failed camera ends the call
  it.fails("answers a video call with the camera off when the camera can't be used", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB, {
      capture: async constraints => {
        if (constraints.video) {
          throw new DOMException("Requested device not found", "NotFoundError")
        }

        return makeStream(constraints)
      },
    })

    await alice.start([BOB], "video")
    await net.flush()
    await bob.accept()
    await net.flush()

    expect(get(bob.state)).toMatchObject({status: "connecting", type: "video"})
    expect(get(bob.isCameraOn)).toBe(false)
    expect(get(alice.state).status).toBe("connecting")
  })
})
