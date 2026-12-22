import type {Page} from "@playwright/test"
import {MINUTE} from "@welshman/lib"
import {
  CALL_RELAY_URL,
  chatPath,
  composerEnabled,
  dialog,
  expect,
  makeCallRelay,
  makeTestUser,
  mockSpeech,
  pageBar,
  test,
  toast,
  users,
} from "../harness"
import type {CallRelay, SeededSpace, TestUser} from "../harness"

// A person here is a membership, a profile and a relay list, since everything resolves through one.
const seedPerson = (space: SeededSpace, user: TestUser, name: string) => {
  space.join(user)
  space.profile(user, {name})
  space.relayList(user)
}

// A caller's messaging relays include the one that passes call signals on.
const seedCaller = (space: SeededSpace, user: TestUser, name: string) => {
  seedPerson(space, user, name)
  space.messagingRelayList(user, [space.url, CALL_RELAY_URL])
}

// Two people who follow each other and have talked before, which is what lets a call ring.
const seedFriends = (space: SeededSpace, a: TestUser, b: TestUser) => {
  space.follows(a, [b])
  space.follows(b, [a])
  space.dm(a, [b], "free to talk?")
}

const callScreen = (page: Page) => page.getByRole("region", {name: "Call", exact: true})

const callButton = (page: Page) => pageBar(page).getByRole("button", {name: "Start a call"})

// The banner names the call's other people and its state, and the button that opens it is its only control.
const callBanner = (page: Page) =>
  page.locator("div.border-t").filter({has: page.getByRole("button", {name: "Open the call"})})

// A finished call is drawn among the conversation's messages.
const callHistory = (page: Page, text: string | RegExp) =>
  page.locator(".room").getByText(text, {exact: typeof text === "string"})

// A connected call shows how long it has run, as 0:07.
const TIMER = /\d+:\d\d/

// A page has to have opened its messages once to hear calls, and dials the call relay from then on.
const openConversation = async (page: Page, calls: CallRelay, other: TestUser) => {
  await calls.install(page, chatPath(other.pubkey))
  await composerEnabled(page)
}

const accept = (page: Page) => callScreen(page).getByRole("button", {name: "Accept"}).click()

const decline = (page: Page) => callScreen(page).getByRole("button", {name: "Decline"}).click()

const hangUp = (page: Page) => callScreen(page).getByRole("button", {name: "Hang up"}).click()

test("US-200 call someone and talk", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  // Bob has gone elsewhere, so his call rings as a banner rather than over the conversation
  await bob.locator('.primary-nav [data-tip="Settings"]').click()
  await callButton(alice).click()

  await expect(callScreen(alice)).toContainText("Ringing…")
  await expect(callBanner(bob)).toContainText("Alice Anchor")
  await expect(callBanner(bob)).toContainText("Incoming voice call")

  await callBanner(bob).getByRole("button", {name: "Open the call"}).click()

  await expect(callScreen(bob)).toContainText("Incoming voice call")
  await expect(callScreen(bob).getByRole("button", {name: "Decline"})).toBeVisible()

  await accept(bob)

  await expect(callScreen(alice)).toContainText(TIMER)
  await expect(callScreen(bob)).toContainText(TIMER)

  await callScreen(alice).getByRole("button", {name: "Mute microphone"}).click()

  await expect(callScreen(alice).getByRole("button", {name: "Unmute microphone"})).toHaveAttribute(
    "aria-pressed",
    "false",
  )

  await callScreen(alice).getByRole("button", {name: "Unmute microphone"}).click()

  await expect(callScreen(alice).getByRole("button", {name: "Mute microphone"})).toBeVisible()

  // Putting the call away leaves the conversation readable under a banner that brings it back
  await callScreen(alice).getByRole("button", {name: "Minimize the call"}).click()

  await expect(callScreen(alice)).toHaveCount(0)
  await expect(callBanner(alice)).toContainText(TIMER)

  await callBanner(alice).getByRole("button", {name: "Open the call"}).click()
  await hangUp(alice)

  await expect(callScreen(alice)).toContainText("Call ended")
  await expect(callScreen(bob)).toContainText("Call ended")

  // The call stays in both conversations with how long it lasted, across a restart too
  await expect(callHistory(alice, /^Voice call, \d+ sec$/)).toBeVisible()
  await expect(callHistory(bob, /^Voice call, \d+ sec$/)).toBeVisible()

  await alice.reload()

  await expect(callHistory(alice, /^Voice call, \d+ sec$/)).toBeVisible()
})

test("US-201 only a conversation that fits in a call offers one", async ({seed, as}) => {
  const crowd = ["dave", "eve", "frank", "grace"].map(makeTestUser)

  await seed(({relay, user}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)

    // Carol has never enabled direct messages, so nothing could reach her.
    seedPerson(space, user.carol, "Carol Cutter")
  })

  const page = await as(users.alice, chatPath(users.bob.pubkey))
  const options = pageBar(page).getByRole("button", {name: "Conversation options"})

  await composerEnabled(page)

  await expect(callButton(page)).toBeEnabled()

  await page.goto(chatPath(users.alice.pubkey))

  await expect(pageBar(page)).toContainText("Note to self")
  await expect(options).toBeVisible()
  await expect(callButton(page)).toHaveCount(0)

  // Five others is the most a call holds, so a sixth takes the button away
  const five = [users.bob, users.carol, ...crowd.slice(0, 3)]

  await page.goto(chatPath(...five.map(u => u.pubkey)))

  await expect(options).toBeVisible()
  await expect(callButton(page)).toHaveCount(1)

  await page.goto(chatPath(...[...five, crowd[3]].map(u => u.pubkey)))

  await expect(options).toBeVisible()
  await expect(callButton(page)).toHaveCount(0)

  await page.goto(chatPath(users.carol.pubkey))

  await expect(pageBar(page)).toContainText("Carol Cutter")
  await expect(callButton(page)).toBeDisabled()

  await callButton(page).locator("..").hover()

  await expect(page.getByRole("tooltip")).toContainText(
    "Everyone here needs direct messages enabled to call",
  )
})

test("US-202 decline a call", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedCaller(space, user.carol, "Carol Cutter")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  await callButton(alice).click()

  await expect(callScreen(bob)).toContainText("Incoming voice call")

  await decline(bob)

  await expect(callScreen(alice)).toContainText("Call declined")

  // Each side reads the call from where they sat
  await expect(callHistory(alice, "Voice call declined")).toBeVisible()
  await expect(callHistory(bob, "Declined voice call")).toBeVisible()

  // While his own call to carol rings, his client turns hers away for him
  await bob.goto(chatPath(users.carol.pubkey))
  await composerEnabled(bob)
  await callButton(bob).click()

  await expect(callScreen(bob)).toContainText("Ringing…")

  await callButton(alice).click()

  await expect(callScreen(alice)).toContainText("They're on another call")
  await expect(callHistory(alice, "Voice call, busy")).toBeVisible()
  await expect(callScreen(bob)).toContainText("Ringing…")
})

test("US-203 a call nobody answers stops ringing", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  // She gives up before he answers
  await callButton(alice).click()

  await expect(callScreen(bob)).toContainText("Incoming voice call")

  await hangUp(alice)

  await expect(callScreen(bob)).toHaveCount(0)
  await expect(callScreen(alice)).toHaveCount(0)

  // Then she lets one ring out
  await callButton(alice).click()

  await expect(callScreen(bob)).toContainText("Incoming voice call")
  await expect(callScreen(alice)).toContainText("No answer", {timeout: 45_000})
  await expect(callScreen(bob)).toHaveCount(0)

  await expect(callHistory(alice, "Voice call, no answer")).toHaveCount(2)
  await expect(callHistory(bob, "Missed voice call")).toHaveCount(2)
})

test("US-204 a muted conversation or person doesn't ring", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  await pageBar(bob).getByRole("button", {name: "Conversation options"}).click()
  await bob.getByRole("button", {name: "Mute conversation"}).click()

  await expect(bob.getByRole("button", {name: "Mute conversation"})).toHaveCount(0)

  await callButton(alice).click()

  // His client has the call, which reads as missed, and never rang for it
  await expect(callHistory(bob, "Missed voice call")).toBeVisible()
  await expect(callScreen(bob)).toHaveCount(0)
  await expect(callScreen(alice)).toContainText("Ringing…")

  await hangUp(alice)

  await pageBar(bob).getByRole("button", {name: "Conversation options"}).click()
  await bob.getByRole("button", {name: "Unmute conversation"}).click()

  // Muting her as a person silences her wherever she calls from
  await pageBar(bob).getByRole("button", {name: "Alice Anchor"}).click()
  await dialog(bob, "Profile details").getByRole("button", {name: "Profile actions"}).click()
  await bob.getByRole("button", {name: "Mute User"}).click()

  await expect(toast(bob)).toContainText("You have muted this person.")

  await bob.keyboard.press("Escape")
  await callButton(alice).click()

  await expect(callHistory(bob, "Missed voice call")).toHaveCount(2)
  await expect(callScreen(bob)).toHaveCount(0)
})

test("US-205 a call from a stranger doesn't ring or answer busy", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedCaller(space, user.bob, "Bob Barnacle")
    seedCaller(space, user.carol, "Carol Cutter")

    // Bob follows nobody and has never written to her, so her message waits under his Requests.
    space.dm(user.carol, [user.bob], "are you around?", at(5, MINUTE))
  })

  const calls = makeCallRelay()
  const carol = await as(users.carol, "/")
  const bob = await as(users.bob, "/")

  await openConversation(carol, calls, users.bob)
  await openConversation(bob, calls, users.carol)

  await callButton(carol).click()

  await expect(callHistory(bob, "Missed voice call")).toBeVisible()
  await expect(callScreen(bob)).toHaveCount(0)

  // A busy reply would tell her he is there, so her call runs out as though he were away
  await expect(callScreen(carol)).toContainText("No answer", {timeout: 45_000})
})

test("US-206 a call rings with message alerts turned off", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  await bob.locator(".secondary-nav").getByRole("button", {name: "Chat options"}).click()
  await bob.getByRole("button", {name: "Disable alerts"}).click()

  await expect(bob.getByRole("button", {name: "Disable alerts"})).toHaveCount(0)

  await callButton(alice).click()

  // D2 is open: ringing follows who may reach him and not how loudly, so this is today's behavior
  await expect(callScreen(bob)).toContainText("Incoming voice call")
})

test("US-207 answer or decline on one of two devices", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const phone = await as(users.bob, "/")
  const laptop = await as(users.bob, "/")

  await openConversation(alice, calls, users.bob)
  await openConversation(phone, calls, users.alice)
  await openConversation(laptop, calls, users.alice)

  await callButton(alice).click()

  await expect(callScreen(phone)).toContainText("Incoming voice call")
  await expect(callScreen(laptop)).toContainText("Incoming voice call")

  await accept(phone)

  await expect(callScreen(laptop)).toContainText("Answered on another device")
  await expect(callScreen(alice)).toContainText(TIMER)
  await expect(callScreen(phone)).toContainText(TIMER)

  await hangUp(alice)

  await expect(callScreen(alice)).toHaveCount(0)

  await callButton(alice).click()

  await expect(callScreen(phone)).toContainText("Incoming voice call")
  await expect(callScreen(laptop)).toContainText("Incoming voice call")

  await decline(laptop)

  await expect(callScreen(phone)).toContainText("Call declined")
  await expect(callScreen(alice)).toContainText("Call declined")
})

test("US-208 answer a video call without a camera", async ({seed, as}) => {
  // DMC-1: accepting captures the camera too, so a call that can't have one fails rather than going on as voice
  test.fail()

  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/", {context: {permissions: ["microphone", "camera"]}})
  const bob = await as(users.bob, "/")

  // His camera is in use elsewhere, while his microphone works.
  await bob.context().addInitScript(() => {
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)

    navigator.mediaDevices.getUserMedia = constraints =>
      constraints?.video
        ? Promise.reject(new DOMException("Could not start video source", "NotReadableError"))
        : getUserMedia(constraints)
  })

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  // Flotilla offers voice calls only, so the video call Amethyst would place goes through the app's own call tool.
  await alice.evaluate(
    async ([path, pubkey]) => {
      const tool: {startDirectCall: (pubkeys: string[], type: string) => Promise<void>} =
        await import(/* @vite-ignore */ path)

      await tool.startDirectCall([pubkey], "video")
    },
    ["/src/app/tools/calls/index.ts", users.bob.pubkey],
  )

  await expect(callScreen(bob)).toContainText("Incoming video call")

  await accept(bob)

  await expect(callScreen(bob)).toContainText(TIMER)
  await expect(callScreen(alice)).toContainText(TIMER)
})

test("US-209 a call that can't connect says so on both sides", async ({seed, as}) => {
  // DMC-5: the side whose timer runs out second reads the other's "Connection failed" hangup as Call ended
  test.fail()

  await seed(({relay, user}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")

  // Signaling goes through, but neither browser is told where the other one can be reached.
  for (const page of [alice, bob]) {
    await page.context().addInitScript(() => {
      const setRemoteDescription: (
        this: RTCPeerConnection,
        description: RTCSessionDescriptionInit,
      ) => Promise<void> = RTCPeerConnection.prototype.setRemoteDescription

      Object.assign(RTCPeerConnection.prototype, {
        addIceCandidate: () => Promise.resolve(),
        setRemoteDescription(this: RTCPeerConnection, {type, sdp}: RTCSessionDescriptionInit) {
          return setRemoteDescription.call(this, {
            type,
            sdp: sdp?.replace(/^a=candidate:.*\r\n/gm, ""),
          })
        },
      })
    })
  }

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  await callButton(alice).click()
  await accept(bob)

  await expect(callScreen(bob)).toContainText("Connecting…")
  await expect(callScreen(bob)).toContainText("The call couldn't connect", {timeout: 45_000})
  await expect(callScreen(alice)).toContainText("The call couldn't connect")
})

// The actions button only shows on hover, and the popover it opens holds Read out loud.
const readOutLoud = async (page: Page, text: string) => {
  await page
    .locator("[data-event]")
    .filter({hasText: text})
    .getByRole("button", {name: "Message actions"})
    .click()
  await page.getByRole("button", {name: "Read out loud"}).click()
}

const enableReadOutLoud = async (page: Page) => {
  const enable = dialog(page, "Enable read out loud?")

  await enable.getByLabel("Speech service").selectOption({label: "OpenRouter"})
  await enable.getByLabel("API key").fill("sk-or-test")
  await enable.getByRole("button", {name: "Enable read out loud"}).click()
}

const readOutLoudPlayer = (page: Page) =>
  page.locator("div.border-t").filter({has: page.getByRole("button", {name: "Stop reading"})})

test("US-210 read a message out loud during a call", async ({seed, as}) => {
  const words = "bring the spare oars"

  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
    space.dm(user.bob, [user.alice], words, at(1, MINUTE))
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")
  const tts = await mockSpeech(alice.context())
  const leave = dialog(alice, "Leave the call?")

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  await callButton(alice).click()
  await accept(bob)

  await expect(callScreen(alice)).toContainText(TIMER)

  await callScreen(alice).getByRole("button", {name: "Minimize the call"}).click()
  await readOutLoud(alice, words)

  // Nothing can read it yet, so the call isn't put to her until a service is set up.
  const enable = dialog(alice, "Enable read out loud?")

  await expect(enable).toBeVisible()
  await expect(leave).toHaveCount(0)

  await enable.getByRole("button", {name: "Go back"}).click()

  await expect(enable).toHaveCount(0)
  await expect(callBanner(alice)).toContainText(TIMER)
  await expect(callScreen(bob)).toContainText(TIMER)

  // Saving the service is agreeing to send it messages, so the call is put to her next.
  await readOutLoud(alice, words)
  await enableReadOutLoud(alice)

  await expect(leave).toBeVisible()
  expect(tts.spoken).toEqual([])

  await leave.getByRole("button", {name: "Leave and read"}).click()

  await expect(callScreen(bob)).toContainText("Call ended")
  await expect.poll(() => tts.spoken).toEqual([words])
  await expect(readOutLoudPlayer(alice)).toContainText("a message from Bob Barnacle")
})

test("US-211 a call that rings while a message is read", async ({seed, as}) => {
  const words = "bring the spare oars"

  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedCaller(space, user.alice, "Alice Anchor")
    seedCaller(space, user.bob, "Bob Barnacle")
    seedFriends(space, user.alice, user.bob)
    space.dm(user.bob, [user.alice], words, at(1, MINUTE))
  })

  const calls = makeCallRelay()
  const alice = await as(users.alice, "/")
  const bob = await as(users.bob, "/")
  const tts = await mockSpeech(alice.context(), 30)
  const player = readOutLoudPlayer(alice)

  await openConversation(alice, calls, users.bob)
  await openConversation(bob, calls, users.alice)

  await callButton(bob).click()

  await expect(callScreen(alice)).toContainText("Incoming voice call")

  await callScreen(alice).getByRole("button", {name: "Minimize the call"}).click()

  // She hasn't answered, so she isn't in the call, and reading leaves it ringing.
  await readOutLoud(alice, words)
  await enableReadOutLoud(alice)

  await expect.poll(() => tts.spoken).toEqual([words])
  await expect(player).toContainText("a message from Bob Barnacle")
  await expect(dialog(alice, "Leave the call?")).toHaveCount(0)
  await expect(callBanner(alice)).toContainText("Incoming voice call")
  await expect(callScreen(bob)).toContainText("Ringing…")

  // Answering puts the reading away, so it doesn't talk over the call.
  await callBanner(alice).getByRole("button", {name: "Open the call"}).click()
  await accept(alice)

  await expect(callScreen(alice)).toContainText(TIMER)
  await expect(player).toHaveCount(0)
})
