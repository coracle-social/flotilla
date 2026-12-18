import {naddrEncode, neventEncode, npubEncode} from "nostr-tools/nip19"
import {HOUR, MINUTE, now, sortBy} from "@welshman/lib"
import {
  APP_DATA,
  LONG_FORM,
  MESSAGE,
  REACTION,
  displayRelayUrl,
  makeEvent,
  tagSpec,
  tagValue,
} from "@welshman/util"
import {Article, FollowList, Note, Reaction, Thread} from "@welshman/domain"
import {isRelayEvent} from "@welshman/net"
import type {Locator, Page} from "@playwright/test"
import {
  bubble,
  chatItems,
  chatPath,
  composer,
  composerEnabled,
  dialog,
  expect,
  getPublishedEvents,
  getTranscript,
  homeFeed,
  homeFeedFilter,
  makeTestUser,
  message,
  messageActions,
  mutedChatBell,
  noteEditor,
  openNetworkTab,
  openRoomDetail,
  pageBar,
  pathPattern,
  refuseWrites,
  roomLink,
  relayCard,
  roomPath,
  send,
  settingRow,
  spacePath,
  test,
  toast,
  topDialog,
  users,
} from "../harness"
import type {SeededEvent, SeededSpace, TestUser} from "../harness"

// The primary nav draws its dot in utilities and the space menu's rooms carry secondary-nav__dot.
const unreadDot = (scope: Locator) =>
  scope.locator("div.h-2.w-2.rounded-full.bg-primary, div.secondary-nav__dot")

// An icon is a css mask built from a data url, so a room only renders this one when it's quieter by its own setting.
const mutedRoomBell = (room: Locator) => room.locator("div.ml-auto.opacity-50")

// The only other absolutely-positioned dot in that button is the admin action-items one, at opacity-0.
const mutedSpaceBell = (header: Locator) => header.locator("div.opacity-50")

// The name comes from nip-11; until that document lands the tooltip is the relay's host instead.
const spaceNavItem = (page: Page, name: string) =>
  page.locator(`.primary-nav [data-tip^="${name}"]`)

// The space menu's header, the one button in the secondary nav carrying the relay's address.
const spaceMenu = (page: Page, url: string) =>
  page.locator(".secondary-nav").getByRole("button", {name: pathPattern(displayRelayUrl(url))})

// The menu closes on the next mouseup, which a click with no gap between press and release reaches.
const openSpaceMenu = (menu: Locator) => menu.click({delay: 200})

// Interactions folds what the follows answered into the same stream, so its label carries the notes
// it counts and it is matched by its label alone.
const engagedButton = (feed: Locator) => feed.getByRole("button", {name: /^Interactions/})
const openEngaged = (feed: Locator) => engagedButton(feed).click()

// Every story here depends on the message having landed, so posting is finished once it renders.
const post = async (page: Page, content: string) => {
  await send(page, content)
  await expect(message(page, content)).toBeVisible()
}

// RoomItem's hover actions are icons with no accessible names, in a fixed order: zap, emoji, reply, edit, menu.
const replyToMessage = (page: Page, text: string) => messageActions(page, text).nth(2).click()

// Chromium's own notifications are invisible to a test, and a tab playwright drives is never hidden.
// The harness blocks service workers, so the app falls back to the constructor this replaces.
const captureNotifications = async (page: Page) => {
  const notifications: {title: string; body: string}[] = []

  await page.exposeFunction("onTestNotification", (title: string, body: string) => {
    notifications.push({title, body})
  })

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {get: () => true})
    Object.defineProperty(document, "visibilityState", {get: () => "hidden"})

    window.Notification = class {
      static permission = "granted"

      constructor(title: string, options: NotificationOptions = {}) {
        const record = window as unknown as {
          onTestNotification: (title: string, body: string) => void
        }

        record.onTestNotification(title, options.body || "")
      }

      close() {}
    } as unknown as typeof Notification
  })

  return notifications
}

// The page bar names the room, so waiting for it says the composer belongs to the room just opened.
const postTo = async (page: Page, room: string, content: string) => {
  await roomLink(page, room).click()
  await expect(pageBar(page)).toContainText(room)
  await post(page, content)
}

// Settings are published to the relays a person's list names, and a gift wrap needs one too.
const seedRelays = (space: SeededSpace, user: TestUser) => {
  space.relayList(user)
  space.messagingRelayList(user)
}

test("US-103 see and clear unread indicators", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.room("random", {name: "Random"})
    space.join(user.alice, "general", "random")
    space.join(user.bob, "general", "random")

    // History bob wrote himself, since his own messages never raise an indicator.
    space.message(user.bob, "general", "anyone around?", at(2, HOUR))
  })

  const space = scenario.space("space")
  const bob = await as(users.bob, "/spaces")
  const alice = await as(users.alice, roomPath(space.url, "general"))

  const navItem = spaceNavItem(bob, space.name)

  await expect(navItem).toBeVisible()
  await expect(unreadDot(navItem)).toHaveCount(0)

  await post(alice, "the server is on fire")

  // Bob is sitting on the spaces page the whole time, so the dot arrives without a navigation
  await expect(unreadDot(navItem)).toBeVisible()

  // A space's room list only exists in its own menu, so this is the one indicator the rail can't show.
  await navItem.click()

  const general = roomLink(bob, "General")
  const random = roomLink(bob, "Random")

  // Both rooms are on screen first, so a room with no dot is one raising none rather than not rendered.
  await expect(random).toBeVisible()
  await expect(unreadDot(general)).toBeVisible()
  await expect(unreadDot(random)).toHaveCount(0)

  await general.click()

  await expect(message(bob, "the server is on fire")).toBeVisible()

  // Reading it clears the room's dot...
  await bob.getByRole("link", {name: "About", exact: true}).click()

  await expect(general).toBeVisible()
  await expect(unreadDot(general)).toHaveCount(0)

  // ...and it stays cleared back on the page he started from
  await bob.locator('.primary-nav a[href="/spaces"]').click()

  await expect(navItem).toBeVisible()
  await expect(unreadDot(navItem)).toHaveCount(0)
})

test("US-104 quiet a room or a whole space", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.room("random", {name: "Random"})
    space.join(user.alice, "general", "random")
    space.join(user.bob, "general", "random")

    seedRelays(space, user.alice)
  })

  const space = scenario.space("space")

  // The space's bell only shows once push notifications are on.
  const alice = await as(users.alice, "/settings/alerts", {
    context: {permissions: ["notifications"]},
  })

  await settingRow(alice, "Enable push notifications").getByRole("checkbox").check()
  await alice.getByRole("button", {name: "Save Changes"}).click()

  await expect(alice.getByRole("alert")).toContainText("Your settings have been saved!")

  await spaceNavItem(alice, space.name).click()

  const general = roomLink(alice, "General")
  const random = roomLink(alice, "Random")

  // Off hides a room's unread dot as well as its alerts; Badges only keeps the dot.
  const setRoomLevel = async (room: Locator, level: string) => {
    await room.click()
    await openRoomDetail(alice)
    await alice.getByRole("button", {name: /^Notifications/}).click()

    const dialog = alice.getByRole("dialog", {name: "Notifications", exact: true})

    const choice = dialog.getByRole("button", {name: level, exact: true})

    await choice.click()

    await expect(choice).toHaveAttribute("aria-pressed", "true")

    await dialog.getByRole("button", {name: "Save"}).click()
    await alice.getByRole("button", {name: "Go back"}).click()
  }

  await setRoomLevel(general, "Off")
  await setRoomLevel(random, "Badges only")

  await expect(mutedRoomBell(general)).toBeVisible()
  await expect(mutedRoomBell(random)).toBeVisible()

  // Step out of both rooms, so either one is free to raise a dot
  await alice.getByRole("link", {name: "About", exact: true}).click()

  const bob = await as(users.bob, roomPath(space.url, "general"))

  await post(bob, "deploy is broken")
  await postTo(bob, "Random", "lunch?")

  await expect(unreadDot(random)).toBeVisible()
  await expect(unreadDot(general)).toHaveCount(0)

  // The quiet room's message did arrive, it just raised nothing
  await general.click()

  await expect(message(alice, "deploy is broken")).toBeVisible()

  const menu = spaceMenu(alice, space.url)

  await openSpaceMenu(menu)
  await alice.getByRole("button", {name: "Notifications", exact: true}).click()

  const dialog = alice.getByRole("dialog", {name: "Notifications", exact: true})

  const badgesOnly = dialog.getByRole("button", {name: "Badges only", exact: true})

  await badgesOnly.click()

  await expect(badgesOnly).toHaveAttribute("aria-pressed", "true")

  await dialog.getByRole("button", {name: "Save"}).click()

  await expect(mutedSpaceBell(menu)).toBeVisible()
})

test("US-105 land on the home page", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
  })

  const space = scenario.space("space")

  // A build that names a platform space opens on it, and the rail's Home button reaches a dashboard
  // that lists the platform spaces in place of hosting, with no way to browse for others
  const platform = await as(users.alice, "/", {
    env: {VITE_PLATFORM_RELAYS: space.url},
    context: {viewport: {width: 1440, height: 900}},
  })

  await expect(platform).toHaveURL(pathPattern(spacePath(space.url)))

  await platform.locator('.primary-nav [data-tip="Home"]').click()

  await expect(platform).toHaveURL(/\/home$/)
  await expect(
    platform.getByRole("region", {name: "Spaces", exact: true}).getByRole("link"),
  ).toHaveCount(1)
  await expect(platform.getByRole("region", {name: "Hosting", exact: true})).toHaveCount(0)
  await expect(platform.getByRole("link", {name: "Browse spaces"})).toHaveCount(0)

  // With none configured, /home is the dashboard
  const page = await as(users.alice, "/home")

  await expect(page.getByText("You're all caught up")).toBeVisible()
})

test("US-116 read the home dashboard", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.message(user.bob, "general", "the server is on fire", at(1, HOUR))

    space.event(
      user.bob,
      () =>
        space
          .kind(Thread)
          .writer()
          .setRoom(space.url, "general")
          .setTitle("Bed rotation")
          .setContent("How often do you move things around?")
          .renderTemplate(),
      at(2, HOUR),
    )
  })

  const page = await as(users.alice, "/home")

  // Each conversation is one link, headed by its room and carrying the latest message underneath
  const conversation = page.getByRole("link").filter({hasText: "the server is on fire"})

  await expect(conversation).toBeVisible()
  await expect(conversation).toContainText("General")
  await expect(unreadDot(conversation)).toBeVisible()

  // Threads, events and classifieds are counted per space in Recent rather than listed as conversations.
  const activity = page.getByRole("link").filter({hasText: "1 thread"})

  await expect(activity).toBeVisible()

  // The stream is history rather than a queue, so reading a room keeps its row and drops its dot
  await conversation.click()

  await expect(message(page, "the server is on fire")).toBeVisible()

  await page.goBack()

  await expect(conversation).toBeVisible()
  await expect(unreadDot(conversation)).toHaveCount(0)
})

test("US-117 read the network feed on home", async ({seed, as}) => {
  const note = "the tide charts are wrong again"
  const reply = "they were reprinted last week"
  const topic = "Dredging the channel"

  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    // The feed asks each follow's write relays for their notes, so a note needs a relay list naming one.
    seedRelays(space, user.alice)
    seedRelays(space, user.bob)

    space.event(user.alice, () =>
      space.kind(FollowList).writer().follow(user.bob.pubkey).renderTemplate(),
    )

    const posted = space.event(user.bob, () =>
      space.kind(Note).writer().setContent(note).renderTemplate(),
    )

    space.event(user.bob, () =>
      space.kind(Note).writer().setParent(posted.event).setContent(reply).renderTemplate(),
    )

    // A room's events are the space's, so the network feed carries only what is posted outside one.
    space.event(user.bob, () =>
      space
        .kind(Article)
        .writer()
        .setIdentifier("dredging-the-channel")
        .setTitle(topic)
        .setContent("The barges keep grounding.")
        .renderTemplate(),
    )
  })

  const page = await as(users.alice, "/home")

  const feed = homeFeed(page)

  await openNetworkTab(feed)

  await expect(page.getByText(note)).toBeVisible()

  // A reply is counted on the note it answers and drawn underneath it.
  await expect(page.getByRole("button", {name: "1 reply", exact: true})).toBeVisible()
  await expect(feed.getByText(reply)).toBeVisible()

  // The feed carries every kind of post a follow writes, not only their notes.
  await expect(feed.getByText(topic)).toBeVisible()
})

test("US-153 read a follow who is in none of your spaces, and an article they link to", async ({
  seed,
  as,
}) => {
  const note = "the lighthouse has been dark since tuesday"
  const answer = "the keeper is on holiday"
  const linking = "the best thing I have read all week"
  const title = "Signals in the Noise"
  const body = "Every antenna hears something."

  let naddr!: string

  await seed(({relay, open, user, at}) => {
    const space = relay("space")
    const indexer = open("indexer")
    const outbox = open("outbox")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    // Bob's relay is somewhere she writes and nowhere she reads, which is enough to identify to it.
    indexer.relayList(user.alice, {
      read: [space.url, indexer.url],
      write: [space.url, indexer.url, outbox.url],
    })
    indexer.follows(user.alice, [user.bob])

    // Bob is in none of her spaces, so his relay list is the only thing that can point the feed at him.
    indexer.relayList(user.bob, {read: [outbox.url], write: [outbox.url]})
    outbox.profile(user.bob, {name: "Bob Barker"})

    const posted = outbox.note(user.bob, note, at(30, MINUTE))

    outbox.event(
      user.bob,
      () => outbox.kind(Note).writer().setParent(posted.event).setContent(answer).renderTemplate(),
      at(20, MINUTE),
    )

    // Carol is nobody alice follows, so her article reaches her only through bob's link to it.
    outbox.event(
      user.carol,
      () =>
        outbox
          .kind(Article)
          .writer()
          .setIdentifier("signals-in-the-noise")
          .setTitle(title)
          .setPublishedAt(at(2, HOUR))
          .setContent(body)
          .renderTemplate(),
      at(2, HOUR),
    )

    naddr = naddrEncode({
      kind: LONG_FORM,
      pubkey: user.carol.pubkey,
      identifier: "signals-in-the-noise",
      relays: [outbox.url],
    })

    outbox.note(user.bob, `${linking}\n\nnostr:${naddr}`, at(40, MINUTE))
  })

  const page = await as(users.alice, "/home")

  const feed = homeFeed(page)

  await openNetworkTab(feed)

  // His answer hangs off his note, so the card the feed draws is around the note.
  const card = feed.locator(".card").filter({hasText: note})

  await expect(feed.getByText(note)).toBeVisible()
  await expect(card.getByText("Bob Barker")).toBeVisible()

  // Alice reads from her space rather than bob's relay, so a context asked of hers comes back empty.
  await expect(feed.getByRole("button", {name: "1 reply", exact: true})).toBeVisible()

  const linkingCard = feed.locator(".card").filter({hasText: linking})

  await expect(linkingCard).toBeVisible()
  await linkingCard.getByText(title).click()

  // Her spaces do not carry it, so it reads on a page of its own and asks her to join nothing.
  await expect(page).toHaveURL(pathPattern(`/articles/${naddr}`))
  await expect(page.getByRole("button", {name: /Join Space|Request Access/})).toHaveCount(0)
  await expect(page.locator("article header").getByRole("heading", {name: title})).toBeVisible()
  await expect(page.locator(".content-markdown")).toContainText(body)
})

test("US-117 read the network feed when one relay never answers", async ({seed, as}) => {
  // Nothing serves this url: the fault is a relay that takes the socket and then says nothing.
  const stalled = "wss://stalled.test/"
  const note = "the drawbridge has been stuck open since noon"

  await seed(({relay, open, user, at}) => {
    const space = relay("space")
    const indexer = open("indexer")
    const outbox = open("outbox")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    // Somewhere she writes and nowhere she reads, which is what lets her client identify to them.
    indexer.relayList(user.alice, {
      read: [space.url, indexer.url],
      write: [space.url, indexer.url, outbox.url, stalled],
    })

    // A read resolves three of her four write relays, so her follow list is on all of them.
    space.follows(user.alice, [user.bob])
    indexer.follows(user.alice, [user.bob])
    outbox.follows(user.alice, [user.bob])

    // Bob writes to both, so the feed asks both, and one of them is never going to answer.
    indexer.relayList(user.bob, {read: [outbox.url], write: [outbox.url, stalled]})
    outbox.profile(user.bob, {name: "Bob Barker"})
    outbox.note(user.bob, note, at(30, MINUTE))
  })

  const page = await as(users.alice, "/home", {silent: [stalled]})

  const feed = homeFeed(page)

  await openNetworkTab(feed)

  // A span releases what it found once it is done waiting, so one silent relay holds it empty.
  await expect(feed.getByText(note)).toBeVisible({timeout: 20_000})
  await expect(feed.getByText("Bob Barker")).toBeVisible()
})

test("US-141 read notifications on home", async ({seed, as}) => {
  const root = "the ferry timetable changed on monday"
  const asked = "which ferry"
  const note = "the 7:40, and it is now the 8:10"
  const reply = "nobody told the harbourmaster"
  const second = "it is on the noticeboard by the slip"

  await seed(({relay, open, user, at}) => {
    const space = relay("space")
    const indexer = open("indexer")
    const outbox = open("outbox")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    // Answering alice delivers to a relay she reads from, and her own notes live where she writes.
    indexer.relayList(user.alice, {
      read: [space.url, indexer.url, outbox.url],
      write: [space.url, indexer.url, outbox.url],
    })

    indexer.relayList(user.bob, {read: [outbox.url], write: [outbox.url]})
    indexer.relayList(user.carol, {read: [outbox.url], write: [outbox.url]})
    outbox.profile(user.bob, {name: "Bob Barker"})
    outbox.profile(user.carol, {name: "Carol Carlson"})

    const answer = (author: TestUser, parent: SeededEvent, content: string, createdAt: number) =>
      outbox.event(
        author,
        () =>
          outbox.kind(Note).writer().setParent(parent.event).setContent(content).renderTemplate(),
        createdAt,
      )

    // Alice answers a reply rather than a root, so her own note has both a parent and a thread.
    const posted = outbox.note(user.carol, root, at(8, HOUR))
    const question = answer(user.bob, posted, asked, at(7, HOUR))
    const mine = answer(user.alice, question, note, at(6, HOUR))

    // Hours apart, so the two answers fall either side of a time bucket.
    answer(user.bob, mine, reply, at(5, HOUR))
    answer(user.carol, mine, second, at(15, MINUTE))

    outbox.event(
      user.bob,
      () =>
        outbox
          .kind(Reaction)
          .writer()
          .setEvent(mine.event)
          .setContent("\u{1f389}")
          .renderTemplate(),
      at(10, MINUTE),
    )
  })

  const page = await as(users.alice, "/home")

  const feed = homeFeed(page)

  // Everything done to one note is one entry, whatever the gap, so the note is drawn once.
  await expect(feed.getByText(note)).toHaveCount(1, {timeout: 20_000})
  await expect(feed.getByText("replied to your note")).toHaveCount(1)
  await expect(feed.getByText(reply)).toBeVisible()
  await expect(feed.getByText(second)).toBeVisible()
  await expect(feed.getByText("reacted to your note")).toBeVisible()

  // The note is itself a reply, so what it answers and the root of its thread are both reachable.
  await expect(feed.getByRole("button", {name: "View parent"})).toBeVisible()
  await expect(feed.getByRole("button", {name: "View thread"})).toBeVisible()

  // Drawing the stream is reading it, so the badge is already down.
  await expect(
    feed.getByRole("button", {name: "Recent"}).getByRole("img", {name: "Unread"}),
  ).toHaveCount(0)

  // A reply under the entry is a note of its own, so it opens its own modal.
  await feed.getByText(reply).click()

  const dialog = page.getByRole("dialog")

  await expect(dialog.getByText(reply)).toBeVisible()
})

test("US-145 choose which answers the activity stream shows", async ({seed, as}) => {
  const mine = "the chandlery moved up behind the sail loft"
  const reply = "they left the old sign on the wall"

  await seed(({relay, open, user, at}) => {
    const space = relay("space")
    const indexer = open("indexer")
    const outbox = open("outbox")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    indexer.relayList(user.alice, {
      read: [space.url, indexer.url, outbox.url],
      write: [space.url, indexer.url, outbox.url],
    })

    indexer.relayList(user.bob, {read: [outbox.url], write: [outbox.url]})
    outbox.profile(user.bob, {name: "Bob Barker"})

    const posted = outbox.note(user.alice, mine, at(40, MINUTE))

    // One reply and one reaction, so turning a type off leaves the entry with the other one.
    outbox.event(
      user.bob,
      () => outbox.kind(Note).writer().setParent(posted.event).setContent(reply).renderTemplate(),
      at(20, MINUTE),
    )

    outbox.event(
      user.bob,
      () =>
        outbox
          .kind(Reaction)
          .writer()
          .setEvent(posted.event)
          .setContent("\u{1f389}")
          .renderTemplate(),
      at(10, MINUTE),
    )
  })

  const page = await as(users.alice, "/home")

  const feed = homeFeed(page)

  const filter = (name: string) => homeFeedFilter(feed, name)

  // Every type is included until she turns one off.
  await expect(feed.getByText(reply)).toBeVisible({timeout: 20_000})
  await expect(feed.getByText("reacted to your note")).toBeVisible()

  // Bob answered once and reacted once, and each button says so.
  await expect(filter("Replies")).toHaveAccessibleName("Replies 1")
  await expect(filter("Reactions")).toHaveAccessibleName("Reactions 1")
  await expect(filter("Zaps")).toHaveAccessibleName("Zaps 0")

  await filter("Reactions").click()

  await expect(feed.getByText("reacted to your note")).toHaveCount(0)
  await expect(feed.getByText(reply)).toBeVisible()

  await filter("Replies").click()

  // The entry was a reply and a reaction, so leaving both out leaves nothing to draw it around.
  await expect(feed.getByText("Nothing matches those filters")).toBeVisible()

  await page.reload()

  await expect(filter("Replies")).toHaveAttribute("aria-pressed", "false")
  await expect(filter("Reactions")).toHaveAttribute("aria-pressed", "false")
  await expect(feed.getByText("Nothing matches those filters")).toBeVisible({timeout: 20_000})

  await filter("Replies").click()

  await expect(feed.getByText(reply)).toBeVisible()
  await expect(feed.getByText("reacted to your note")).toHaveCount(0)
})

test("US-152 leave your spaces out of the activity stream", async ({seed, as}) => {
  const chat = "the server is on fire"
  const direct = "are you still down at the dock?"
  const mine = "the chandlery moved up behind the sail loft"
  const reply = "they left the old sign on the wall"

  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    seedRelays(space, user.alice)
    seedRelays(space, user.bob)

    space.profile(user.bob, {name: "Bob Barker"})
    space.follows(user.alice, [user.bob])
    space.message(user.bob, "general", chat, at(2, HOUR))

    space.event(
      user.bob,
      () =>
        space
          .kind(Thread)
          .writer()
          .setRoom(space.url, "general")
          .setTitle("Bed rotation")
          .setContent("How often do you move things around?")
          .renderTemplate(),
      at(90, MINUTE),
    )

    space.dm(user.bob, [user.alice], direct, at(1, HOUR))

    const posted = space.event(
      user.alice,
      () => space.kind(Note).writer().setContent(mine).renderTemplate(),
      at(40, MINUTE),
    )

    space.event(
      user.bob,
      () => space.kind(Note).writer().setParent(posted.event).setContent(reply).renderTemplate(),
      at(20, MINUTE),
    )
  })

  // Nothing unwraps a gift wrap until she has opened chat, so the stream holds one once she has.
  const page = await as(users.alice, chatPath(users.bob.pubkey))

  await expect(bubble(page, direct)).toBeVisible()

  await page.goto("/home")

  const feed = homeFeed(page)

  const filter = (name: string) => homeFeedFilter(feed, name)

  await expect(feed.getByText(reply)).toBeVisible({timeout: 20_000})
  await expect(feed.getByText(chat)).toBeVisible()
  await expect(feed.getByText("1 thread")).toBeVisible()
  await expect(feed.getByText(direct)).toBeVisible()

  // Her one room with a message and her one space with a thread are what the button covers.
  await expect(filter("Spaces")).toHaveAccessibleName("Spaces 2")

  await filter("Spaces").click()

  await expect(feed.getByText(chat)).toHaveCount(0)
  await expect(feed.getByText("1 thread")).toHaveCount(0)

  // A direct message belongs to no space, and neither does an answer to a note of her own.
  await expect(feed.getByText(direct)).toBeVisible()
  await expect(feed.getByText(reply)).toBeVisible()

  await page.reload()

  await expect(filter("Spaces")).toHaveAttribute("aria-pressed", "false")
  await expect(feed.getByText(direct)).toBeVisible({timeout: 20_000})
  await expect(feed.getByText(chat)).toHaveCount(0)
})

test("US-146 choose what the network feed includes", async ({seed, as}) => {
  const root = "the dredger is working the bar again"
  const answer = "it has been there since Tuesday"
  const later = "the new markers came in on the barge"

  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    seedRelays(space, user.alice)
    seedRelays(space, user.bob)

    space.profile(user.bob, {name: "Bob Barker"})
    space.follows(user.alice, [user.bob])

    const posted = space.event(
      user.bob,
      () => space.kind(Note).writer().setContent(root).renderTemplate(),
      at(2, HOUR),
    )

    // A second note lands between the first and its answer, so the two orderings differ.
    space.event(
      user.bob,
      () => space.kind(Note).writer().setContent(later).renderTemplate(),
      at(90, MINUTE),
    )

    // Bob answers himself, so the feed holds one note and one reply from the same follow.
    space.event(
      user.bob,
      () => space.kind(Note).writer().setParent(posted.event).setContent(answer).renderTemplate(),
      at(1, HOUR),
    )
  })

  const page = await as(users.alice, "/home")

  const feed = homeFeed(page)

  const filter = (name: string) => homeFeedFilter(feed, name)

  await openNetworkTab(feed)

  // Both types are included until she turns one off.
  await expect(feed.getByText(root)).toBeVisible({timeout: 20_000})
  await expect(feed.getByText(answer)).toBeVisible()

  // Bob's two notes and his answer are what the feed holds, and each button says so.
  await expect(filter("Notes")).toHaveAccessibleName("Notes 2")
  await expect(filter("Replies")).toHaveAccessibleName("Replies 1")

  // The reply is drawn under the note it answers rather than behind a link to it.
  await expect(feed.getByRole("button", {name: "View parent"})).toHaveCount(0)

  // An answer does not hoist the note it names above a newer post.
  await expect(feed.getByText(later)).toBeVisible()

  const text = await feed.innerText()

  expect(text.indexOf(later)).toBeLessThan(text.indexOf(root))

  await filter("Replies").click()

  await expect(feed.getByText(answer)).toHaveCount(0)
  await expect(feed.getByText(root)).toBeVisible()

  await filter("Notes").click()

  await expect(feed.getByText("Nothing matches those filters")).toBeVisible()

  await page.reload()
  await openNetworkTab(feed)

  await expect(filter("Notes")).toHaveAttribute("aria-pressed", "false")
  await expect(filter("Replies")).toHaveAttribute("aria-pressed", "false")
  await expect(feed.getByText("Nothing matches those filters")).toBeVisible({timeout: 20_000})

  await filter("Replies").click()

  // The note a reply answers is loaded for it, so it is drawn with notes filtered out.
  await expect(feed.getByText(answer)).toBeVisible()
  await expect(feed.getByText(root)).toBeVisible()
})

test("US-144 mute somebody and read their notes as muted on the home page", async ({seed, as}) => {
  const mine = "the new buoys are finally lit"
  const theirs = "the channel markers moved again"
  const answer = "they moved them last spring too"

  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.join(user.carol, "general")

    seedRelays(space, user.alice)
    seedRelays(space, user.bob)
    seedRelays(space, user.carol)

    space.profile(user.bob, {name: "Bob Barker"})
    space.profile(user.carol, {name: "Carol Carlson"})
    space.follows(user.alice, [user.bob, user.carol])

    space.event(
      user.bob,
      () => space.kind(Note).writer().setContent(mine).renderTemplate(),
      at(2, HOUR),
    )

    // Carol names alice, so her note is an entry in the notifications tab as well as a post in the feed.
    const named = space.event(
      user.carol,
      () =>
        space
          .kind(Note)
          .writer()
          .setContent(theirs)
          .addTags(["p", user.alice.pubkey])
          .renderTemplate(),
      at(1, HOUR),
    )

    // Bob is nobody alice has muted, so what takes his reply out of the tab is the note it answers.
    space.event(
      user.bob,
      () => space.kind(Note).writer().setParent(named.event).setContent(answer).renderTemplate(),
      at(30, MINUTE),
    )
  })

  const page = await as(users.alice, "/home")

  const feed = homeFeed(page)
  const recentTab = feed.getByRole("button", {name: "Recent"})

  await expect(feed.getByText("replied to a thread you are in")).toBeVisible({timeout: 20_000})

  await openNetworkTab(feed)

  await expect(feed.getByText(mine)).toBeVisible()
  await expect(feed.getByText(theirs)).toBeVisible()

  // Her name on the card is the way to the profile the mute is reached from.
  await feed.getByRole("button", {name: "Carol Carlson"}).first().click()

  await dialog(page, "Profile details").getByRole("button", {name: "Profile actions"}).click()
  await page.getByRole("button", {name: "Mute User"}).click()

  await expect(toast(page)).toContainText("You have muted this person.")

  await page.keyboard.press("Escape")

  // The card stays where it was and reads as muted, rather than the note being dropped from the tab.
  await expect(feed.getByText(theirs)).toHaveCount(0)
  await expect(feed.getByText("You have muted this person.").first()).toBeVisible()
  await expect(feed.getByText(mine)).toBeVisible()

  await feed.getByRole("button", {name: "Show anyway"}).first().click()

  await expect(feed.getByText(theirs)).toBeVisible()

  await recentTab.click()

  // Her note was the only entry, and a reply to it is drawn around a note of hers.
  await expect(feed.getByText("You're all caught up")).toBeVisible({timeout: 20_000})
})

test("US-144 add what her follows answered with Interactions, and read a mute as a state", async ({
  seed,
  as,
}) => {
  const theirs = "the channel markers moved again"
  const dave = makeTestUser("dave")

  await seed(({relay, open, user, at}) => {
    const space = relay("space")
    const indexer = open("indexer")
    const outbox = open("outbox")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.carol, "general")

    // Somewhere she writes and nowhere she reads, which is what lets her client identify to them.
    indexer.relayList(user.alice, {
      read: [space.url, indexer.url],
      write: [space.url, indexer.url, outbox.url],
    })

    // Carol's list is on her space and on the indexer a reader resolves it from, as one event.
    space.relayList(user.carol)
    indexer.relayList(user.carol, {read: [space.url], write: [space.url]})

    // Dave is in none of alice's spaces, so his fixtures go where a non-member may write.
    indexer.relayList(dave, {read: [outbox.url], write: [outbox.url]})

    space.profile(user.carol, {name: "Carol Carlson"})
    // Carol is nobody alice follows, so her note only reaches the tab through what dave answered.
    space.follows(user.alice, [dave])

    const note = space.event(
      user.carol,
      () => space.kind(Note).writer().setContent(theirs).renderTemplate(),
      at(2, HOUR),
    )

    // The like sits on the relay his list names, which is where the tab resolves him to.
    outbox.event(
      dave,
      () =>
        makeEvent(REACTION, {
          content: "+",
          tags: [
            ["e", note.id],
            ["p", user.carol.pubkey],
          ],
        }),
      at(1, HOUR),
    )
  })

  const page = await as(users.alice, "/home")
  const feed = homeFeed(page)
  const engaged = engagedButton(feed)

  await openNetworkTab(feed)

  // Dave wrote nothing, so the tab settles on the follow prompt holding none of what he answered.
  await expect(feed.getByText("Follow a few people to fill this out")).toBeVisible({
    timeout: 20_000,
  })
  await expect(feed.getByText(theirs)).toHaveCount(0)
  await expect(engaged).toHaveAttribute("aria-pressed", "false")

  await openEngaged(feed)

  await expect(engaged).toHaveAttribute("aria-pressed", "true")
  await expect(feed.getByText(theirs)).toBeVisible({timeout: 20_000})

  // The toggle sits beside the facets and counts the notes it brings, as they do.
  await expect(engaged).toContainText("1")

  // Her name on the card is the way to the profile the mute is reached from.
  await feed.getByRole("button", {name: "Carol Carlson"}).first().click()
  await dialog(page, "Profile details").getByRole("button", {name: "Profile actions"}).click()
  await page.getByRole("button", {name: "Mute User"}).click()

  await expect(toast(page)).toContainText("You have muted this person.")

  await page.keyboard.press("Escape")

  // The card stays where it was and its content reads as muted, rather than the note being dropped.
  await expect(feed.getByText(theirs)).toHaveCount(0)
  await expect(feed.getByText("You have muted this person.").first()).toBeVisible()

  await feed.getByRole("button", {name: "Show anyway"}).first().click()

  await expect(feed.getByText(theirs)).toBeVisible()

  // The count stays beside the toggle when it is turned off, as the facet counts do.
  await engaged.click()

  await expect(engaged).toHaveAttribute("aria-pressed", "false")
  await expect(engaged).toContainText("1")
})

test("US-147 choose the relays you publish to", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    // A relay is offered as a suggestion once its nip-11 document has been fetched.
    relay("other")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const space = scenario.space("space")
  const other = scenario.space("other")
  const page = await as(users.alice, "/home")
  const feed = homeFeed(page)

  await openNetworkTab(feed)
  await feed.getByRole("button", {name: "Relay settings"}).click()

  const relays = dialog(page, "Your Relays")

  await expect(relayCard(relays, displayRelayUrl(space.url))).toBeVisible()

  await relays.getByRole("button", {name: "Add Relays"}).click()
  await relayCard(topDialog(page), displayRelayUrl(other.url))
    .getByRole("button", {name: "Add Relay"})
    .click()
  await page.getByRole("button", {name: "Done"}).click()

  await expect(relayCard(relays, displayRelayUrl(other.url))).toBeVisible()

  // One list, so removing a relay takes it out of her inbox and her outbox together.
  await relayCard(relays, displayRelayUrl(other.url)).getByRole("button", {name: "Remove"}).click()

  await expect(relayCard(relays, displayRelayUrl(other.url))).toHaveCount(0)
  await expect(relayCard(relays, displayRelayUrl(space.url))).toBeVisible()
})

test("US-107 open a nostr link", async ({seed, as}) => {
  let posted!: SeededEvent

  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Barker"})

    seedRelays(space, user.bob)

    posted = space.message(user.bob, "general", "the meeting moved to friday", at(20, MINUTE))
  })

  const space = scenario.space("space")
  const page = await as(users.alice, roomPath(space.url, "general"), {
    context: {permissions: ["clipboard-read", "clipboard-write"]},
  })

  const item = page.locator(`[data-event="${posted.id}"]`)

  await expect(item).toBeVisible()
  await item.hover()
  await item.locator(".room__item-actions button").last().click()
  await page.getByRole("button", {name: "Message Details"}).click()

  await expect(page.getByRole("heading", {name: "Event Details"})).toBeVisible()

  // EventInfo renders the link on mount rather than during setup.
  const eventLink = settingRow(page, "Event Link")

  await expect(eventLink.getByRole("textbox")).toHaveValue(/^nostr:nevent1/)
  await eventLink.getByRole("button").click()

  await expect(page.getByRole("alert")).toContainText("Copied to clipboard!")

  const link = await page.evaluate(() => navigator.clipboard.readText())

  expect(link).toMatch(/^nostr:nevent1/)

  await page.goto("/" + link.replace(/^nostr:/, ""))

  await expect(page).toHaveURL(pathPattern(roomPath(space.url, "general") + "?at="))
  await expect(message(page, "the meeting moved to friday")).toBeVisible()

  // A person's npub resolves the same way
  const npub = npubEncode(users.bob.pubkey)

  await page.goto(`/${npub}`)

  await expect(page).toHaveURL(pathPattern(`/people/${npub}`))
  await expect(page.getByRole("heading", {name: "Bob Barker"})).toBeVisible()

  // Nothing holds this event, so the link falls back to the app's home rather than a dead page
  await page.goto(`/${neventEncode({id: "f".repeat(64), relays: [space.url]})}`)

  await expect(page).toHaveURL(/\/home$/)
})

// SpaceMenuNavItems offers a content type once the space has an event of that kind or an unread.
const contentNavItem = (page: Page, name: string) =>
  page.locator(".secondary-nav").getByRole("link", {name})

const seedThread = (space: SeededSpace, user: TestUser, title: string, createdAt: number) =>
  space.event(
    user,
    () =>
      space
        .kind(Thread)
        .writer()
        .setRoom(space.url, "general")
        .setTitle(title)
        .setContent("worth talking about")
        .renderTemplate(),
    createdAt,
  )

test("US-112 see which threads are unread", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    // A thread bob wrote raises no indicator of its own, so it is the control for a row with no dot
    seedThread(space, user.bob, "where is the sextant", at(3, HOUR))
    seedThread(space, user.alice, "the server is on fire", at(2, HOUR))
    seedThread(space, user.alice, "the anchor is dragging", at(1, HOUR))
  })

  const space = scenario.space("space")
  const bob = await as(users.bob, roomPath(space.url, "general"))

  const threadsNav = contentNavItem(bob, "Threads")

  await expect(threadsNav).toBeVisible()
  await expect(unreadDot(threadsNav)).toBeVisible()

  await threadsNav.click()

  const hers = bob.getByRole("link").filter({hasText: "the server is on fire"})
  const unopened = bob.getByRole("link").filter({hasText: "the anchor is dragging"})
  const his = bob.getByRole("link").filter({hasText: "where is the sextant"})

  await expect(his).toBeVisible()

  // syncChecked marks the page read 300ms later and latestActivityByPath is throttled to a second.
  await bob.waitForTimeout(1500)

  await expect(unreadDot(hers)).toBeVisible()
  await expect(unreadDot(unopened)).toBeVisible()
  await expect(unreadDot(his)).toHaveCount(0)

  // A phone leaves the latest list off, so the board card counts the unread threads under it.
  await expect(bob.getByText("2 unread")).toBeVisible()

  await hers.click()

  await expect(bob.locator("article").filter({hasText: "worth talking about"})).toBeVisible()

  // Opening a thread is what marks it read, so only the one he opened loses its dot
  await bob.goBack()

  await expect(unreadDot(hers)).toHaveCount(0)
  await expect(unreadDot(unopened)).toBeVisible()
  await expect(bob.getByText("1 unread")).toBeVisible()

  await roomLink(bob, "General").click()

  // The nav item is clear even with a thread under it still unread
  await expect(threadsNav).toBeVisible()
  await expect(unreadDot(threadsNav)).toHaveCount(0)
})

test("US-120 read what a notification says", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.alice, {name: "Alice Anchor"})
    space.profile(user.bob, {name: "Bob Barnacle"})
    space.message(user.alice, "general", "when does the dock close?", at(2, HOUR))
  })

  const space = scenario.space("space")

  // The tab has to be in the background before a push notification is raised at all.
  const alice = await as(users.alice, "/settings/alerts", {
    context: {permissions: ["notifications"]},
  })

  await settingRow(alice, "Enable push notifications").getByRole("checkbox").check()
  await alice.getByRole("button", {name: "Save Changes"}).click()

  await expect(alice.getByRole("alert")).toContainText("Your settings have been saved!")

  await spaceNavItem(alice, space.name).click()
  await roomLink(alice, "General").click()

  await expect(alice).toHaveURL(pathPattern(roomPath(space.url, "general")))
  await expect(message(alice, "when does the dock close?")).toBeVisible()

  const notifications = await captureNotifications(alice)

  const bob = await as(users.bob, roomPath(space.url, "general"))

  await replyToMessage(bob, "when does the dock close?")
  await composer(bob).pressSequentially("sunday, the notice is at https://harbor.example/dock")
  await composer(bob).press("Enter")

  await expect(message(bob, "sunday, the notice is at")).toBeVisible()

  // A reply prepends the message it answers, so its first line is an entity rather than the reply.
  await expect
    .poll(() => notifications.at(-1))
    .toEqual({
      title: "Someone mentioned you",
      body: "sunday, the notice is at a link to harbor.example",
    })
})

test("US-136 hear about a new message and not about a new thread", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.alice, {name: "Alice Anchor"})
    space.profile(user.bob, {name: "Bob Barnacle"})
  })

  const space = scenario.space("space")

  // The tab has to be in the background before a notification is raised at all.
  const alice = await as(users.alice, "/settings/alerts", {
    context: {permissions: ["notifications"]},
  })

  await settingRow(alice, "Enable push notifications").getByRole("checkbox").check()
  await alice.getByRole("button", {name: "Save Changes"}).click()

  await expect(alice.getByRole("alert")).toContainText("Your settings have been saved!")

  await spaceNavItem(alice, space.name).click()
  await roomLink(alice, "General").click()

  await expect(alice).toHaveURL(pathPattern(roomPath(space.url, "general")))

  const notifications = await captureNotifications(alice)

  const bob = await as(users.bob, `${spacePath(space.url)}/threads`)

  await bob.getByRole("button", {name: "New topic"}).click()

  const threadDialog = dialog(bob, "Create a Thread")

  await threadDialog.getByPlaceholder("What is this thread about?").fill("the dock is closing")
  await noteEditor(threadDialog).pressSequentially("sunday, apparently")
  await threadDialog.getByRole("button", {name: "Create Thread"}).click()

  const latest = bob.locator("section").filter({has: bob.getByRole("heading", {name: "Latest"})})

  await expect(latest.getByRole("link").filter({hasText: "the dock is closing"})).toBeVisible()

  // Alice holds the thread before bob says anything, so a notification for it would be here by now.
  await contentNavItem(alice, "Threads").click()
  await expect(alice.getByRole("link").filter({hasText: "the dock is closing"})).toBeVisible()

  await postTo(bob, "General", "when does the dock close?")

  await expect
    .poll(() => notifications)
    .toEqual([{title: "New message", body: "when does the dock close?"}])
})

// The composer stays disabled until every recipient's messaging relays have been read.
const sendDm = async (page: Page, content: string) => {
  await composerEnabled(page)
  await send(page, content)
  await expect(bubble(page, content)).toBeVisible()
}

const enablePush = async (page: Page) => {
  await settingRow(page, "Enable push notifications").getByRole("checkbox").check()
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(toast(page)).toContainText("Your settings have been saved!")
}

// Saving closes the dialog once a relay has taken the change.
const chooseLevel = async (page: Page, level: string) => {
  const levels = dialog(page, "Notifications")
  const choice = levels.getByRole("button", {name: level, exact: true})

  await choice.click()

  await expect(choice).toHaveAttribute("aria-pressed", "true")

  await levels.getByRole("button", {name: "Save"}).click()

  await expect(levels).toHaveCount(0)
}

// From the room on screen: a room link clicked on its own page navigates late and drops the dialog.
const openRoomLevels = async (page: Page) => {
  await openRoomDetail(page)
  await page.getByRole("button", {name: /^Notifications/}).click()
}

const setRoomLevel = async (page: Page, level: string) => {
  await openRoomLevels(page)
  await chooseLevel(page, level)
  await page.getByRole("button", {name: "Go back"}).click()
}

const enterRoom = async (page: Page, room: string) => {
  await roomLink(page, room).click()
  await expect(pageBar(page)).toContainText(room)
}

const setSpaceLevel = async (page: Page, url: string, level: string) => {
  await openSpaceMenu(spaceMenu(page, url))
  await page.getByRole("button", {name: "Notifications", exact: true}).click()
  await chooseLevel(page, level)
}

// Every copy of the settings event the page sent, one per relay it went to.
const settingsSends = (page: Page) =>
  getPublishedEvents(page.context(), APP_DATA).filter(
    event => tagValue(tagSpec("d"), event.tags) === "flotilla/settings",
  )

test("US-180 mute a conversation", async ({seed, as}) => {
  const muted = "the boat leaves at nine"
  const heard = "save me a seat on it"

  await seed(({relay, user, at}) => {
    const space = relay("space")

    // A gift wrap goes to the space, which takes one only from a member.
    space.join(user.alice)
    space.join(user.bob)
    space.join(user.carol)

    seedRelays(space, user.alice)
    seedRelays(space, user.bob)
    seedRelays(space, user.carol)

    space.profile(user.bob, {name: "Bob Barker"})
    space.profile(user.carol, {name: "Carol Carlson"})
    space.follows(user.alice, [user.bob, user.carol])
    space.dm(user.bob, [user.alice], "are you down at the dock?", at(1, HOUR))
  })

  // The tab has to be in the background before a notification is raised at all.
  const alice = await as(users.alice, "/settings/alerts", {
    context: {permissions: ["notifications"]},
  })

  await enablePush(alice)
  await alice.locator('.primary-nav [data-tip="Messages"]').click()

  const bobChat = chatItems(alice).filter({hasText: "Bob Barker"})
  const carolChat = chatItems(alice).filter({hasText: "Carol Carlson"})

  await expect(unreadDot(bobChat)).toBeVisible()

  await bobChat.click()
  await pageBar(alice).getByRole("button", {name: "Conversation options"}).click()
  await alice.getByRole("button", {name: "Mute conversation"}).click()

  // The bell stands where the dot would be
  await expect(mutedChatBell(bobChat)).toBeVisible()

  await alice.goBack()

  await expect(alice).toHaveURL(/\/chat$/)
  await expect(unreadDot(bobChat)).toHaveCount(0)

  const notifications = await captureNotifications(alice)
  const bob = await as(users.bob, chatPath(users.alice.pubkey))

  await sendDm(bob, muted)

  // His message lands in the conversation she muted, which keeps its place and stays quiet
  await expect(bobChat).toContainText(muted)
  await expect(mutedChatBell(bobChat)).toBeVisible()
  await expect(unreadDot(bobChat)).toHaveCount(0)

  const carol = await as(users.carol, chatPath(users.alice.pubkey))

  await sendDm(carol, heard)

  await expect(unreadDot(carolChat)).toBeVisible()

  // Bob's message reached her first, so a notification for it would be ahead of carol's.
  await expect.poll(() => notifications).toEqual([{title: "New direct message", body: heard}])
  await expect(alice).toHaveTitle(/^\(1\) /)

  // D1: a muted conversation leaves the activity stream along with its dots.
  await alice.goto("/home")

  const feed = homeFeed(alice)

  await expect(feed.getByText(heard)).toBeVisible({timeout: 20_000})
  await expect(feed.getByText(muted)).toHaveCount(0)
})

test("US-185 hear about each room at the level it resolves to", async ({seed, as, relayServer}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")
    const other = relay("other")
    const quiet = relay("delegated")

    space.room("general", {name: "General"})
    space.room("random", {name: "Random"})
    other.room("lounge", {name: "Lounge"})
    other.room("deck", {name: "Deck"})
    quiet.room("hall", {name: "Hall"})

    for (const member of [user.alice, user.bob]) {
      space.join(member, "general", "random")
      other.join(member, "lounge", "deck")
      quiet.join(member, "hall")
    }

    seedRelays(space, user.alice)
  })

  const space = scenario.space("space")
  const other = scenario.space("other")
  const quiet = scenario.space("delegated")

  const alice = await as(users.alice, "/settings/alerts", {
    context: {permissions: ["notifications"]},
  })

  const defaults = alice
    .locator("div.card")
    .filter({has: alice.getByText("Defaults for all spaces")})

  await defaults.getByRole("button", {name: "Mentions", exact: true}).click()
  await enablePush(alice)

  // Each tier set apart from the one above it: a room over the default, a space over the default, a room over its space
  await spaceNavItem(alice, space.name).click()
  await enterRoom(alice, "Random")
  await setRoomLevel(alice, "All")

  await spaceNavItem(alice, other.name).click()
  await setSpaceLevel(alice, other.url, "Badges only")
  await enterRoom(alice, "Deck")
  await setRoomLevel(alice, "All")

  await spaceNavItem(alice, quiet.name).click()
  await setSpaceLevel(alice, quiet.url, "Off")

  // Out of every space, so nothing that arrives is read on arrival
  await alice.locator('.primary-nav [data-tip="Settings"]').click()

  await expect(alice).toHaveURL(/\/settings\/profile$/)

  const notifications = await captureNotifications(alice)

  const say = (name: "space" | "other" | "delegated", h: string, content: string) =>
    relayServer
      .relay(name)
      .event(users.bob, makeEvent(MESSAGE, {content, tags: [["h", h]], created_at: now()}))

  const mention = (name: "space" | "other" | "delegated", h: string, content: string) =>
    relayServer.relay(name).event(
      users.bob,
      makeEvent(MESSAGE, {
        content,
        tags: [
          ["h", h],
          ["p", users.alice.pubkey],
        ],
        created_at: now(),
      }),
    )

  // A relay delivers in the order it was written to, so a quiet message ahead of a loud one has
  // arrived by the time the loud one notifies.
  await say("space", "general", "the tide tables are out")
  await mention("space", "general", "are you coming to the regatta")
  await say("space", "random", "anyone selling a dinghy")
  await mention("other", "lounge", "can you take the morning watch")
  await say("other", "deck", "the deck needs scrubbing")

  const hall = await mention("delegated", "hall", "the hall is booked for friday")

  const heard = () => sortBy(notification => notification.body, notifications)

  await expect.poll(heard).toEqual([
    {title: "New message", body: "anyone selling a dinghy"},
    {title: "Someone mentioned you", body: "are you coming to the regatta"},
    {title: "New message", body: "the deck needs scrubbing"},
  ])

  // Nothing on screen says the Off space's message arrived, so the relay transcript does.
  await expect
    .poll(() =>
      getTranscript(alice.context()).some(
        ({direction, message}) =>
          direction === "toClient" && isRelayEvent(message) && message[2].id === hall.id,
      ),
    )
    .toBe(true)

  // latestActivityByPath is throttled to a second.
  await alice.waitForTimeout(1500)

  await expect(unreadDot(spaceNavItem(alice, quiet.name))).toHaveCount(0)
  await expect(unreadDot(spaceNavItem(alice, other.name))).toBeVisible()
  expect(heard()).toHaveLength(3)

  // Badges only keeps the dot on the room whose mention didn't notify
  await spaceNavItem(alice, other.name).click()

  await expect(unreadDot(roomLink(alice, "Lounge"))).toBeVisible()
})

test("US-186 a room set to its space's level follows the space from then on", async ({
  seed,
  as,
}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    seedRelays(space, user.alice)
  })

  const space = scenario.space("space")
  const alice = await as(users.alice, roomPath(space.url, "general"))

  // Saving what is already there closes the dialog without writing anything
  await openRoomLevels(alice)
  await dialog(alice, "Notifications").getByRole("button", {name: "Save"}).click()

  await expect(dialog(alice, "Notifications")).toHaveCount(0)

  await alice.getByRole("button", {name: "Go back"}).click()
  await setRoomLevel(alice, "Mentions")

  await expect.poll(() => settingsSends(alice)).toHaveLength(1)

  await setSpaceLevel(alice, space.url, "Mentions")
  await setSpaceLevel(alice, space.url, "All")

  // D7: the room's own Mentions matched its space's and was pruned, so it follows the space back to All.
  await openRoomLevels(alice)

  const levels = dialog(alice, "Notifications")

  await expect(levels.getByRole("button", {name: "All", exact: true})).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await expect(levels).toContainText("Every message notifies you.")
})

test("US-187 save a level again after the relays turned it down", async ({seed, as}) => {
  // NTF-1: the refused change stays in the local copy, so the second Save finds nothing to send and closes
  test.fail()

  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    seedRelays(space, user.alice)
  })

  const space = scenario.space("space")
  const alice = await as(users.alice, roomPath(space.url, "general"))
  const levels = dialog(alice, "Notifications")

  // Her settings go to the one relay her list names, which reads as before and takes no writes.
  refuseWrites(alice.context(), space.url)

  await openRoomLevels(alice)
  await levels.getByRole("button", {name: "Off", exact: true}).click()
  await levels.getByRole("button", {name: "Save"}).click()

  await expect(toast(alice)).toContainText("Your changes weren't saved")
  await expect(levels).toBeVisible()
  await expect(toast(alice)).toHaveCount(0)

  const sent = settingsSends(alice).length

  await levels.getByRole("button", {name: "Save"}).click()

  // Saving again sends the change again, and says so when the relays still refuse it
  await expect.poll(() => settingsSends(alice).length, {timeout: 10_000}).toBeGreaterThan(sent)
  await expect(toast(alice)).toContainText("Your changes weren't saved")
  await expect(levels).toBeVisible()
})
