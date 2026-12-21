import type {Locator, Page} from "@playwright/test"
import {DAY, HOUR, MINUTE, spec} from "@welshman/lib"
import {DIRECT_MESSAGE, tagSpec, tagValue} from "@welshman/util"
import {FollowList, MessagingRelayList, MuteList} from "@welshman/domain"
import {
  bubble,
  chatItems,
  chatList,
  chatPath,
  composer,
  composerDisabled,
  composerEnabled,
  dialog,
  expect,
  makeTestUser,
  mockSpeech,
  mutedChatBell,
  pageBar,
  pathPattern,
  profilePath,
  readCachedEvents,
  send,
  settingToggle,
  test,
  toast,
  users,
} from "../harness"
import type {SeededRumor, SeededSpace, TestUser} from "../harness"

// A person here is a membership, a profile and a relay list, since everything resolves through one.
const seedPerson = (space: SeededSpace, user: TestUser, name: string, ...rooms: string[]) => {
  space.join(user, ...rooms)
  space.profile(user, {name})
  space.relayList(user)
}

const chatFilter = (page: Page) => page.locator(".secondary-nav input[type='text']")

// The chat list renders twice, once per breakpoint, so this scopes the tab to the sidebar.
const chatTab = (page: Page, name: string) =>
  page.locator(".secondary-nav").getByRole("button", {name})

// ConversationItem's unread mark is a bare dot with no text of its own.
const unreadDots = (scope: Locator) => scope.locator(".rounded-full.bg-primary")

// The reply preview is a bordered strip above the composer.
const composePreview = (page: Page) => page.locator(".room__compose .border-l-2")

// The same words are sent more than once in these stories, so only the id says which bubble is which.
const message = (page: Page, id: string) => page.locator(`[data-event="${id}"]`)

const enablePrompt = (page: Page) => page.getByRole("heading", {name: "Enable direct messaging?"})

// The composer stays disabled until every recipient's messaging relays have been read.
const sendDm = async (page: Page, content: string) => {
  await composerEnabled(page)
  await send(page, content)
}

// A suggestion carries the pubkey it selects as its label, so the pubkey identifies the row.
const startConversation = async (page: Page, people: {term: string; user: TestUser}[]) => {
  await page.getByRole("button", {name: "Start New Conversation"}).click()

  await expect(page.getByRole("heading", {name: "Start a Conversation"})).toBeVisible()

  for (const {term, user} of people) {
    const suggestion = page.locator(`.suggestions__item[aria-label="${user.pubkey}"]`)

    // The suggestion list is rebuilt off the term changing, so a term arriving at once is matched once.
    await page
      .getByPlaceholder("Search for profiles or paste a pubkey...")
      .pressSequentially(term, {delay: 150})

    // A dialog is page state plus an in-memory record, so a reload takes it with the document.
    await expect(dialog(page, "Start a Conversation")).toBeVisible()
    await expect(suggestion).toContainText(term)

    await suggestion.click()
  }

  await page.getByRole("button", {name: "Create Conversation"}).click()
}

// A message's actions are a hover popover on a pointer device and named buttons on a touch one.
const openMessageMenu = (page: Page, id: string) =>
  message(page, id).locator(".conversation-bubble > .text-sm").click()

test("US-029 start a one-on-one chat", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    seedPerson(space, user.carol, "Carol Cutter")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)
    space.follows(user.alice, [user.bob, user.carol])

    // A conversation the three of them are already in, which puts bob's profile in her client.
    space.dm(user.carol, [user.alice, user.bob], "welcome aboard, both of you", at(3, HOUR))
  })

  const page = await as(users.alice, "/chat")

  // A group conversation's item in the list names only the first of its participants.
  await chatItems(page).filter({hasText: "welcome aboard"}).click()

  await expect(pageBar(page)).toContainText("Bob Barnacle")

  await startConversation(page, [{term: "Barnacle", user: users.bob}])

  await expect(page).toHaveURL(pathPattern(chatPath(users.bob.pubkey)))

  await sendDm(page, "hi bob")

  await expect(bubble(page, "hi bob")).toBeVisible()
  await expect(chatItems(page).filter({hasText: "hi bob"})).toContainText("Bob Barnacle")
})

test("US-030 start a group chat", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    seedPerson(space, user.carol, "Carol Cutter")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)
    space.messagingRelayList(user.carol)
    space.follows(user.alice, [user.bob, user.carol])

    // One conversation with each of them, so both profiles are in her client before she searches.
    space.dm(user.bob, [user.alice], "just us two", at(4, HOUR))
    space.dm(user.carol, [user.alice], "hello from carol", at(3, HOUR))
  })

  const page = await as(users.alice, "/chat")

  // Their names rather than their npubs is the client saying it has both profiles.
  await expect(chatItems(page).filter({hasText: "just us two"})).toContainText("Bob Barnacle")
  await expect(chatItems(page).filter({hasText: "hello from carol"})).toContainText("Carol Cutter")

  await startConversation(page, [
    {term: "Barnacle", user: users.bob},
    {term: "Cutter", user: users.carol},
  ])

  // One conversation holding both of them, rather than one apiece
  await expect(page).toHaveURL(pathPattern(chatPath(users.bob.pubkey, users.carol.pubkey)))
  await composerEnabled(page)

  // Labeled with both of them rather than with one
  await expect(pageBar(page)).toContainText("Bob Barnacle")
  await expect(pageBar(page)).toContainText("Carol Cutter")
})

test("US-031 direct messaging has to be switched on", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    // Neither of them has ever published a kind-10050, which is what messaging being off is.
    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")

    // His follow is what puts her message under his Conversations rather than his Requests.
    space.follows(user.bob, [user.alice])
  })

  const alice = await as(users.alice, profilePath(users.bob.pubkey))

  await alice.getByRole("button", {name: "Message", exact: true}).click()

  // The prompt stands where the conversation she asked for would have been
  await expect(enablePrompt(alice)).toBeVisible()

  await alice.getByRole("button", {name: "Enable direct messaging"}).click()

  // Turning it on carries her on into the conversation she started
  await expect(enablePrompt(alice)).toHaveCount(0)
  await expect(alice).toHaveURL(pathPattern(chatPath(users.bob.pubkey)))

  // Bob has never enabled it, so his end of the conversation is a dead end
  await composerDisabled(alice)

  const bob = await as(users.bob, "/")

  await bob.locator('.primary-nav [data-tip="Messages"]').click()

  await expect(enablePrompt(bob)).toBeVisible()

  await bob.getByRole("button", {name: "Enable direct messaging"}).click()

  // His list is the app's evidence that his kind-10050 has been published
  await expect(bob).toHaveURL(/\/chat$/)
  await expect(bob.getByRole("button", {name: "Start New Conversation"})).toBeVisible()

  // She reopens the conversation the way she opened it the first time
  await pageBar(alice).getByRole("button", {name: "Bob Barnacle"}).click()
  await alice.getByRole("button", {name: "View Full Profile"}).click()

  await expect(alice).toHaveURL(pathPattern(profilePath(users.bob.pubkey)))

  await alice.getByRole("button", {name: "Message", exact: true}).click()

  // The prompt is behind her for good, and his end of it works now
  await expect(alice).toHaveURL(pathPattern(chatPath(users.bob.pubkey)))

  await sendDm(alice, "finally")

  await expect(bubble(alice, "finally")).toBeVisible()
  await expect(chatItems(bob).filter({hasText: "finally"})).toBeVisible()
})

test("US-033 browse and search your conversations", async ({seed, as}) => {
  const dave = makeTestUser("dave")

  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    seedPerson(space, user.carol, "Carol Cutter")
    seedPerson(space, dave, "Dave Davits")
    space.messagingRelayList(user.alice)
    space.follows(user.alice, [user.bob, user.carol, dave])

    space.dm(dave, [user.alice], "see you at the meetup", at(2, DAY))
    space.dm(user.carol, [user.alice], "thanks for the link", at(3, HOUR))
    space.dm(user.bob, [user.alice], "lunch tomorrow?", at(30, MINUTE))
  })

  const page = await as(users.alice, "/chat")

  await expect(chatItems(page)).toHaveCount(3)

  // Most recently active first
  await expect(chatItems(page).nth(0)).toContainText("lunch tomorrow?")
  await expect(chatItems(page).nth(2)).toContainText("see you at the meetup")

  await chatFilter(page).fill("Bob Barnacle")

  await expect(chatItems(page)).toHaveCount(1)
  await expect(chatItems(page).nth(0)).toContainText("Bob Barnacle")
})

test("US-034 track and clear unread conversations", async ({seed, as}) => {
  const dave = makeTestUser("dave")

  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    seedPerson(space, user.carol, "Carol Cutter")
    seedPerson(space, dave, "Dave Davits")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)
    space.follows(user.alice, [user.bob, user.carol, dave])

    space.dm(user.carol, [user.alice], "did you see this?", at(3, HOUR))
    space.dm(dave, [user.alice], "ping from dave", at(2, HOUR))
  })

  const alice = await as(users.alice, "/chat")
  const bobChat = chatItems(alice).filter({hasText: "Bob Barnacle"})
  const carolChat = chatItems(alice).filter({hasText: "Carol Cutter"})
  const daveChat = chatItems(alice).filter({hasText: "Dave Davits"})

  await expect(chatItems(alice)).toHaveCount(2)
  await expect(unreadDots(carolChat)).toBeVisible()
  await expect(unreadDots(daveChat)).toBeVisible()

  // Bob writes while she is looking at the list rather than at his conversation
  const bob = await as(users.bob, chatPath(users.alice.pubkey))

  await sendDm(bob, "are you free later?")

  await expect(bobChat).toBeVisible()
  await expect(unreadDots(bobChat)).toBeVisible()

  // Reading it and moving on clears it
  await bobChat.click()

  await expect(bubble(alice, "are you free later?")).toBeVisible()

  await carolChat.click()

  await expect(bubble(alice, "did you see this?")).toBeVisible()
  await expect(unreadDots(bobChat)).toHaveCount(0)

  // Mark all read clears what is left of them in one go
  await alice.locator(".secondary-nav").getByRole("button", {name: "Chat options"}).click()
  await alice.getByRole("button", {name: "Mark all read"}).click()

  await expect(unreadDots(chatList(alice))).toHaveCount(0)

  // ...and they are still clear when she comes back
  await alice.locator('.primary-nav [data-tip="Settings"]').click()

  await expect(alice).toHaveURL(pathPattern("/settings/profile"))

  await alice.locator('.primary-nav [data-tip="Messages"]').click()

  await expect(chatItems(alice)).toHaveCount(3)
  await expect(unreadDots(chatList(alice))).toHaveCount(0)
})

test("US-035 reply to, edit, and react to a direct message", async ({seed, as}) => {
  let his!: SeededRumor

  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)

    his = space.dm(user.bob, [user.alice], "did you see the thing?", at(20, MINUTE))
  })

  // A touch context, which puts a message's actions behind named buttons rather than a hover popover.
  const alice = await as(users.alice, chatPath(users.bob.pubkey), {context: {hasTouch: true}})
  const bob = await as(users.bob, chatPath(users.alice.pubkey))

  await expect(message(alice, his.id)).toBeVisible()

  await openMessageMenu(alice, his.id)
  await alice.getByRole("button", {name: "Reply"}).click()

  await expect(composePreview(alice)).toContainText("Replying to @Bob Barnacle")

  await sendDm(alice, "yes I did")

  // The reply that gets sent quotes what it answers
  await expect(bubble(alice, "yes I did")).toContainText("did you see the thing?")
  await expect(bubble(bob, "yes I did")).toContainText("did you see the thing?")

  const parents = async (content: string) => {
    const events = await readCachedEvents(alice, users.alice.pubkey)

    return events
      .filter(spec({kind: DIRECT_MESSAGE, content}))
      .map(event => tagValue(tagSpec("e"), event.tags))
  }

  // The parent is the e tag alone, so the content is just the reply.
  await expect.poll(() => parents("yes I did")).toEqual([his.id])

  // Edit sits behind the menu's disclosure, and tapping the text misses the quote above it.
  await bubble(alice, "yes I did").getByText("yes I did").click()
  await alice.getByRole("button", {name: "More Options"}).click()
  await alice.getByRole("button", {name: "Edit Message"}).click()

  await expect(composer(alice)).toHaveValue(/yes I did/)

  await composer(alice).press("ControlOrMeta+a")
  await sendDm(alice, "saw it twice")

  await expect(bubble(bob, "saw it twice")).toContainText("did you see the thing?")
  await expect(bob.locator(".conversation-bubble").filter({hasText: "yes I did"})).toHaveCount(0)
  await expect.poll(() => parents("saw it twice")).toEqual([his.id])

  // React, then take it back, on both sides of the conversation
  await openMessageMenu(alice, his.id)
  await alice.getByRole("button", {name: "React"}).click()

  const picker = alice.locator("emoji-picker").filter({visible: true})

  // A result's label joins the emoji, its annotation and every shortcode.
  await picker.locator("input.search").fill("party popper")
  await picker.getByRole("option", {name: /party popper/}).click()

  await expect(message(alice, his.id)).toContainText("🎉")
  await expect(message(bob, his.id)).toContainText("🎉")

  await message(alice, his.id).getByRole("button", {name: "🎉"}).click()

  await expect(message(bob, his.id)).not.toContainText("🎉")
})

test("US-128 keep messages from strangers out of your conversations", async ({seed, as}) => {
  const dave = makeTestUser("dave")
  const eve = makeTestUser("eve")

  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")
    const inbox = relay("other")

    // Carol shares a space with her and nothing more, which doesn't count as knowing her.
    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    seedPerson(space, user.carol, "Carol Cutter")
    space.messagingRelayList(user.bob)
    space.messagingRelayList(user.carol)
    space.event(user.alice, () =>
      space.kind(FollowList).writer().follow(user.bob.pubkey).renderTemplate(),
    )

    // The inbox takes events only from its members, and each of them sends a wrap there.
    space.messagingRelayList(user.alice, [space.url, inbox.url])
    inbox.member(user.alice)
    inbox.member(dave)
    inbox.member(eve)

    space.dm(user.bob, [user.alice], "lunch tomorrow?", at(30, MINUTE))
    space.dm(user.carol, [user.alice], "the hull is patched", at(1, HOUR))
    inbox.dm(dave, [user.alice], "you have won a prize", at(2, HOUR))

    // Eve is as much a stranger as Dave, and answering her is the whole difference between them.
    inbox.dm(eve, [user.alice], "are you the alice from the boatyard?", at(4, HOUR))
    inbox.dm(user.alice, [eve], "I am, who is this?", at(3, HOUR))
  })

  // The socket a client opens before it knows what a relay is for never identifies itself to it.
  const page = await as(users.alice, "/chat", {
    env: {VITE_INDEXER_RELAYS: scenario.space("space").url},
  })

  await expect(chatItems(page)).toHaveCount(2)
  await expect(chatItems(page).filter({hasText: "lunch tomorrow?"})).toBeVisible()
  await expect(chatItems(page).filter({hasText: "I am, who is this?"})).toBeVisible()

  await chatTab(page, "Requests").click()

  const fromDave = chatItems(page).filter({hasText: "you have won a prize"})

  await expect(chatItems(page)).toHaveCount(2)
  await expect(chatItems(page).filter({hasText: "the hull is patched"})).toBeVisible()
  await expect(fromDave).toBeVisible()

  // A request is a chat like any other, so it opens and reads as one.
  await fromDave.click()

  await expect(bubble(page, "you have won a prize")).toBeVisible()
})

test("US-108 read messages from a relay you only use for messages", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")
    const inbox = relay("other")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    space.messagingRelayList(user.bob)
    space.follows(user.alice, [user.bob])

    // Her messaging relay list is the one thing that vouches for her, and the relay serves her nothing until it does.
    inbox.member(user.alice)

    // This relay authorizes a wrap by the member its p tag names, so bob has to be one too.
    inbox.member(user.bob)

    // Tagged verbatim rather than through setUrls, which normalizes on the way in.
    space.event(user.alice, () =>
      space
        .kind(MessagingRelayList)
        .writer()
        .addTags(["relay", inbox.url.replace(/\/$/, "")])
        .renderTemplate(),
    )

    inbox.dm(user.bob, [user.alice], "over on your inbox relay", at(2, HOUR))
  })

  // Only her space indexes, so the inbox relay is dialled for her messages and nothing else.
  const page = await as(users.alice, "/chat", {
    env: {VITE_INDEXER_RELAYS: scenario.space("space").url},
  })

  const conversation = chatItems(page).filter({hasText: "over on your inbox relay"})

  await expect(conversation).toContainText("Bob Barnacle")

  await conversation.click()

  await expect(pageBar(page)).toContainText("Bob Barnacle")
  await expect(bubble(page, "over on your inbox relay")).toBeVisible()
})

const messageSettings = (page: Page) => dialog(page, "Message settings")

const openMessageSettings = async (page: Page) => {
  await page.locator(".secondary-nav").getByRole("button", {name: "Chat options"}).click()
  await page.getByRole("button", {name: "Settings", exact: true}).click()

  await expect(messageSettings(page)).toBeVisible()
}

// The dialog closes once a relay has taken the settings, which is when the lists move.
const saveMessageSettings = async (page: Page) => {
  await messageSettings(page).getByRole("button", {name: "Save"}).click()

  await expect(messageSettings(page)).toHaveCount(0)
}

test("US-181 mute a conversation on one device and unmute it on another", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)
    space.follows(user.alice, [user.bob])

    space.dm(user.bob, [user.alice], "the tide is turning", at(30, MINUTE))
  })

  const phone = await as(users.alice, "/chat")
  const bobChat = chatItems(phone).filter({hasText: "Bob Barnacle"})

  await expect(unreadDots(bobChat)).toBeVisible()
  await expect(phone).toHaveTitle(/^\(1\) /)

  const desktop = await as(users.alice, chatPath(users.bob.pubkey))

  await pageBar(desktop).getByRole("button", {name: "Conversation options"}).click()
  await desktop.getByRole("button", {name: "Mute conversation"}).click()

  await expect(mutedChatBell(chatItems(desktop).filter({hasText: "Bob Barnacle"}))).toBeVisible()

  // Settings are read as the app starts, so the phone hears of the mute the next time it opens.
  await phone.reload()

  // The message is still unread, and muting is what takes its dot off the list and the title
  await expect(mutedChatBell(bobChat)).toBeVisible()
  await expect(unreadDots(bobChat)).toHaveCount(0)
  await expect(phone).not.toHaveTitle(/^\(\d+\) /)

  await openMessageSettings(phone)

  const settings = messageSettings(phone)

  await expect(settings).toContainText("Bob Barnacle")

  await settings.getByRole("button", {name: "Unmute"}).click()

  await expect(settings).toContainText("You haven't muted any conversations.")

  // Leaving without saving keeps the mute
  await settings.getByRole("button", {name: "Go back"}).click()

  await expect(settings).toHaveCount(0)
  await expect(mutedChatBell(bobChat)).toBeVisible()

  await openMessageSettings(phone)
  await settings.getByRole("button", {name: "Unmute"}).click()
  await saveMessageSettings(phone)

  // The message she never read is unread again
  await expect(mutedChatBell(bobChat)).toHaveCount(0)
  await expect(unreadDots(bobChat)).toBeVisible()
  await expect(phone).toHaveTitle(/^\(1\) /)
})

test("US-182 keep messages from someone you muted in Requests", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    seedPerson(space, user.carol, "Carol Cutter")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)
    space.messagingRelayList(user.carol)

    // She follows carol and has written to her, either of which would let carol in, and mutes her anyway.
    space.follows(user.alice, [user.bob, user.carol])
    space.event(user.alice, () =>
      space.kind(MuteList).writer().mutePublicly(user.carol.pubkey).renderTemplate(),
    )

    space.dm(user.bob, [user.alice], "lunch tomorrow?", at(4, HOUR))
    space.dm(user.carol, [user.alice], "it's carol, from the boatyard", at(3, HOUR))
    space.dm(user.alice, [user.carol], "oh hi carol", at(2, HOUR))
    space.dm(user.bob, [user.alice, user.carol], "all three of us on the boat?", at(1, HOUR))
  })

  const page = await as(users.alice, "/chat")
  const conversations = chatTab(page, "Conversations")
  const requests = chatTab(page, "Requests")
  const withCarol = chatItems(page).filter({hasText: "oh hi carol"})

  await expect(chatItems(page).filter({hasText: "lunch tomorrow?"})).toBeVisible()
  await expect(conversations).toHaveAccessibleName("Conversations 1")
  await expect(requests).toHaveAccessibleName("Requests 2")

  // A group with her in it is held back too, since every other member has to be let in
  await requests.click()

  await expect(withCarol).toBeVisible()
  await expect(chatItems(page).filter({hasText: "all three of us on the boat?"})).toBeVisible()

  await withCarol.click()
  await pageBar(page).getByRole("button", {name: "Carol Cutter"}).click()
  await dialog(page, "Profile details").getByRole("button", {name: "Profile actions"}).click()
  await page.getByRole("button", {name: "Unmute User"}).click()

  await expect(toast(page)).toContainText("You are no longer muting this person.")

  // Unmuted, both conversations go back to where the other rules put them
  await expect(requests).toHaveAccessibleName("Requests 0")
  await expect(conversations).toHaveAccessibleName("Conversations 3")
})

test("US-183 choose which rules let a conversation out of Requests", async ({seed, as}) => {
  const dave = makeTestUser("dave")
  const eve = makeTestUser("eve")
  const frank = makeTestUser("frank")
  const grace = makeTestUser("grace")
  const henry = makeTestUser("henry")
  const outboard = "selling a spare outboard"

  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    seedPerson(space, user.carol, "Carol Cutter")
    seedPerson(space, dave, "Dave Davits")
    seedPerson(space, eve, "Eve Eddy")
    seedPerson(space, frank, "Frank Fender")
    seedPerson(space, grace, "Grace Gunwale")
    seedPerson(space, henry, "Henry Hawser")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(frank)

    // Three of her follows follow carol, which is what the web of trust asks for by default.
    space.follows(user.alice, [user.bob, dave, eve])
    space.follows(user.bob, [user.carol])
    space.follows(dave, [user.carol])
    space.follows(eve, [user.carol])

    space.dm(user.bob, [user.alice], "lunch tomorrow?", at(5, HOUR))
    space.dm(user.carol, [user.alice], "we met at the regatta", at(4, HOUR))
    space.dm(grace, [user.alice], "is the mooring still free?", at(3, HOUR))
    space.dm(user.alice, [grace], "it is, come by", at(2, HOUR))
    space.dm(user.alice, [henry], "your dinghy is on my mooring", at(1, HOUR))
  })

  // Frank is a stranger to her, and the proof of work the app puts on every message is what lets him in.
  const fromFrank = await as(frank, chatPath(users.alice.pubkey))

  await sendDm(fromFrank, outboard)

  await expect(bubble(fromFrank, outboard)).toBeVisible()

  const page = await as(users.alice, "/chat")
  const conversations = chatTab(page, "Conversations")
  const requests = chatTab(page, "Requests")
  const row = (text: string) => chatItems(page).filter({hasText: text})

  // A follow, a follow of three follows, proof of work, a reply and a conversation she started
  await expect(conversations).toHaveAccessibleName("Conversations 5")
  await expect(requests).toHaveAccessibleName("Requests 0")

  await openMessageSettings(page)
  await messageSettings(page).getByLabel("Web of trust threshold").fill("4")

  await expect(messageSettings(page)).toContainText("followed by at least 4 people you follow")

  await saveMessageSettings(page)

  await expect(requests).toHaveAccessibleName("Requests 1")
  await expect(row("we met at the regatta")).toHaveCount(0)

  await openMessageSettings(page)
  await settingToggle(page, "Proof of work").uncheck()
  await saveMessageSettings(page)

  await expect(requests).toHaveAccessibleName("Requests 2")
  await expect(row(outboard)).toHaveCount(0)

  await openMessageSettings(page)
  await settingToggle(page, "People I've replied to").uncheck()
  await saveMessageSettings(page)

  // Only the person she follows is left, which is the one rule still on
  await expect(conversations).toHaveAccessibleName("Conversations 1")
  await expect(row("lunch tomorrow?")).toBeVisible()

  await requests.click()

  await expect(chatItems(page)).toHaveCount(4)
  await expect(row("it is, come by")).toBeVisible()
  await expect(row("your dinghy is on my mooring")).toBeVisible()
})

test("US-184 read a message out loud from the phone's message sheet", async ({seed, as}) => {
  // DM-2: the sheet's history.back() lands after the prompt's pushState and closes the prompt too
  test.fail()

  const words = "the harbour closes at dusk tonight"

  let his!: SeededRumor

  await seed(({relay, user, at}) => {
    const space = relay("space")

    seedPerson(space, user.alice, "Alice Anchor")
    seedPerson(space, user.bob, "Bob Barnacle")
    space.messagingRelayList(user.alice)
    space.messagingRelayList(user.bob)
    space.follows(user.alice, [user.bob])

    his = space.dm(user.bob, [user.alice], words, at(20, MINUTE))
  })

  // A touch context, so a message's actions are the sheet rather than the hover popover.
  const alice = await as(users.alice, chatPath(users.bob.pubkey), {context: {hasTouch: true}})
  const tts = await mockSpeech(alice.context())

  await expect(message(alice, his.id)).toBeVisible()

  await openMessageMenu(alice, his.id)

  const sheet = dialog(alice, "Message actions")

  await sheet.getByRole("button", {name: "More Options"}).click()
  await sheet.getByRole("button", {name: "Read Out Loud"}).click()

  // No service is set up yet, so reading asks for one.
  const enable = dialog(alice, "Enable read out loud?")

  // The sheet goes back through history as the prompt opens, so the prompt has to outlast that back.
  await expect(sheet).toHaveCount(0)
  await alice.waitForTimeout(1000)
  await expect(enable).toBeVisible({timeout: 5_000})

  await enable.getByLabel("Speech service").selectOption({label: "OpenRouter"})
  await enable.getByLabel("API key").fill("sk-or-test")
  await enable.getByRole("button", {name: "Enable read out loud"}).click()

  // The text would go to the service just chosen, so the app names it before sending anything.
  const warning = dialog(alice, "Send messages to OpenRouter?")

  await expect(warning).toBeVisible()
  expect(tts.spoken).toEqual([])
  await warning.getByRole("button", {name: "Continue"}).click()

  await expect.poll(() => tts.spoken).toEqual([expect.stringContaining(words)])
})
