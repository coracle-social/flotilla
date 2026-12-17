import {describe, expect, it, vi} from "vitest"
import {ms} from "@welshman/lib"
import {get} from "@welshman/store"
import {CALL_ANSWER, CALL_HANGUP, CALL_OFFER, hexTags, tagValues} from "@welshman/util"
import {ALICE, BOB, CAROL, makeNetwork, makeStream, opened} from "@lib/calls/__tests__/fakes"
import type {FakePeerConnection} from "@lib/calls/__tests__/fakes"

const connectAll = (connections: FakePeerConnection[]) => {
  for (const connection of connections) {
    connection.setConnectionState("connected")
  }
}

// Alice calls Bob and Carol, both answer, and every pair connects.
const meshCall = async () => {
  const net = makeNetwork()
  const alice = net.add(ALICE)
  const bob = net.add(BOB)
  const carol = net.add(CAROL)
  const [aliceToBob, aliceToCarol] = await opened(() => alice.start([BOB, CAROL], "video"))

  await net.flush()

  const [bobToAlice] = await opened(() => bob.accept())

  await net.flush()

  const [carolToAlice] = await opened(() => carol.accept())
  const [bobToCarol, carolToBob] = await opened(() => net.flush())
  const connections = {aliceToBob, aliceToCarol, bobToAlice, bobToCarol, carolToAlice, carolToBob}

  connectAll(Object.values(connections))

  return {net, alice, bob, carol, ...connections}
}

describe("group calls", () => {
  it("offers to each callee separately, naming them all", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)

    await alice.start([BOB, CAROL], "video")

    const offers = net.find(CALL_OFFER, ALICE)

    expect(offers.map(({recipients}) => recipients)).toEqual([[BOB], [CAROL]])
    expect(offers.map(({event}) => tagValues(hexTags("p"), event.tags))).toEqual([
      [BOB, CAROL],
      [BOB, CAROL],
    ])
    expect(offers[0].event.content).not.toBe(offers[1].event.content)

    await net.flush()

    expect(get(bob.state)).toMatchObject({
      status: "incoming",
      caller: ALICE,
      peers: [
        {pubkey: CAROL, isJoined: false},
        {pubkey: ALICE, isJoined: true},
      ],
    })
  })

  it("connects the callees to each other, the lower pubkey offering", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const carol = net.add(CAROL)

    await alice.start([BOB, CAROL], "voice")
    await net.flush()
    await bob.accept()

    const [answer] = net.find(CALL_ANSWER, BOB)

    expect(answer.recipients).toEqual([CAROL, ALICE, BOB])
    expect(tagValues(hexTags("p"), answer.event.tags)).toEqual([CAROL, ALICE])

    await net.flush()

    expect(get(carol.state)).toMatchObject({
      status: "incoming",
      peers: [
        {pubkey: BOB, isJoined: true},
        {pubkey: ALICE, isJoined: true},
      ],
    })

    await carol.accept()

    expect(net.find(CALL_OFFER, CAROL)).toEqual([])

    const [bobToCarol, carolToBob] = await opened(() => net.flush())
    const [meshOffer] = net.find(CALL_OFFER, BOB)

    expect(meshOffer.recipients).toEqual([CAROL])
    expect(tagValues(hexTags("p"), meshOffer.event.tags)).toEqual([CAROL, ALICE])
    expect(bobToCarol.remoteDescription?.type).toBe("answer")
    expect(carolToBob.remoteDescription?.type).toBe("offer")
  })

  it("offers to a member whose answer arrives while the user's microphone is still opening", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    let openMicrophone = () => {}
    const bob = net.add(BOB, {
      capture: constraints =>
        new Promise(resolve => {
          openMicrophone = () => resolve(makeStream(constraints))
        }),
    })
    const carol = net.add(CAROL)

    await alice.start([BOB, CAROL], "voice")
    await net.flush()

    const accepting = bob.accept()

    await carol.accept()
    await net.flush()
    openMicrophone()
    await accepting
    await net.flush()

    expect(net.find(CALL_OFFER, BOB).map(({recipients}) => recipients)).toEqual([[CAROL]])
  })

  it("drops a member whose connection to the user never forms, so the call can still end", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const carol = net.add(CAROL)
    const [aliceToBob, aliceToCarol] = await opened(() => alice.start([BOB, CAROL], "voice"))

    await net.flush()

    const [bobToAlice] = await opened(() => bob.accept())

    await net.flush()

    const [carolToAlice] = await opened(() => carol.accept())

    await net.flush()
    connectAll([aliceToBob, aliceToCarol, bobToAlice, carolToAlice])
    await vi.advanceTimersByTimeAsync(ms(30))

    expect(get(bob.state)).toMatchObject({status: "connected", peers: [{pubkey: ALICE}]})

    await alice.hangup()
    await net.flush()

    expect(get(bob.state)).toMatchObject({status: "ended", reason: "peer-hangup"})
  })

  it("closes only the connection of a member who hangs up, and ends with the last one", async () => {
    const {net, alice, bob, carol, aliceToBob, aliceToCarol, bobToCarol} = await meshCall()

    expect(get(alice.state)).toMatchObject({
      status: "connected",
      peers: [{isJoined: true}, {isJoined: true}],
    })

    await carol.hangup()

    const [hangup] = net.find(CALL_HANGUP, CAROL)

    expect(hangup.recipients).toEqual([BOB, ALICE])
    expect(tagValues(hexTags("p"), hangup.event.tags)).toEqual([BOB, ALICE])

    await net.flush()

    expect(get(alice.state)).toMatchObject({status: "connected", peers: [{pubkey: BOB}]})
    expect(get(bob.state)).toMatchObject({status: "connected", peers: [{pubkey: ALICE}]})
    expect([aliceToCarol.signalingState, bobToCarol.signalingState]).toEqual(["closed", "closed"])
    expect(aliceToBob.signalingState).toBe("stable")

    await bob.hangup()
    await net.flush()

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "peer-hangup"})
  })

  it("closes only a connection that fails", async () => {
    const {alice, aliceToBob, aliceToCarol} = await meshCall()

    aliceToCarol.setConnectionState("failed")

    expect(get(alice.state)).toMatchObject({status: "connected", peers: [{pubkey: BOB}]})
    expect(aliceToCarol.signalingState).toBe("closed")

    aliceToBob.setConnectionState("failed")

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "failed"})
  })

  it("drops a callee who rejects, and ends when everyone has", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const carol = net.add(CAROL)
    const [aliceToBob] = await opened(() => alice.start([BOB, CAROL], "voice"))

    await net.flush()
    await bob.reject()
    await net.flush()

    expect(get(alice.state)).toMatchObject({status: "offering", peers: [{pubkey: CAROL}]})
    expect(aliceToBob.signalingState).toBe("closed")
    expect(get(carol.state)).toMatchObject({status: "incoming", peers: [{pubkey: ALICE}]})

    await carol.reject()
    await net.flush()

    expect(get(alice.state)).toMatchObject({status: "ended", reason: "peer-rejected"})
  })

  it("stops waiting for a member who never answers, hanging up only if the user's offer rings them", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const [aliceToBob] = await opened(() => alice.start([BOB, CAROL], "voice"))

    await net.flush()

    const [bobToAlice] = await opened(() => bob.accept())

    await net.flush()
    connectAll([aliceToBob, bobToAlice])
    await vi.advanceTimersByTimeAsync(ms(30))

    const hangups = net.find(CALL_HANGUP)

    expect(hangups.map(({event, recipients}) => [event.pubkey, recipients])).toEqual([
      [ALICE, [CAROL]],
    ])
    expect(get(alice.state)).toMatchObject({status: "connected", peers: [{pubkey: BOB}]})
    expect(get(bob.state)).toMatchObject({status: "connected", peers: [{pubkey: ALICE}]})
  })

  it("brings an invitee into the mesh: members offer to it, and it offers to nobody", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const bob = net.add(BOB)
    const carol = net.add(CAROL)
    const [aliceToCarol] = await opened(() => alice.start([CAROL], "voice"))

    await net.flush()

    const [carolToAlice] = await opened(() => carol.accept())

    await net.flush()
    connectAll([aliceToCarol, carolToAlice])
    await alice.invite(BOB)

    const invitation = net.find(CALL_OFFER, ALICE).at(-1)!

    expect(invitation.recipients).toEqual([BOB])
    expect(tagValues(hexTags("p"), invitation.event.tags)).toEqual([CAROL, BOB])
    expect(get(alice.state)).toMatchObject({
      peers: [
        {pubkey: CAROL, isJoined: true},
        {pubkey: BOB, isJoined: false},
      ],
    })

    await net.flush()

    expect(get(bob.state)).toMatchObject({
      status: "incoming",
      caller: ALICE,
      peers: [
        {pubkey: CAROL, isJoined: false},
        {pubkey: ALICE, isJoined: true},
      ],
    })

    await bob.accept()
    await net.flush()

    const [meshOffer] = net.find(CALL_OFFER, CAROL)

    expect(meshOffer.recipients).toEqual([BOB])
    expect(net.find(CALL_OFFER, BOB)).toEqual([])
    expect(get(carol.state)).toMatchObject({
      peers: [{pubkey: ALICE}, {pubkey: BOB, isJoined: true}],
    })
    expect(get(bob.state)).toMatchObject({
      peers: [
        {pubkey: CAROL, isJoined: true},
        {pubkey: ALICE, isJoined: true},
      ],
    })
  })

  it("hangs up on an invitee who doesn't answer and carries on", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE)
    const carol = net.add(CAROL)
    const [aliceToCarol] = await opened(() => alice.start([CAROL], "voice"))

    await net.flush()

    const [carolToAlice] = await opened(() => carol.accept())

    await net.flush()
    connectAll([aliceToCarol, carolToAlice])
    await alice.invite(BOB)
    await vi.advanceTimersByTimeAsync(ms(30))

    expect(net.find(CALL_HANGUP, ALICE).map(({recipients}) => recipients)).toEqual([[BOB]])
    expect(get(alice.state)).toMatchObject({status: "connected", peers: [{pubkey: CAROL}]})
  })

  it("caps how many people a call can have", async () => {
    const net = makeNetwork()
    const alice = net.add(ALICE, {maxPeers: 1})
    const carol = net.add(CAROL)

    await expect(alice.start([BOB, CAROL], "voice")).rejects.toThrow()
    await alice.start([CAROL], "voice")
    await net.flush()
    await carol.accept()
    await net.flush()
    await expect(alice.invite(BOB)).rejects.toThrow()
  })
})
