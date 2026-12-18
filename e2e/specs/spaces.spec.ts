import {DAY, HOUR, int, sortBy} from "@welshman/lib"
import {
  CLASSIFIED,
  COMMENT,
  DELETE,
  EVENT_TIME,
  LONG_FORM,
  MESSAGE,
  PINBOARD,
  POLL,
  POLL_RESPONSE,
  REACTION,
  REPORT,
  ROOMS,
  THREAD,
  ZAP_GOAL,
  ZAP_RECEIPT,
} from "@welshman/util"
import type {Filter} from "@welshman/util"
import {isClientNegOpen, isClientReq} from "@welshman/net"
import type {Page} from "@playwright/test"
import type {SeededSpace} from "../harness"
import {expect, getTranscript, readCachedEvents, spacePath, test, users} from "../harness"

// A reload starts from what reached the database, so a spec about one waits for the room list there.
const cachedFirstSpace = async (page: Page, pubkey: string) => {
  const events = (await readCachedEvents(page, pubkey)).filter(event => event.kind === ROOMS)
  const newest = sortBy(event => -event.created_at, events)[0]

  return newest?.tags.find(tag => tag[0] === "r")?.[1]
}

// The rail shows icons and no text, so a row is read by the tooltip naming its relay.
const railSpaces = (page: Page) => page.locator(".primary-nav [data-drag-key]")

// A pointer drag is driven by coordinates, so a row is measured rather than located.
const railCenter = async (page: Page, index: number) => {
  const box = await railSpaces(page).nth(index).boundingBox()

  if (!box) {
    throw new Error(`The rail has no space at index ${index}`)
  }

  return {x: box.x + box.width / 2, y: box.y + box.height / 2}
}

const expectRailFirst = (page: Page, name: string) =>
  expect(railSpaces(page).first().locator("[data-tip]")).toHaveAttribute(
    "data-tip",
    new RegExp(`^${name}`),
  )

// A drop reorders the list in place and publishes behind it, so the copy on disk is the round trip.
const expectReordered = async (page: Page, pubkey: string, space: SeededSpace) => {
  await expectRailFirst(page, space.name)
  await expect.poll(() => cachedFirstSpace(page, pubkey)).toBe(space.url)
}

// A card on /spaces is found by its url, and says under it how membership works there.
const expectAdmission = async (page: Page, url: string, badge: string, hint: string | RegExp) => {
  const card = page.getByRole("button").filter({hasText: url})

  await expect(card).toContainText(badge)
  await expect(card).toContainText(hint)
}

test("US-009 browse and search spaces, and reorder your own", async ({seed, as}) => {
  const scenario = await seed(({relay, open, user}) => {
    const space = relay("space")
    const other = relay("other")
    const unsigned = relay("unsigned")
    const delegated = relay("delegated")

    // Two more cards come from typing a url: closed won't take a seeded member, and outbox isn't a space
    relay("closed")
    open("outbox")

    space.room("general", {name: "General"})
    other.room("lounge", {name: "Lounge"})
    unsigned.room("hall", {name: "Hall"})

    // Alice's own two spaces, declared in the order her room list should start out in
    space.join(user.alice, "general")
    other.join(user.alice, "lounge")

    // A space she hasn't joined only becomes browsable through somebody else's room list
    space.join(user.bob, "general")
    unsigned.join(user.bob, "hall")
    delegated.join(user.bob)
  })

  const space = scenario.space("space")
  const other = scenario.space("other")
  const unsigned = scenario.space("unsigned")
  const delegated = scenario.space("delegated")
  const closed = scenario.space("closed")
  const outbox = scenario.open("outbox")

  // Every test space states that only members can post, so each other label needs a document of its own.
  const relayInfo = {
    [delegated.url]: {limitation: {restricted_writes: false}},
    [closed.url]: {
      limitation: {payment_required: true},
      fees: {subscription: [{amount: 500, unit: "USD", period: int(30, DAY)}]},
    },
    [outbox.url]: {supported_nips: [1, 11, 29, 42], limitation: {}},
  }

  // The spaces page discovers unjoined spaces by pulling the room lists of its bootstrap pubkeys.
  const page = await as(users.alice, "/spaces", {
    env: {VITE_DEFAULT_PUBKEYS: users.bob.pubkey},
    relayInfo,
  })

  // The page is for spaces she hasn't joined. The ones she has are in the rail.
  await expect(page.getByText(unsigned.url)).toBeVisible()
  await expect(page.getByText(space.url)).toHaveCount(0)

  await expectAdmission(page, unsigned.url, "Restricted", "Only members can post")
  await expectAdmission(page, delegated.url, "Public", "Anyone can post")

  const term = page.getByPlaceholder("Search for spaces...")

  // A relay url typed into the search gets a card of its own
  await term.fill(closed.url)
  await expectAdmission(page, closed.url, "Paid", /5\.00 \/ month/)

  await term.fill(outbox.url)
  await expectAdmission(page, outbox.url, "Open", "Anyone can join")

  await term.fill("nothing by that name")

  await expect(page.getByText(unsigned.url)).toHaveCount(0)

  await term.fill("unsigned")
  await page.getByRole("button").filter({hasText: unsigned.url}).click()

  await expect(page.getByRole("button", {name: "Join Space"})).toBeVisible()

  // Reordering by dragging, which lives in her room list and so outlives the page
  await page.goto("/spaces")

  await expectRailFirst(page, space.name)

  const start = await railCenter(page, 0)
  const end = await railCenter(page, 1)

  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, {steps: 5})

  // The rows flip into their new slots over 300ms, and one more move reads the settled list.
  await page.waitForTimeout(400)
  await page.mouse.move(end.x, end.y + 1)
  await page.mouse.up()

  await expectReordered(page, users.alice.pubkey, other)

  await page.reload()

  await expectRailFirst(page, other.name)
})

test("US-010 join a space from an invite link", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")
    const other = relay("other")

    space.room("general", {name: "General"})
    other.room("lounge", {name: "Lounge"})
    space.join(user.alice, "general")
  })

  const other = scenario.space("other")
  const page = await as(users.alice, spacePath(other.url))

  // Arriving at a space she hasn't joined raises the join prompt on its own
  await expect(page.getByRole("button", {name: "Join Space"})).toBeEnabled()

  await page.goto("/spaces")
  await page.getByRole("button", {name: "Add Space"}).click()
  await page.getByRole("button", {name: /Join a space/}).click()

  // An absolute platform url is an off-origin navigation, and parseInviteLink reads query params.
  await page
    .locator("form")
    .filter({hasText: "Invite Link*"})
    .getByRole("textbox")
    .fill("https://app.flotilla.social/join?r=other.test&c=")

  await expect(page.getByText(other.url)).toBeVisible()

  await page.getByRole("button", {name: "Join Space"}).click()

  await expect(page.getByText("Welcome to the space!")).toBeVisible()
  await expect(page).toHaveURL(/\/spaces\/other\.test/)
})

test("US-011 request access when a space turns you away", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const closed = relay("closed")
    const space = relay("space")

    // The relay only registers a claim through the nip-86 method the invite dialog calls.
    closed.room("lobby", {name: "Lobby"})

    space.room("general", {name: "General"})
    space.join(user.admin, "general")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Barnacle"})
  })

  const closed = scenario.space("closed")
  const space = scenario.space("space")

  // Administering a relay is not the same as belonging to it.
  const admin = await as(users.admin, spacePath(closed.url) + "/about")

  await admin.locator("form").getByRole("button", {name: "Go back"}).click()
  await admin.getByRole("button", {name: /closed\.test/}).click()
  await admin.getByRole("button", {name: "Invite Members"}).click()

  const inviteLink = admin.locator("input[readonly]")

  await expect(inviteLink).toHaveValue(/[?&]c=\w/)

  const [, claim = ""] = (await inviteLink.inputValue()).match(/[?&]c=([^&]+)/) ?? []

  const alice = await as(users.alice, spacePath(closed.url))

  // Asking to join is refused for want of an invite code, so the prompt becomes a request
  await alice.getByRole("button", {name: "Join Space"}).click()

  await expect(alice.getByRole("button", {name: "Request Access"})).toBeVisible()

  // The refusal is only in memory, so she browses in-app and finds the card saying it too
  await alice.locator("form").getByRole("button", {name: "Go back"}).click()
  await alice.getByRole("link", {name: "All Spaces"}).click()
  await alice.getByPlaceholder("Search for spaces...").fill(closed.url)
  await expectAdmission(alice, closed.url, "Invite only", "Needs an invite code")

  // The prompt she dismissed stays dismissed, so she asks again from the space's menu
  await alice.getByRole("button").filter({hasText: closed.url}).click()

  await expect(alice).toHaveURL(/\/spaces\/closed\.test/)

  await alice.getByRole("button", {name: /closed\.test/}).click()
  await alice.getByRole("button", {name: "Join Space"}).click()
  await alice.getByRole("button", {name: "Request Access"}).click()

  const code = alice.locator("form").filter({hasText: "Invite code*"}).getByRole("textbox")

  await code.fill("NOTTHECODE")
  await alice.getByRole("button", {name: "Join Space"}).click()

  // The relay refused the code, so she is told and left asking
  await expect(alice.getByRole("alert")).toContainText("join request rejected")

  await code.fill(claim)
  await alice.getByRole("button", {name: "Join Space"}).click()

  // The correct code granted her access, so the space stops turning her away
  await expect(alice.getByRole("heading", {name: "Request Access"})).toHaveCount(0)
  await expect(alice.getByRole("button", {name: "Join Space"})).toBeEnabled()

  await alice.getByRole("button", {name: "Join Space"}).click()

  await expect(alice.getByText("Welcome to the space!")).toBeVisible()
  await expect(alice).toHaveURL(/\/spaces\/closed\.test/)

  // A member the admin bans is told why by the relay itself
  await admin.goto(spacePath(space.url) + "/about")

  const bobCard = admin
    .getByRole("button", {name: "View Bob Barnacle's profile"})
    .locator("xpath=..")

  await bobCard.getByRole("button").last().click()
  await admin.getByRole("button", {name: "Manage member"}).click()
  await admin.getByRole("radio", {name: /Ban from the space/}).check()
  await admin.getByRole("button", {name: "Ban member"}).click()

  await expect(admin.getByText("They've been banned from the space.")).toBeVisible()

  const bob = await as(users.bob, spacePath(space.url))

  await expect(bob.getByRole("heading", {name: "Access Error"})).toBeVisible()

  await bob.getByRole("button", {name: "Leave Space"}).click()

  await expect(bob).toHaveURL(/\/home/)
})

test("US-014 leave a space", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.bob, "general")
    space.message(user.bob, "general", "signing off for a while")
  })

  const space = scenario.space("space")
  const page = await as(users.bob, spacePath(space.url) + "/about")

  await page.getByRole("button", {name: /space\.test/}).click()
  await page.getByRole("button", {name: "Leave Space"}).click()

  await page.getByRole("button", {name: "Confirm"}).click()

  await expect(page).toHaveURL(/\/home/)

  // In-app rather than a fresh load: leaving is published in the background.
  await page.getByRole("link", {name: "All Spaces"}).click()

  await expect(railSpaces(page)).toHaveCount(0)
})

test("US-015 view a space's details", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.admin, "general")
    space.join(user.carol, "general")
    space.join(user.alice, "general")
    space.profile(user.alice, {name: "Alice Anchor"})
  })

  const space = scenario.space("space")

  // Contact and terms are nip-11 fields the test relays don't publish.
  const relayInfo = {
    [space.url]: {
      contact: "harbormaster@space.test",
      terms_of_service: "https://space.test/terms",
    },
  }

  const carol = await as(users.carol, spacePath(space.url) + "/about", {relayInfo})

  await expect(carol.getByRole("heading", {name: "space"})).toBeVisible()
  await expect(carol.getByText(/Throwaway relay/)).toBeVisible()
  await expect(carol.getByRole("link", {name: "Terms of Service"})).toBeVisible()

  // The relay's own details are with its connection, behind the space menu
  await carol.getByRole("button", {name: /space\.test/}).click()
  await carol.getByRole("button", {name: "Connection status"}).click()

  await expect(
    carol.getByRole("dialog", {name: "Connection status"}).getByText("harbormaster@space.test"),
  ).toBeVisible()
})

test("US-017 search across a space", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.room("random", {name: "Random"})
    space.join(user.alice, "general", "random")
    space.message(user.alice, "general", "the kraken surfaced at dawn", at(2, HOUR))
    space.message(user.alice, "random", "kraken jokes only in here", at(3, DAY))
  })

  const space = scenario.space("space")

  // The about page rather than a feed, since a result's own text can't be on the page behind it.
  const page = await as(users.alice, spacePath(space.url) + "/about")

  await page.locator(".secondary-nav").getByRole("button", {name: "Search"}).click()

  const term = page.getByPlaceholder("Search this space...")

  await term.fill("narwhal")

  await expect(page.getByText("No results found.")).toBeVisible()

  await term.fill("kraken")

  await expect(page.getByText("the kraken surfaced at dawn")).toBeVisible()

  await page.getByRole("button").filter({hasText: "kraken jokes only in here"}).click()

  await expect(page).toHaveURL(/\/spaces\/space\.test\/random\?at=/)
})

// What a space holds for its members, as opposed to who its members are and what its rooms are called.
const contentKinds = [
  MESSAGE,
  COMMENT,
  REACTION,
  DELETE,
  REPORT,
  POLL_RESPONSE,
  ZAP_RECEIPT,
  THREAD,
  POLL,
  ZAP_GOAL,
  EVENT_TIME,
  CLASSIFIED,
  PINBOARD,
  LONG_FORM,
]

// Every filter the page read this relay with, by REQ or by negentropy.
const readFilters = (page: Page, url: string): Filter[] =>
  getTranscript(page.context())
    .filter(entry => entry.url === url && entry.direction === "toRelay")
    .flatMap(({message}) => {
      if (isClientReq(message)) {
        const [, , ...filters] = message

        return filters
      }

      if (isClientNegOpen(message)) {
        return [message[2]]
      }

      return []
    })

const contentFilters = (page: Page, url: string) =>
  readFilters(page, url).filter(filter => filter.kinds?.some(kind => contentKinds.includes(kind)))

test("US-193 open a closed or paid space without asking it for what it won't serve", async ({
  seed,
  as,
}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")
    const closed = relay("closed")
    const other = relay("other")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    closed.room("lobby", {name: "Lobby"})
    other.room("lounge", {name: "Lounge"})
    other.join(user.bob, "lounge")
    other.message(user.bob, "lounge", "members only in here", at(1, HOUR))
  })

  const space = scenario.space("space")
  const closed = scenario.space("closed")
  const paid = scenario.space("other")

  const relayInfo = {
    [paid.url]: {
      limitation: {payment_required: true},
      fees: {subscription: [{amount: 500, unit: "USD", period: int(30, DAY)}]},
      payments_url: "https://other.test/pay",
    },
  }

  const page = await as(users.alice, spacePath(closed.url), {relayInfo})

  await expect(page.getByRole("button", {name: "Join Space"})).toBeVisible()

  // A refusal is read as one after a few seconds, so the page is given longer than that to ask.
  await page.waitForTimeout(5000)

  // Her own space is asked for its content by then, so an empty list below is a gate rather than a quiet page.
  expect(contentFilters(page, space.url)).not.toEqual([])
  expect(contentFilters(page, closed.url)).toEqual([])

  await page.goto(spacePath(paid.url))

  await expect(page.getByRole("dialog", {name: "Paid space"})).toBeVisible()

  await page.waitForTimeout(5000)

  expect(contentFilters(page, paid.url)).toEqual([])
})
