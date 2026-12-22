import {createHash} from "node:crypto"
import type {Locator, Page} from "@playwright/test"
import {HOUR, MINUTE, MONTH, now, uniq} from "@welshman/lib"
import {FOLLOWS, NOTE, PROFILE, STATUS, getLnUrl, makeEvent, toMsats} from "@welshman/util"
import type {SignedEvent} from "@welshman/util"
import {
  MuteList,
  Note,
  PinList,
  Profile,
  Reaction,
  ZapReceipt,
  ZapRequest,
  displayPubkey,
} from "@welshman/domain"
import {
  DEFAULT_BLOSSOM_ORIGIN,
  GIF,
  WEBP,
  dialog,
  expect,
  getPublished,
  getPublishedEvents,
  homeFeed,
  homeFeedFilter,
  makeTestUser,
  message,
  mockBlossom,
  noteEditor,
  openNetworkTab,
  profilePath,
  roomPath,
  spacePath,
  test,
  toast,
  topDialog,
  users,
} from "../harness"
import type {Harness} from "../harness"

// The Reputation and Spaces panels only exist above tailwind's xl breakpoint, where 1280 sits.
const DESKTOP = {viewport: {width: 1440, height: 900}}

// uploadFile appends the extension when the descriptor's url carries none, as the mock's never does.
const uploadedUrl = (body: Buffer, extension: string) =>
  `${DEFAULT_BLOSSOM_ORIGIN}/${createHash("sha256").update(body).digest("hex")}.${extension}`

// The page's own region, so an assertion about an avatar isn't satisfied by the copy the nav renders.
const pageContent = (page: Page) => page.locator(".page__content")

// ProfileTrust and ProfileSharedSpaces are rendered twice, stacked for narrow viewports and here.
const sidebar = (page: Page) => page.locator("aside")

// A space path redirects as the page mounts, and modal.ts closes every open modal on navigation.
const enteredSpace = (page: Page) => expect(page).toHaveURL(new RegExp("/spaces/[^/]+/."))

// Search is a dialog the nav opens rather than a page of its own.
const openSearch = (page: Page) => page.locator('.primary-nav button[data-tip="Search"]').click()

const searchTerm = (page: Page) => page.getByPlaceholder("Search your spaces...")

const searchResults = (page: Page) => topDialog(page).locator(".card.card-interactive")

const notes = (page: Page) => pageContent(page).locator(".cv.card")

const entries = (page: Page) => pageContent(page).locator('[data-component="NoteEntry"]')

// A handle to a seeded event, which only reads once seed() has drained its queue.
type Seeded = {readonly id: string; readonly event: SignedEvent}

// PeopleItem renders its link twice, once for each breakpoint; the wide one comes first.
const viewProfile = (card: Locator) => card.getByRole("link", {name: "View Profile"}).first()

// The nav keeps the app in memory, so a profile the last page loaded is there when the feed draws.
const goHome = (page: Page) => page.locator('.primary-nav [data-tip="Home"]').click()

const wordInput = (page: Page) => page.getByPlaceholder("Add a word or phrase to mute...")

// A word is drawn as a badge, and one word can be part of another.
const wordBadge = (page: Page, word: string) =>
  page.locator(".badge").filter({has: page.getByText(word, {exact: true})})

// Someone alice follows who is in none of her spaces, so his notes reach her through his relay list.
const dave = makeTestUser("dave")

const bobNote = "the tide turned early this morning"
const daveNote = "free sats for the first hundred replies"

// Alice follows bob and dave and mutes a word, so only dave's name can bring the mute into play.
const seedMutedName = (
  seed: Harness["seed"],
  word: string,
  profile?: {name: string; nip05?: string},
) =>
  seed(({relay, open, user, at}) => {
    const space = relay("space")
    const indexer = open("indexer")
    const outbox = open("outbox")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    // Somewhere she writes and nowhere she reads, which is what lets her client identify to it.
    indexer.relayList(user.alice, {
      read: [space.url, indexer.url],
      write: [space.url, indexer.url, outbox.url],
    })
    indexer.follows(user.alice, [user.bob, dave])
    indexer.event(user.alice, () =>
      indexer.kind(MuteList).writer().addPublic(["word", word]).renderTemplate(),
    )

    indexer.relayList(user.bob, {read: [outbox.url], write: [outbox.url]})
    indexer.relayList(dave, {read: [outbox.url], write: [outbox.url]})
    outbox.profile(user.bob, {name: "Bob Barker"})

    if (profile) {
      outbox.profile(dave, profile)
    }

    outbox.note(user.bob, bobNote, at(30, MINUTE))
    outbox.note(dave, daveNote, at(20, MINUTE))
  })

test("US-074 find a person", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Barnacle"})
    space.relayList(user.bob)
  })

  const page = await as(users.alice, spacePath(scenario.space("space").url), {context: DESKTOP})
  const bobCard = searchResults(page).filter({hasText: "Bob Barnacle"})

  await enteredSpace(page)
  await openSearch(page)
  await searchTerm(page).fill("Barnacle")

  await expect(bobCard).toHaveCount(1)

  await viewProfile(bobCard).click()

  await expect(page).toHaveURL(new RegExp(`${profilePath(users.bob.pubkey)}$`))
  await expect(page.getByRole("heading", {name: "Bob Barnacle"})).toBeVisible()
})

test("US-075 view someone's profile", async ({seed, as}) => {
  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")
    const other = relay("other")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    // A second space alice does not belong to, so "Member" is a claim about the overlap.
    other.room("lounge", {name: "Lounge"})
    other.join(user.bob, "lounge")

    space.event(user.bob, () =>
      space
        .kind(Profile)
        .writer()
        .setName("Bob Barnacle")
        .setAbout("Deckhand, dockside cook, and keeper of the ship's cat.")
        .renderTemplate(),
    )

    space.event(
      user.bob,
      makeEvent(STATUS, {
        content: "Scrubbing the decks",
        tags: [
          ["d", "general"],
          ["r", "https://bobbarnacle.example/decks"],
        ],
      }),
    )

    space.relayList(user.bob)

    space.member(user.carol)
    space.profile(user.carol, {name: "Carol Cutter"})
    // An expired status is one its author asked relays to stop serving.
    space.event(
      user.carol,
      makeEvent(STATUS, {
        content: "Ashore until spring",
        tags: [
          ["d", "general"],
          ["expiration", String(at(1, HOUR))],
        ],
      }),
    )
    space.relayList(user.carol)
  })

  const space = scenario.space("space")
  const other = scenario.space("other")
  const page = await as(users.alice, profilePath(users.bob.pubkey), {context: DESKTOP})
  const region = pageContent(page)

  await expect(page.getByRole("heading", {name: "Bob Barnacle"})).toBeVisible()
  await expect(region.getByText("Deckhand, dockside cook")).toBeVisible()
  await expect(region.getByRole("link", {name: "Scrubbing the decks"})).toHaveAttribute(
    "href",
    "https://bobbarnacle.example/decks",
  )

  const spaces = sidebar(page).locator(".card.card-sm").filter({hasText: "Spaces"})
  const spaceLink = spaces.locator(`a[href="${spacePath(space.url)}"]`)
  const otherLink = spaces.locator(`a[href="${spacePath(other.url)}"]`)

  await expect(spaceLink).toContainText("Member")
  await expect(otherLink).toBeVisible()
  await expect(otherLink).not.toContainText("Member")

  await page.goto(profilePath(users.carol.pubkey))

  await expect(page.getByRole("heading", {name: "Carol Cutter"})).toBeVisible()
  await expect(region.getByText("Ashore until spring")).toHaveCount(0)
})

test("US-076 follow and unfollow", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Barnacle"})
    space.relayList(user.alice)
    space.relayList(user.bob)
  })

  const {url} = scenario.space("space")
  const page = await as(users.alice, profilePath(users.bob.pubkey), {context: DESKTOP})
  const follow = page.getByRole("button", {name: "Follow", exact: true})
  const unfollow = page.getByRole("button", {name: "Unfollow", exact: true})

  await expect(follow).toBeVisible()

  await follow.click()

  await expect(unfollow).toBeVisible()

  // A kind 3 replaces only a kind 3 older than it, so the two writes need separate seconds.
  const followedAt = now()

  while (now() === followedAt) {
    await page.waitForTimeout(50)
  }

  await unfollow.click()

  await expect(follow).toBeVisible()

  // The label flips on the optimistic write, so the frame can still be in flight after it.
  await expect.poll(() => getPublishedEvents(page.context(), FOLLOWS).length).toBe(2)

  // The dialog is how most of the app reaches a profile, so the control has to be there too.
  await page.goto(`${spacePath(url)}/about`)

  const preview = page
    .locator(".card.card-interactive")
    .filter({hasText: "Bob Barnacle"})
    .locator("button[aria-label]")
    .first()

  await preview.click()

  const profile = dialog(page, "Profile details")

  await profile.getByRole("button", {name: "Follow", exact: true}).click()

  await expect(profile.getByRole("button", {name: "Unfollow", exact: true})).toBeVisible()
})

test("US-078 edit your own profile", async ({seed, as}) => {
  const newAvatar = uploadedUrl(WEBP, "webp")
  const newBanner = uploadedUrl(GIF, "gif")

  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.event(user.alice, () =>
      space
        .kind(Profile)
        .writer()
        .setName("Alice Anderson")
        .setAbout("Ship's navigator.")
        .renderTemplate(),
    )
    space.relayList(user.alice)
  })

  const page = await as(users.alice, profilePath(users.alice.pubkey), {context: DESKTOP})

  await mockBlossom(page.context(), {server: DEFAULT_BLOSSOM_ORIGIN})

  const region = pageContent(page)
  const edit = page.getByRole("button", {name: "Edit profile"})

  await edit.click()

  const form = page.locator("form").first()
  const nickname = form.getByRole("textbox", {name: "Nickname"})
  const about = form.locator("textarea")
  const picker = page.locator('label[aria-label="Drag and drop files here."]')

  await expect(nickname).toHaveValue("Alice Anderson")

  await nickname.fill("Alice Anchor")
  await about.fill("Ship's navigator and part-time cartographer.")
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(page.getByRole("alert")).toContainText("Your profile has been updated!")
  await expect(page.getByRole("heading", {name: "Alice Anchor"})).toBeVisible()
  await expect(region.getByText("part-time cartographer")).toBeVisible()

  await edit.click()

  const avatarChooser = page.waitForEvent("filechooser")

  await picker.click()
  await (
    await avatarChooser
  ).setFiles({
    name: "avatar.webp",
    mimeType: "image/webp",
    buffer: WEBP,
  })

  await expect.poll(() => picker.getAttribute("style")).toContain(newAvatar)

  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(region.locator(`img[src="${newAvatar}"]`).last()).toBeVisible()

  const bannerChooser = page.waitForEvent("filechooser")

  await page.getByRole("button", {name: "Change banner"}).click()
  await (await bannerChooser).setFiles({name: "banner.gif", mimeType: "image/gif", buffer: GIF})

  await expect(page.getByRole("alert")).toContainText("Banner updated.")
  await expect(region.locator(`img[src="${newBanner}"]`)).toBeVisible()
})

test("US-134 write a public post", async ({seed, as}) => {
  const post = "the wind has finally turned"

  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.profile(user.alice, {name: "Alice Anderson"})
    space.relayList(user.alice)
  })

  const page = await as(users.alice, profilePath(users.alice.pubkey), {context: DESKTOP})

  await page.getByRole("button", {name: "Create post"}).click()

  const composer = topDialog(page)

  await expect(composer.getByText("Create a Public Post")).toBeVisible()

  await noteEditor(composer).click()
  await noteEditor(composer).pressSequentially(post)
  await composer.getByRole("button", {name: "Post"}).click()

  await expect(toast(page)).toContainText("Your post has been published!")

  await toast(page).getByRole("button", {name: "View it"}).click()

  await expect(dialog(page, "Note")).toContainText(post)

  await expect
    .poll(() =>
      uniq(
        getPublished(page.context())
          .filter(({event}) => event.content === post)
          .map(({url}) => url),
      ),
    )
    .toEqual([scenario.space("space").url])

  // The same composer is how a post starts from home, out of the feed it posts into.
  await page.goto("/home")

  const feed = page.getByRole("region", {name: "Recent"})

  await feed.getByRole("button", {name: "Create post"}).click()

  await expect(topDialog(page).getByText("Create a Public Post")).toBeVisible()
})

test("US-082 mute an account", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Barnacle", about: "Dockside cook."})
    space.relayList(user.alice)
    space.relayList(user.bob)

    space.event(
      user.bob,
      makeEvent(NOTE, {content: "Salt on the rigging this morning", created_at: at(2, HOUR)}),
    )

    space.event(
      user.bob,
      makeEvent(NOTE, {content: "The gulls have taken the mainsail", created_at: at(1, HOUR)}),
    )
  })

  const page = await as(users.alice, "/settings/content", {context: DESKTOP})
  const badge = page.locator(".badge").filter({hasText: "Bob Barnacle"})
  const save = page.getByRole("button", {name: "Save Changes"})

  // Typed slower than the search's own debounce, since the profile only arrives after a pause.
  await page
    .getByPlaceholder("Search for profiles or paste a pubkey...")
    .pressSequentially("Bob Barnacle", {delay: 700})

  const suggestion = page.locator(".suggestions__item").filter({hasText: "Bob Barnacle"})

  await expect(suggestion).toBeVisible()

  await suggestion.click()

  await expect(badge).toBeVisible()

  await save.click()

  await expect(page.getByRole("alert")).toContainText("Your settings have been saved!")

  // Through the nav rather than a fresh navigation, so this is what the publishing client believes.
  const openBobsProfile = async () => {
    await openSearch(page)
    await searchTerm(page).fill("Barnacle")

    const card = searchResults(page).filter({hasText: "Bob Barnacle"})

    await expect(card).toHaveCount(1)
    await viewProfile(card).click()
    await expect(page).toHaveURL(new RegExp(`${profilePath(users.bob.pubkey)}$`))
  }

  await openBobsProfile()

  const list = notes(page)

  // The page is about one person, so it says he is muted rather than listing his notes collapsed.
  await expect(pageContent(page).getByText("You have muted this person.")).toBeVisible()
  await expect(list).toHaveCount(0)

  await page.goto("/settings/content")

  await expect(badge).toBeVisible()

  await badge.getByRole("button").first().click()

  await expect(badge).toHaveCount(0)

  await save.click()

  await expect(page.getByRole("alert")).toContainText("Your settings have been saved!")

  await openBobsProfile()

  await expect(list).toHaveCount(2)
  await expect(pageContent(page).getByText("Salt on the rigging this morning")).toBeVisible()
  await expect(pageContent(page).getByText("The gulls have taken the mainsail")).toBeVisible()
})

test("US-220 a mute from another device applies without a reload", async ({seed, as}) => {
  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.profile(user.bob, {name: "Bob Barnacle"})
    space.relayList(user.alice)
    space.relayList(user.bob)

    space.event(
      user.bob,
      makeEvent(NOTE, {content: "Salt on the rigging this morning", created_at: at(1, HOUR)}),
    )
  })

  const phone = await as(users.alice, profilePath(users.bob.pubkey))
  const laptop = await as(users.alice, profilePath(users.bob.pubkey), {context: DESKTOP})

  await expect(pageContent(phone).getByText("Salt on the rigging this morning")).toBeVisible()

  await pageContent(laptop).getByRole("button", {name: "Profile actions"}).click()
  await laptop.getByRole("button", {name: "Mute User"}).click()

  await expect(toast(laptop)).toContainText("You have muted this person.")
  await expect(pageContent(phone).getByText("You have muted this person.")).toBeVisible()
})

test("US-079 read a person's notes", async ({seed, as}) => {
  let carolNote!: Seeded
  let pinned!: Seeded

  await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")
    space.join(user.carol, "general")
    space.profile(user.alice, {name: "Alice Anderson"})
    space.profile(user.carol, {name: "Carol Cutter"})
    space.relayList(user.alice)
    space.relayList(user.carol)

    carolNote = space.event(
      user.carol,
      makeEvent(NOTE, {content: "Anyone seen the tide charts?", created_at: at(4, HOUR)}),
    )

    // Older than the feed's first window, so the pin is fetched by id while the feed only pages to it.
    pinned = space.event(
      user.alice,
      makeEvent(NOTE, {content: "PINNED how to read a tide chart", created_at: at(2, MONTH)}),
    )

    space.event(
      user.alice,
      makeEvent(NOTE, {content: "MIDDLE rigging notes from this morning", created_at: at(2, HOUR)}),
    )

    space.event(
      user.alice,
      makeEvent(NOTE, {content: "NEWEST the wind has finally turned", created_at: at(1, HOUR)}),
    )

    // Older than the window the feed opens with, so reaching it is the feed paging backwards.
    space.event(
      user.alice,
      makeEvent(NOTE, {content: "OLDEST from the spring refit", created_at: at(8, MONTH)}),
    )

    // A reply to carol, which the list draws under her note.
    space.event(
      user.alice,
      () =>
        space
          .kind(Note)
          .writer()
          .setParent(carolNote.event)
          .setContent("REPLY they are in the chart drawer")
          .renderTemplate(),
      at(90, MINUTE),
    )

    space.event(user.alice, () =>
      space.kind(PinList).writer().pinPublicly(["e", pinned.id]).renderTemplate(),
    )
  })

  const page = await as(users.bob, profilePath(users.alice.pubkey), {context: DESKTOP})
  const list = notes(page)

  await expect(list.filter({hasText: "NEWEST"})).toBeVisible()
  await expect(list.filter({hasText: "MIDDLE"})).toBeVisible()

  // The pin outranks the newer notes.
  await expect(list.first()).toContainText("PINNED")
  await expect(list.filter({hasText: "PINNED"})).toHaveCount(1)

  // Nothing is scrolled here: the feed keeps widening its window until the page is full.
  await expect(list.filter({hasText: "OLDEST"})).toBeVisible()

  // A reply is drawn in the entry of the note it answers rather than as a card of its own.
  const answered = entries(page).filter({hasText: "Anyone seen the tide charts?"})

  await expect(answered).toHaveCount(1)
  await expect(answered).toContainText("REPLY they are in the chart drawer")
  await expect(list.filter({hasText: "REPLY they are in the chart drawer"})).toHaveCount(0)
})

test("US-170 mute words and read the network without them", async ({seed, as}) => {
  const scenario = await seed(({relay, open, user, at}) => {
    const space = relay("space")
    const indexer = open("indexer")
    const outbox = open("outbox")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    indexer.relayList(user.alice, {
      read: [space.url, indexer.url],
      write: [space.url, indexer.url, outbox.url],
    })
    indexer.follows(user.alice, [user.bob])
    indexer.relayList(user.bob, {read: [outbox.url], write: [outbox.url]})
    outbox.profile(user.bob, {name: "Bob Barker"})

    // A word matches whole and in any case or alphabet, so a longer word holding it is left alone.
    outbox.note(user.bob, "you ASS!", at(40, MINUTE))
    outbox.note(user.bob, "first class all the way", at(30, MINUTE))
    outbox.note(user.bob, "мой кот спит", at(20, MINUTE))
    outbox.note(user.bob, "смотри, котик", at(10, MINUTE))

    space.message(user.bob, "general", "what a pain in the ass", at(5, MINUTE))
  })

  const page = await as(users.alice, "/settings/content")

  for (const word of ["ass", "кот"]) {
    await wordInput(page).fill(word)
    await wordInput(page).press("Enter")
    await expect(wordBadge(page, word)).toBeVisible()
  }

  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(toast(page)).toContainText("Your settings have been saved!")

  await goHome(page)

  const feed = homeFeed(page)

  await openNetworkTab(feed)

  // The count holds every note the feed found, so one missing from the cards was left out rather than late.
  await expect(homeFeedFilter(feed, "Notes")).toHaveAccessibleName("Notes 4")
  await expect(feed.getByText("first class all the way")).toBeVisible()
  await expect(feed.getByText("смотри, котик")).toBeVisible()
  await expect(feed.getByText("you ASS!")).toHaveCount(0)
  await expect(feed.getByText("мой кот спит")).toHaveCount(0)

  // Muted words reach only what the network shows, never a space.
  await page.goto(roomPath(scenario.space("space").url, "general"))

  await expect(message(page, "what a pain in the ass")).toBeVisible()
})

// FEED-10: the muted-words field adds a word only on Enter, so Save drops one still being typed
test.fail("US-170 keep a muted word that was typed but not entered", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/content")

  await wordInput(page).fill("ass")
  await wordInput(page).press("Enter")
  await expect(wordBadge(page, "ass")).toBeVisible()

  // Save is in reach once one word is entered, and it is the obvious way to finish the last one.
  await wordInput(page).fill("кот")
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(toast(page)).toContainText("Your settings have been saved!")

  await page.reload()

  await expect(wordBadge(page, "ass")).toBeVisible()
  await expect(wordBadge(page, "кот")).toBeVisible()
})

test("US-171 leave out a note by someone whose name has a muted word", async ({seed, as}) => {
  await seedMutedName(seed, "giveaway", {name: "Crypto Giveaway"})

  // His profile page loads his name, so the feed has it before it draws his note.
  const page = await as(users.alice, profilePath(dave.pubkey))

  await expect(page.getByRole("heading", {name: "Crypto Giveaway"})).toBeVisible()

  await goHome(page)

  const feed = homeFeed(page)

  await openNetworkTab(feed)

  await expect(homeFeedFilter(feed, "Notes")).toHaveAccessibleName("Notes 2")
  await expect(feed.getByText(bobNote)).toBeVisible()
  await expect(feed.getByText(daveNote)).toHaveCount(0)
})

test("US-171 hide a note whose author's name arrives after it is drawn", async ({
  seed,
  as,
  harness,
}) => {
  const scenario = await seedMutedName(seed, "giveaway")
  const page = await as(users.alice, "/home")
  const feed = homeFeed(page)
  const card = feed.locator('[data-component="NoteEntry"]').filter({hasText: daveNote})

  await openNetworkTab(feed)

  // Dave has no name yet, so his note is drawn under his key.
  await expect(card.getByRole("button", {name: displayPubkey(dave.pubkey)})).toBeVisible()

  const named = await dave.signer.sign(
    makeEvent(PROFILE, {content: JSON.stringify({name: "Crypto Giveaway"})}),
  )

  // The feed asks again for a profile it didn't find, so the name reaches the card it already drew.
  await harness.relayServer.publish(scenario.open("outbox").url, named)

  await expect(feed.getByText("This person's name contains a word you muted.")).toBeVisible()
  await expect(feed.getByText(daveNote)).toHaveCount(0)
})

// FEED-4: the name check tests the whole NIP-05 address, so a muted word matches its domain
test.fail("US-171 a muted word leaves a NIP-05 domain alone", async ({seed, as}) => {
  await seedMutedName(seed, "primal", {name: "Dave Diver", nip05: "dave@primal.net"})

  const page = await as(users.alice, profilePath(dave.pubkey))

  await expect(page.getByRole("heading", {name: "Dave Diver"})).toBeVisible()

  await goHome(page)

  const feed = homeFeed(page)

  await openNetworkTab(feed)

  await expect(homeFeedFilter(feed, "Notes")).toHaveAccessibleName("Notes 2")
  await expect(feed.getByText(bobNote)).toBeVisible()
  await expect(feed.getByText(daveNote)).toBeVisible()
})

// FEED-5: the network feed checks only a card's main note, so a muted follow's reply brings in the note it answers
test.fail(
  "US-172 a muted follow's reply brings no stranger's note into the network",
  async ({seed, as}) => {
    const eve = makeTestUser("eve")
    const answered = "the ferry is running late again"
    const named = "the pier lights are out"

    await seed(({relay, open, user, at}) => {
      const space = relay("space")
      const indexer = open("indexer")
      const outbox = open("outbox")

      space.room("general", {name: "General"})
      space.join(user.alice, "general")

      indexer.relayList(user.alice, {
        read: [space.url, indexer.url],
        write: [space.url, indexer.url, outbox.url],
      })
      indexer.follows(user.alice, [user.bob, user.carol])
      indexer.event(user.alice, () =>
        indexer.kind(MuteList).writer().mutePublicly(user.carol.pubkey).renderTemplate(),
      )

      for (const author of [user.bob, user.carol, eve]) {
        indexer.relayList(author, {read: [outbox.url], write: [outbox.url]})
      }

      outbox.profile(user.bob, {name: "Bob Barker"})
      outbox.profile(user.carol, {name: "Carol Carlson"})
      outbox.profile(eve, {name: "Eve Stranger"})

      // Eve is nobody alice follows, so only an answer from a follow can bring her notes in.
      const forBob = outbox.note(eve, answered, at(3, HOUR))
      const forCarol = outbox.note(eve, named, at(3, HOUR))

      outbox.event(
        user.bob,
        () =>
          outbox
            .kind(Note)
            .writer()
            .setParent(forBob.event)
            .setContent("ten minutes so far")
            .renderTemplate(),
        at(1, HOUR),
      )
      outbox.event(
        user.carol,
        () =>
          outbox
            .kind(Note)
            .writer()
            .setParent(forCarol.event)
            .setContent("since sunday")
            .renderTemplate(),
        at(1, HOUR),
      )
    })

    const page = await as(users.alice, "/home")
    const feed = homeFeed(page)

    await openNetworkTab(feed)

    await expect(homeFeedFilter(feed, "Replies")).toHaveAccessibleName("Replies 2")
    await expect(feed.getByText(answered)).toBeVisible()
    await expect(feed.getByText(named)).toHaveCount(0)
  },
)

// FEED-9: home skips the mute check for zap receipts
test.fail("US-172 a muted person's zap stays off home", async ({seed, as}) => {
  const provider = makeTestUser("zapper")
  const lnurl = getLnUrl("alice@zap.test")!
  const note = "the slipway is clear for the regatta"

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
    indexer.event(user.alice, () =>
      indexer.kind(MuteList).writer().mutePublicly(user.carol.pubkey).renderTemplate(),
    )

    indexer.relayList(user.bob, {read: [outbox.url], write: [outbox.url]})
    indexer.relayList(user.carol, {read: [outbox.url], write: [outbox.url]})
    outbox.profile(user.bob, {name: "Bob Barker"})
    outbox.profile(user.carol, {name: "Carol Carlson"})

    const mine = outbox.note(user.alice, note, at(2, HOUR))

    outbox.event(
      user.bob,
      () => outbox.kind(Reaction).writer().setEvent(mine.event).setContent("+").renderTemplate(),
      at(1, HOUR),
    )

    // A receipt is signed by the recipient's lightning provider and names the zapper in its P tag.
    outbox.event(
      provider,
      async () => {
        const request = await user.carol.signer.sign({
          ...(await outbox
            .kind(ZapRequest)
            .writer()
            .setAmount(toMsats(500))
            .setLnurl(lnurl)
            .setRecipient(user.alice.pubkey)
            .setEvent(mine.event)
            .renderTemplate()),
          created_at: at(1, HOUR),
        })

        return outbox
          .kind(ZapReceipt)
          .writer()
          .setBolt11("lnbc5000n1pcarol")
          .setDescription(JSON.stringify(request))
          .setRecipient(user.alice.pubkey)
          .setEventId(mine.id)
          .addTags(["P", user.carol.pubkey])
          .renderTemplate()
      },
      at(1, HOUR),
    )
  })

  const page = await as(users.alice, "/home")
  const feed = homeFeed(page)

  // The reaction and the receipt come back from one relay in one response, so both are in by now.
  await expect(feed.getByText("reacted to your note")).toBeVisible()
  await expect(feed.getByText(note)).toHaveCount(1)
  await expect(feed.getByText("zapped this")).toHaveCount(0)
})
