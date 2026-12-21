import type {Locator, Page} from "@playwright/test"
import {HOUR} from "@welshman/lib"
import {
  DEFAULT_BLOSSOM_ORIGIN,
  GIF_BASE64,
  attachFile,
  chatPath,
  composer,
  composerAddButton,
  composerMarks,
  composerEnabled,
  dialog,
  expect,
  gifFile,
  heicFile,
  makeTestUser,
  messageActions,
  mockBlossom,
  mockTranscriptions,
  roomLink,
  roomPath,
  sendButton,
  test,
  timeline,
  users,
} from "../harness"

const suggestions = (page: Page) => page.locator(".suggestions__item")

// The reply preview and the editing indicator are the same bordered strip, each with its own X.
const banner = (page: Page, text: string) =>
  page.locator(".room__compose .border-l-2").filter({hasText: text})

const pasteImage = (editor: Locator, name: string) =>
  editor.evaluate(
    (node, {name, data}) => {
      const transfer = new DataTransfer()

      transfer.items.add(
        new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name, {type: "image/gif"}),
      )

      node.dispatchEvent(
        new ClipboardEvent("paste", {bubbles: true, cancelable: true, clipboardData: transfer}),
      )
    },
    {name, data: GIF_BASE64},
  )

test("US-056 autocomplete a mention or a room reference", async ({seed, as}) => {
  const outsider = makeTestUser("bobbin")

  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")
    const other = relay("other")

    space.room("general", {name: "General"})
    space.room("random", {name: "Random"})
    space.join(user.alice, "general", "random")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Roberts", picture: "https://images.test/bob.png"})
    space.relayList(user.bob)
    space.message(user.bob, "general", "morning all", at(2, HOUR))

    // Someone matching the same term from a different space, to rank below this space's own members.
    other.room("lounge", {name: "Lounge"})
    other.join(user.alice, "lounge")
    other.join(outsider, "lounge")
    other.profile(outsider, {name: "Bobbin Amaranth"})
    other.relayList(outsider)
    other.message(outsider, "lounge", "hello from the lounge", at(2, HOUR))
  })

  const space = scenario.space("space")
  const other = scenario.space("other")

  // A profile reaches her by being rendered, and his never renders in the space she is typing in.
  const page = await as(users.alice, roomPath(other.url, "lounge"))

  // Exactly, since the join notice above his message carries his name too, as "@Bobbin Amaranth".
  await expect(
    timeline(page).getByRole("button", {name: "Bobbin Amaranth", exact: true}),
  ).toBeVisible()

  // A space's nav item is labeled with the name its nip-11 document reports.
  await page.locator('.primary-nav [data-tip="space"]').click()
  await page.locator(".secondary-nav").getByRole("link", {name: "General"}).click()

  await expect(timeline(page).getByText("morning all")).toBeVisible()

  const editor = composer(page)

  await editor.click()
  await editor.pressSequentially("@bob")

  // This space's own member first, the outsider from the other space under him.
  await expect(suggestions(page)).toContainText(["Bob Roberts", "Bobbin Amaranth"])

  await suggestions(page).filter({hasText: "Bob Roberts"}).click()

  const mention = composerMarks(page)

  await expect(mention).toHaveText("@Bob Roberts")

  await editor.pressSequentially("are you around?")
  await editor.press("Enter")

  const sent = page.locator(".room__item").filter({hasText: "are you around?"})
  const sentMention = sent.getByRole("button", {name: "@Bob Roberts"})

  await expect(sentMention).toBeVisible()

  await editor.pressSequentially("~gene")

  await expect(suggestions(page)).toContainText(["General"])

  await suggestions(page).filter({hasText: "General"}).click()

  await expect(composerMarks(page)).toContainText("General")

  await editor.press("Enter")

  await expect(timeline(page).getByRole("link", {name: /#\s*General/})).toHaveAttribute(
    "href",
    roomPath(space.url, "general"),
  )
})

test("US-057 attach and send an image", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.room("lounge", {name: "Lounge"})
    space.join(user.alice, "general", "lounge")
    space.join(user.bob, "general")
    space.message(user.bob, "general", "morning all", at(2, HOUR))

    for (const person of [user.alice, user.bob]) {
      space.profile(person, {name: person.name})
      space.relayList(person)
      space.messagingRelayList(person)
    }
  })

  const path = roomPath(scenario.space("space").url, "general")

  const alice = await as(users.alice, path)
  const bob = await as(users.bob, path)

  const blossom = await mockBlossom(alice.context(), {server: DEFAULT_BLOSSOM_ORIGIN})

  await blossom.install(bob.context())

  await expect(timeline(alice).getByText("morning all")).toBeVisible()

  blossom.hold()

  await attachFile(alice, gifFile("photo.gif"))

  await expect(sendButton(alice)).toBeDisabled()
  await expect(composerAddButton(alice)).toBeDisabled()

  // Deleting a stalled upload has to give the composer back.
  await composer(alice).press("ControlOrMeta+a")
  await composer(alice).press("Backspace")

  await expect(composer(alice)).not.toHaveValue(/photo\.gif/)
  await expect(composerAddButton(alice)).toBeEnabled()

  await attachFile(alice, gifFile("photo.gif"))

  await expect(sendButton(alice)).toBeDisabled()

  blossom.release()

  await expect(sendButton(alice)).toBeEnabled()
  await expect(composer(alice)).toHaveValue(/photo\.gif/)

  await composer(alice).press("Enter")

  await expect(timeline(alice).locator(`img[src^="${DEFAULT_BLOSSOM_ORIGIN}/"]`)).toBeVisible()
  await expect(timeline(bob).locator(`img[src^="${DEFAULT_BLOSSOM_ORIGIN}/"]`)).toBeVisible()

  // A photo the compressor can't read reaches the server as itself rather than stranding here.
  blossom.hold()

  await attachFile(alice, heicFile("photo.heic"))

  await expect(sendButton(alice)).toBeDisabled()

  blossom.release()

  await expect(sendButton(alice)).toBeEnabled()
  await expect(composer(alice)).toHaveValue(/photo\.heic/)

  await composer(alice).press("ControlOrMeta+a")
  await composer(alice).press("Backspace")

  // An upload still in flight when the room is left resumes in the composer it comes back to.
  blossom.hold()

  await attachFile(alice, gifFile("away.gif"))

  await expect(sendButton(alice)).toBeDisabled()

  await roomLink(alice, "Lounge").click()

  await expect(composer(alice)).toBeVisible()

  await roomLink(alice, "General").click()

  await expect(composer(alice)).toHaveValue(/away\.gif/)

  await composer(alice).pressSequentially("look at this")

  await expect(sendButton(alice)).toBeDisabled()

  blossom.release()

  await expect(sendButton(alice)).toBeEnabled()

  await composer(alice).press("Enter")

  await expect(timeline(alice).getByText("look at this")).toBeVisible()
  await expect(timeline(alice).locator('img[src^="blob:"]')).toHaveCount(0)

  await pasteImage(composer(alice), "pasted.gif")

  await expect(composer(alice)).toHaveValue(/pasted\.gif/)

  // Its composer stays disabled until the recipient's messaging relays have been read.
  await alice.goto(chatPath(users.bob.pubkey))
  await bob.goto(chatPath(users.alice.pubkey))

  await composerEnabled(alice)

  await attachFile(alice, gifFile("selfie.gif"))

  await expect(composer(alice)).toHaveValue(/selfie\.gif/)

  // Submit returns without a word while `uploading` is true, and encryption makes that window wide.
  await expect(sendButton(alice)).toBeEnabled()

  await composer(alice).press("Enter")

  // A conversation's image is uploaded encrypted, so the recipient decrypts it into a blob url.
  await expect(bob.locator('.conversation-bubble img[src^="blob:"]')).toBeVisible()

  // Back to the room on a fresh page, so no toast the conversation raised is still standing.
  await alice.goto(path)

  await expect(timeline(alice).getByText("morning all")).toBeVisible()
  await expect(alice.getByRole("alert")).toHaveCount(0)

  // What the server refuses stays on its card, in the words the server used, and holds the send back.
  blossom.refuse("text files are not allowed here")

  await attachFile(alice, {
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not an image"),
  })

  await expect(
    alice.locator(".room__compose").getByText("text files are not allowed here"),
  ).toBeVisible()
  await expect(sendButton(alice)).toBeDisabled()
})

test("US-058 drafts survive navigating away", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.room("random", {name: "Random"})
    space.join(user.alice, "general", "random")
    space.join(user.bob, "general")
    space.message(user.bob, "general", "morning all", at(2, HOUR))

    // Her kind-10050 lets the Messages nav navigate; his enables the conversation's composer.
    for (const person of [user.alice, user.bob]) {
      space.profile(person, {name: person.name})
      space.relayList(person)
      space.messagingRelayList(person)
    }
  })

  // Drafts live in memory, so every move here is an in-app navigation.
  const page = await as(users.alice, chatPath(users.bob.pubkey))
  const editor = composer(page)
  const rooms = page.locator(".secondary-nav")

  await composerEnabled(page)

  await editor.click()
  await editor.pressSequentially("still thinking about this")

  await page.locator('.primary-nav [data-tip="space"]').click()
  await rooms.getByRole("link", {name: "General"}).click()

  await expect(timeline(page).getByText("morning all")).toBeVisible()
  await expect(editor).toHaveValue("")

  await editor.click()
  await editor.pressSequentially("half a thought")

  await rooms.getByRole("link", {name: "Random"}).click()

  await expect(editor).toHaveValue("")

  await rooms.getByRole("link", {name: "General"}).click()

  await expect(editor).toHaveValue("half a thought")

  await page.locator('.primary-nav [data-tip="Messages"]').click()

  await expect(editor).toHaveValue("still thinking about this")

  await page.locator('.primary-nav [data-tip="space"]').click()
  await rooms.getByRole("link", {name: "General"}).click()

  await expect(editor).toHaveValue("half a thought")

  // The composer is remounted around a restored draft, so put the caret in it before sending.
  await editor.click()
  await editor.press("Enter")

  await expect(timeline(page).getByText("half a thought")).toBeVisible()
  await expect(editor).toHaveValue("")

  await rooms.getByRole("link", {name: "Random"}).click()
  await rooms.getByRole("link", {name: "General"}).click()

  await expect(editor).toHaveValue("")
})

test("US-059 cancel a reply or an edit in progress", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Roberts"})
    space.relayList(user.bob)
    space.message(user.bob, "general", "morning all", at(2, HOUR))
  })

  const page = await as(users.alice, roomPath(scenario.space("space").url, "general"))
  const editor = composer(page)
  const replyBanner = banner(page, "Replying to @Bob Roberts")
  const editBanner = banner(page, "Editing message")

  await expect(timeline(page).getByText("morning all")).toBeVisible()

  // Only a message alice sent herself in the last five minutes offers an edit, so she sends one.
  await editor.click()
  await editor.pressSequentially("my first message")
  await editor.press("Enter")

  await expect(timeline(page).getByText("my first message")).toBeVisible()

  await editor.pressSequentially("half-written thought")

  await messageActions(page, "morning all").nth(2).click()

  await expect(replyBanner).toContainText("morning all")

  await editor.press("Escape")

  await expect(replyBanner).toHaveCount(0)
  await expect(editor).toHaveValue("half-written thought")

  await messageActions(page, "morning all").nth(2).click()

  await expect(replyBanner).toBeVisible()

  await replyBanner.getByRole("button").click()

  await expect(replyBanner).toHaveCount(0)
  await expect(editor).toHaveValue("half-written thought")

  await messageActions(page, "my first message").nth(3).click()

  await expect(editBanner).toBeVisible()
  await expect(editor).toHaveValue("my first message")

  await editor.press("Escape")

  await expect(editBanner).toHaveCount(0)
  await expect(editor).toHaveValue("half-written thought")

  await messageActions(page, "my first message").nth(3).click()

  await expect(editBanner).toBeVisible()

  await editBanner.getByRole("button").click()

  await expect(editBanner).toHaveCount(0)
  await expect(editor).toHaveValue("half-written thought")
})

const dictateButton = (page: Page) => page.getByRole("button", {name: "Start dictation"})

const clearComposer = async (page: Page) => {
  const editor = composer(page)

  await editor.click()
  await editor.press("ControlOrMeta+a")
  await editor.press("Backspace")
  await expect(editor).toHaveValue("")
}

// The fake microphone beeps twice a second, so a shorter take records only silence.
const record = async (page: Page) => {
  const recorder = dialog(page, "Record a message")

  // An empty composer is what renders the dictate button, so a leftover draft leaves nothing to click.
  await expect(composer(page)).toHaveValue("")

  await dictateButton(page).click()
  // The dialog this one replaces is still animating out, so wait for it to be the only one.
  await expect(recorder).toHaveCount(1)
  await expect(recorder.getByText("0:01")).toBeVisible()

  return recorder
}

// A transcription that came back with nothing hands the recording back to the recorder.
const retryTranscribe = async (page: Page) => {
  const recorder = dialog(page, "Record a message")

  await expect(recorder).toHaveCount(1)
  await expect(recorder.locator("audio")).toBeVisible()
  await recorder.getByRole("button", {name: "Transcribe"}).click()
  await expect(composer(page)).toHaveValue(/the tide turns at six/)

  // The recorder is still animating out over the composer, so wait for it to go before touching it.
  await expect(recorder).toHaveCount(0)
  await clearComposer(page)
}

test("US-125 dictate a message", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.room("lounge", {name: "Lounge"})
    space.join(user.alice, "general")
    space.join(user.alice, "lounge")
    space.join(user.bob, "general")
  })

  const {url} = scenario.space("space")
  const alice = await as(users.alice, roomPath(url, "general"))
  const transcription = await mockTranscriptions(alice.context(), "the tide turns at six")

  // Recording asks for nothing. The first transcript offers the speech model, since no provider is set up.
  const recorder = await record(alice)

  await recorder.getByRole("button", {name: "Transcribe"}).click()

  const offer = dialog(alice, "Download a speech model?")
  const enable = dialog(alice, "Enable voice input?")

  // Nothing would leave the device yet, so the offer comes without a warning, over the recorder.
  await expect(offer).toHaveCount(1)
  await expect(recorder).toHaveCount(1)
  await offer.getByRole("button", {name: "Use an online service instead"}).click()

  // Turning the model down swaps the offer for the speech service prompt, still over the recorder.
  await expect(offer).toHaveCount(0)
  await expect(enable).toHaveCount(1)
  await expect(recorder).toHaveCount(1)

  // Leaving the prompt hands the recording back to the recorder, still playable.
  await enable.getByRole("button", {name: "Go back"}).click()

  await expect(enable).toHaveCount(0)
  await expect(recorder.locator("audio")).toBeVisible()
  await recorder.getByRole("button", {name: "Transcribe"}).click()
  await offer.getByRole("button", {name: "Use an online service instead"}).click()

  await enable.getByLabel("Speech service").selectOption({label: "OpenRouter"})
  await enable.getByLabel("API key").fill("sk-or-test")
  await enable.getByRole("button", {name: "Enable voice input"}).click()

  await expect(alice.getByRole("alert")).toContainText("Voice input is ready to use!")

  // With a service saved the recording would go to OpenRouter, so it warns before sending it.
  const warning = dialog(alice, "Send recordings to OpenRouter?")

  await expect(warning).toHaveCount(1)
  await expect(recorder).toHaveCount(1)
  await warning.getByRole("button", {name: "Continue"}).click()

  // The recording is still waiting behind those prompts, so continuing spends it.
  await expect(composer(alice)).toHaveValue(/the tide turns at six/)

  // A service can pick its decoder off the extension, so the upload has to name the format.
  expect(transcription.uploads).toEqual([expect.stringMatching(/^dictation\.\w+$/)])

  await composer(alice).press("Enter")

  await expect(timeline(alice)).toContainText("the tide turns at six")

  // A transcription that fails says so and hands the recording back to the recorder.
  transcription.failNext("The model is overloaded")

  await (await record(alice)).getByRole("button", {name: "Transcribe"}).click()

  await expect(alice.getByRole("alert")).toContainText("The model is overloaded")
  await retryTranscribe(alice)

  // An empty transcript is silence rather than a failure, and the recording survives it too.
  transcription.setTranscript(" ")

  await (await record(alice)).getByRole("button", {name: "Transcribe"}).click()

  await expect(alice.getByRole("alert")).toContainText("No speech was detected")

  transcription.setTranscript("the tide turns at six")

  await retryTranscribe(alice)

  // A transcription that is still out holds the recorder open, with its own button busy.
  transcription.hold()

  const transcribing = await record(alice)
  const transcribeButton = transcribing.getByRole("button", {name: "Transcribe"})

  await transcribeButton.click()

  await expect(transcribeButton.locator(".spinner")).toBeVisible()
  await expect(transcribeButton).toBeDisabled()
  await expect(dictateButton(alice).locator(".spinner")).toHaveCount(0)

  // Leaving the recorder keeps the transcription, so the recording is not thrown away with it.
  await transcribing.getByRole("button", {name: "Close dialog"}).click()

  await expect(transcribing).toHaveCount(0)

  // A transcription outlives the composer that asked for it, and waits for whichever comes next.
  await roomLink(alice, "Lounge").click()

  await expect(composer(alice)).toBeVisible()

  await roomLink(alice, "General").click()

  // The composer it comes back to shows the wait the recorder was showing.
  await expect(dictateButton(alice).locator(".spinner")).toBeVisible()

  transcription.release()

  await expect(composer(alice)).toHaveValue(/the tide turns at six/)
})

test("US-126 send a voice note", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    for (const person of [user.alice, user.bob]) {
      space.join(person)
      space.profile(person, {name: person.name})
      space.relayList(person)
      space.messagingRelayList(person)
    }
  })

  const alice = await as(users.alice, chatPath(users.bob.pubkey))
  const bob = await as(users.bob, chatPath(users.alice.pubkey))
  const blossom = await mockBlossom(alice.context(), {server: DEFAULT_BLOSSOM_ORIGIN})

  await blossom.install(bob.context())
  await composerEnabled(alice)

  const recorder = await record(alice)

  await recorder.getByRole("button", {name: "Send voice note"}).click()

  await expect(recorder).toHaveCount(0)
  await expect(composer(alice)).toHaveValue(/dictation\.\w+/)
  await expect(sendButton(alice)).toBeEnabled()

  await composer(alice).press("Enter")

  // A conversation's audio is uploaded encrypted, and the recipient's player decrypts it unasked.
  await expect(bob.locator('.conversation-bubble audio[src^="blob:"]')).toBeVisible()
})
