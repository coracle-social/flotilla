import {expect} from "@playwright/test"
import type {Locator, Page} from "@playwright/test"

/** What a spec names on screen. A locator more than one spec reaches for belongs here. */

export const dialog = (page: Page, title: string) =>
  page.getByRole("dialog", {name: title, exact: true})

// The modal on top, for one with no heading of its own or one pushed over another.
export const topDialog = (page: Page) => page.getByRole("dialog").last()

// Named rather than counted, since a card is free to put a join of its own above it.
export const emojiButton = (scope: Locator) => scope.getByRole("button", {name: "Add a reaction"})

// Named after the noun it acts on, as "Article actions", "Event actions" and so on.
export const menuButton = (scope: Locator) => scope.getByRole("button", {name: / actions$/})

// The picker is a web component with an open shadow root, and searching avoids its category tabs.
export const pickEmoji = async (page: Page, opener: Locator, annotation: string) => {
  await opener.click()

  const picker = page.locator("emoji-picker").filter({visible: true})

  // Tippy keeps a hidden popover mounted through its fade, so the last card's picker is still up.
  await expect(picker).toHaveCount(1)

  // A result's label joins the emoji's name, its annotation and every shortcode.
  await picker.locator("input.search").fill(annotation)
  await picker
    .getByRole("option", {name: new RegExp(annotation)})
    .first()
    .click()
}

// Home's activity and network feeds are two tabs in one card, the activity one labelled Recent.
export const homeFeed = (page: Page) => page.getByRole("region", {name: "Recent"})

// The network tab asks every follow's relays for their posts only once it is open.
export const openNetworkTab = (feed: Locator) => feed.getByRole("button", {name: "Network"}).click()

// Every home feed filter carries a count, so its name is the label and a number.
export const homeFeedFilter = (scope: Locator, label: string) =>
  scope.getByRole("button", {name: new RegExp(`^${label} \\d+$`)})

// RelayItem draws a card, in a relay list and in the picker pushed over it alike.
export const relayCard = (scope: Locator, name: string) =>
  scope.locator(".card").filter({hasText: name})

// PollOption renders an option as a small card carrying its label, its count and its progress bar.
export const pollOption = (scope: Locator | Page, label: string) =>
  scope.locator(".card-sm").filter({hasText: label})

export const pageBar = (page: Page) => page.locator('[data-component="PageBar"]')

export const openRoomDetail = (page: Page) =>
  pageBar(page).getByRole("button", {name: "Room details"}).click()

export const roomLink = (page: Page, name: string) =>
  page.locator(".space-menu__scroll").getByRole("link", {name})

// One toast at a time — src/app/navigation/toast.ts holds a single writable — so this is the toast.
export const toast = (page: Page) => page.getByRole("alert")

// FieldInline, RoomDetail and EventInfo all lay a labelled control out as a single row.
export const settingRow = (page: Page, label: string) =>
  page.locator("div.items-center.justify-between").filter({hasText: label})

export const settingToggle = (page: Page, label: string) =>
  settingRow(page, label).getByRole("checkbox")

export const composer = (page: Page) => page.locator(".chat-editor textarea")

// The textarea can't style its own text, so entities are marked in an overlay laid out the same way under it.
export const composerMarks = (page: Page) => page.locator(".chat-editor .composer-overlay mark")

// Only the conversation composer has a disabled state; a room's is usable as soon as it renders.
export const composerEnabled = (page: Page) =>
  expect(page.locator(".room__compose .chat-editor")).toHaveAttribute("aria-disabled", "false")

export const composerDisabled = (page: Page) =>
  expect(page.locator(".room__compose .chat-editor")).toHaveAttribute("aria-disabled", "true")

// The + at the start of the composer. A room's opens the create menu; a conversation's is the picker.
export const composerAddButton = (page: Page) =>
  page.locator(".room__compose").getByRole("button", {name: /^Attach/})

// The send button carries the shortcut it advertises, which differs by platform.
export const sendButton = (page: Page) => page.locator("button[data-tip$='enter to send']")

export const timeline = (page: Page) => page.locator(".room__content")

// .room__content is column-reverse, so the message at the bottom of the room is first in the dom.
export const messages = (page: Page) => page.locator(".room__item")

export const message = (page: Page, text: string) => messages(page).filter({hasText: text})

export const messageActions = (page: Page, text: string) =>
  message(page, text).locator(".room__item-actions button")

export const openMessageMenu = (page: Page, text: string) =>
  message(page, text).getByRole("button", {name: "More options"}).click()

export const bubble = (page: Page, text: string) =>
  page.locator(".conversation-bubble").filter({hasText: text})

// Clicking a composer that already holds the caret would collapse the selection an edit types over.
export const send = async (page: Page, content: string) => {
  const editor = composer(page)

  await expect(editor).toBeVisible()

  const elsewhere = await editor.evaluate(el => el !== document.activeElement)

  if (elsewhere) {
    await editor.click()
  }

  await editor.pressSequentially(content)

  // On a touch device Enter makes a newline, and the button sends.
  const isTouch = await editor.evaluate(() => document.documentElement.ontouchstart !== undefined)

  if (isTouch) {
    await sendButton(page).click()
  } else {
    await editor.press("Enter")
  }
}

export const chatList = (page: Page) => page.locator(".secondary-nav .overflow-auto")

// One conversation in the sidebar list is one button; nothing inside it is one.
export const chatItems = (page: Page) => chatList(page).locator("button")

// A muted conversation draws a faded bell in its row, where an unread one draws a dot.
export const mutedChatBell = (item: Locator) => item.locator("div.shrink-0.opacity-50")

// The composer in a form, such as a post, a thread or a comment, rather than the one under a room.
export const noteEditor = (scope: Locator | Page) => scope.locator(".note-editor textarea")

// A date as the browser formatted it. The options mirror dateFormatter in @welshman/lib.
export const longDate = (page: Page, seconds: number) =>
  page.evaluate(
    ts =>
      new Intl.DateTimeFormat(undefined, {year: "numeric", month: "long", day: "numeric"}).format(
        new Date(ts * 1000),
      ),
    seconds,
  )
