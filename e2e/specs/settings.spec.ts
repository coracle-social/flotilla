import {MINUTE} from "@welshman/lib"
import {APP_DATA, makeEvent} from "@welshman/util"
import type {Page} from "@playwright/test"
import {
  DUFFLEPUD_ORIGIN,
  dialog,
  expect,
  mockDufflepud,
  mockSpeech,
  openMessageMenu,
  openRoomDetail,
  relayCard,
  roomPath,
  settingToggle,
  spacePath,
  test,
  toast,
  topDialog,
  users,
} from "../harness"

// A handle to a seeded event, which only reads once seed() has drained its queue.
type Seeded = {readonly id: string}

// The relay picker is pushed over the list modal, so it is the only dialog in the dom.
const relayPicker = (page: Page) => topDialog(page)

// A toast clears after five seconds, which outlasts the batch a saved setting reaches disk in.
const waitForToastToClear = (page: Page) => expect(toast(page)).toHaveCount(0)

test("US-084 block a relay you never want used", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    // A relay is offered as a suggestion once its nip-11 document has been fetched.
    relay("other")

    space.room("general", {name: "General"})
    space.join(user.bob, "general")

    space.relayList(user.bob)
  })

  const page = await as(users.bob, "/settings/privacy")
  const blocked = page.getByRole("button", {name: /Blocked$/})

  await blocked.click()
  await dialog(page, "Blocked Relays").getByRole("button", {name: "Add Relays"}).click()
  await relayCard(relayPicker(page), "other.test").getByRole("button", {name: "Add Relay"}).click()
  await page.getByRole("button", {name: "Done"}).click()

  await expect(dialog(page, "Blocked Relays").getByText("other.test")).toBeVisible()

  await dialog(page, "Blocked Relays").getByRole("button", {name: "Go back"}).click()

  await expect(blocked).toContainText("1 Blocked")

  // It was the picker's only offer a moment ago, which is what makes its absence about the block.
  await blocked.click()
  await dialog(page, "Blocked Relays").getByRole("button", {name: "Add Relays"}).click()

  await expect(relayPicker(page).getByText("space.test")).toBeVisible()
  await expect(relayPicker(page).getByText("other.test")).toHaveCount(0)
})

test("US-086 configure alerts", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/alerts")

  const sound = settingToggle(page, "Play notification sounds")
  const alertTypes = page
    .locator("div.card")
    .filter({has: page.getByText("Defaults for all spaces")})

  await expect(sound).toBeChecked()

  const reminders = alertTypes.locator("div.items-center.gap-2:has(input[type=number])")

  await expect(reminders).toHaveCount(1)
  await expect(reminders.first().locator("input")).toHaveValue("5")

  // A reminder has to come before the event, so saving a zero is refused with an error.
  await page.getByRole("button", {name: "Add reminder"}).click()
  await reminders.nth(1).locator("input").fill("0")
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(page.getByRole("alert")).toContainText("at least a minute")

  await waitForToastToClear(page)

  await reminders.nth(1).locator("input").fill("1440")
  await page.getByRole("button", {name: "Add reminder"}).click()
  await reminders.nth(2).getByRole("button").click()

  await expect(reminders).toHaveCount(2)

  await sound.uncheck()
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(page.getByRole("alert")).toContainText("Your settings have been saved!")

  await waitForToastToClear(page)
  await page.reload()

  await expect(settingToggle(page, "Play notification sounds")).not.toBeChecked()
  await expect(reminders).toHaveCount(2)
  await expect(reminders.nth(1).locator("input")).toHaveValue("1440")
})

test("US-154 review the spaces and rooms that differ from your defaults", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const {url} = scenario.space("space")
  const page = await as(users.alice, roomPath(url, "general"))

  await openRoomDetail(page)
  await page.getByRole("button", {name: /^Notifications/}).click()

  const roomDialog = page.getByRole("dialog", {name: "Notifications", exact: true})

  await roomDialog.getByRole("button", {name: "Off", exact: true}).click()
  await roomDialog.getByRole("button", {name: "Save"}).click()

  // Saving waits on the relay and closes the dialog once it's taken, so leaving sooner drops it.
  await expect(roomDialog).toBeHidden()

  await page.goto("/settings/alerts")

  const overrides = page
    .locator("div.card")
    .filter({has: page.getByText("Space and room overrides")})
  // A room's row sits indented under its space's.
  const row = overrides.locator("div.pl-13").filter({hasText: "General"})

  // Off silences its messages, and event reminders keep their default.
  await expect(row).toContainText("Reminders only")

  await row.getByRole("button", {name: "Change"}).click()

  const changeDialog = page.getByRole("dialog", {name: "Notifications", exact: true})

  // Picking the level the room would get anyway removes its own setting when saved.
  const all = changeDialog.getByRole("button", {name: "All", exact: true})

  await all.click()

  await expect(all).toHaveAttribute("aria-pressed", "true")

  await changeDialog.getByRole("button", {name: "Save"}).click()

  await expect(row).toHaveCount(0)
  await expect(overrides).toContainText("None yet")
})

test("US-087 configure content display", async ({seed, as}) => {
  let picture!: Seeded

  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    picture = space.message(user.bob, "general", "https://images.test/sunset.png", at(40, MINUTE))

    space.relayList(user.alice)
  })

  const {url} = scenario.space("space")
  const page = await as(users.alice, "/settings/content")

  const hideSensitive = settingToggle(page, "Hide sensitive content?")
  const showMedia = settingToggle(page, "Show media?")

  await hideSensitive.uncheck()
  await showMedia.uncheck()
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(page.getByRole("alert")).toContainText("Your settings have been saved!")

  await waitForToastToClear(page)
  await page.goto(roomPath(url, "general"))

  const pictureMessage = page.locator(`[data-event="${picture.id}"]`)

  await expect(pictureMessage.getByRole("link", {name: "images.test/sunset.png"})).toBeVisible()
  await expect(pictureMessage.locator('img[src="https://images.test/sunset.png"]')).toHaveCount(0)

  await page.goto("/settings/content")

  await expect(settingToggle(page, "Hide sensitive content?")).not.toBeChecked()
})

test("US-089 configure privacy preferences", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/privacy")

  const auth = settingToggle(page, "Authenticate with unknown relays?")
  const usage = settingToggle(page, "Report usage?")

  await auth.check()
  await usage.uncheck()
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(page.getByRole("alert")).toContainText("Your settings have been saved!")

  await waitForToastToClear(page)
  await page.reload()

  await expect(settingToggle(page, "Authenticate with unknown relays?")).toBeChecked()
  await expect(settingToggle(page, "Report usage?")).not.toBeChecked()
})

test("US-089 use another Dufflepud server", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/privacy")
  const custom = "https://dufflepud.test"
  const requests: string[] = []

  await mockDufflepud(page.context(), {}, custom)

  page.on("request", request => requests.push(request.url()))

  await page.getByRole("textbox", {name: "Dufflepud server"}).fill(`${custom}/`)
  await page.getByRole("button", {name: "Save Changes"}).click()

  await expect(page.getByRole("alert")).toContainText("Your settings have been saved!")
  await expect.poll(() => requests).toContain(`${custom}/kv/checked`)

  await waitForToastToClear(page)

  requests.length = 0
  await page.reload()

  await expect(page.getByRole("textbox", {name: "Dufflepud server"})).toHaveValue(custom)
  await expect.poll(() => requests).toContain(`${custom}/kv/checked`)
  expect(requests.filter(url => url.startsWith(DUFFLEPUD_ORIGIN))).toEqual([])
})

test("US-090 change the app's appearance", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/content", {context: {colorScheme: "light"}})
  const body = page.locator("body")

  await page.getByRole("button", {name: "Dark", exact: true}).click()

  await expect(body).toHaveAttribute("data-theme", "dark")

  await page.getByRole("button", {name: "System", exact: true}).click()

  await expect(body).toHaveAttribute("data-theme", "light")

  // System means the device's, so changing the device's changes the app's.
  await page.emulateMedia({colorScheme: "dark"})

  await expect(body).toHaveAttribute("data-theme", "dark")

  await page.getByLabel("Style").selectOption("navy")

  await expect(body).toHaveAttribute("data-fl-theme", "navy")

  await page.reload()

  await expect(body).toHaveAttribute("data-fl-theme", "navy")

  // The slider saves as it is released, so the size never waits on the save bar.
  await page.getByLabel("Font size").fill("1.25")

  await expect(page.locator("html")).toHaveAttribute("style", /font-size:\s*1\.25rem/)

  await page.reload()

  await expect(page.locator("html")).toHaveAttribute("style", /font-size:\s*1\.25rem/)
})

const defaultsCard = (page: Page) =>
  page.locator("div.card").filter({has: page.getByText("Defaults for all spaces")})

const overridesCard = (page: Page) =>
  page.locator("div.card").filter({has: page.getByText("Space and room overrides")})

test("US-188 set your defaults with every alert channel off", async ({seed, as}) => {
  // NTF-8: the defaults card greys out once no channel is on, though its levels still decide the unread dots
  test.fail()

  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/alerts")

  // A browser starts with push and the badge off, so sound is the last channel on.
  await settingToggle(page, "Play notification sounds").uncheck()

  const off = defaultsCard(page).getByRole("button", {name: "Off", exact: true})

  await off.click({timeout: 5_000})

  await expect(off).toHaveAttribute("aria-pressed", "true")
})

test("US-189 leave a space and join it again at your default level", async ({seed, as}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const {url} = scenario.space("space")
  const page = await as(users.alice, roomPath(url, "general"))
  const levels = dialog(page, "Notifications")
  const spaceMenu = page.getByRole("button", {name: /space\.test/})

  const choose = async (level: string) => {
    await levels.getByRole("button", {name: level, exact: true}).click()
    await levels.getByRole("button", {name: "Save"}).click()

    await expect(levels).toHaveCount(0)
  }

  await openRoomDetail(page)
  await page.getByRole("button", {name: /^Notifications/}).click()
  await choose("Off")
  await page.getByRole("button", {name: "Go back"}).click()

  await spaceMenu.click()
  await page.getByRole("button", {name: "Notifications", exact: true}).click()
  await choose("Mentions")

  await page.locator('.primary-nav [data-tip="Settings"]').click()
  await page.getByRole("link", {name: "Alerts"}).click()

  await expect(overridesCard(page)).toContainText("General")

  await page.goto(roomPath(url, "general"))
  await spaceMenu.click()
  await page.getByRole("button", {name: "Leave Space"}).click()
  await page.getByRole("button", {name: "Confirm"}).click()

  await expect(page).toHaveURL(/\/home/)

  // In-app rather than a fresh load: leaving writes the settings in the background.
  await page.locator('.primary-nav [data-tip="Settings"]').click()
  await page.getByRole("link", {name: "Alerts"}).click()

  // What she set for the space and its room went with it
  await expect(overridesCard(page)).toContainText("None yet")

  await page.goto(spacePath(url))

  const picker = page.locator(".card").filter({hasText: "Notifications for this space"})

  await expect(picker.getByRole("button", {name: "All", exact: true})).toHaveAttribute(
    "aria-pressed",
    "true",
  )

  await page.getByRole("button", {name: "Join Space"}).click()

  await expect(toast(page)).toContainText("Welcome to the space!")

  // Joining at the default writes nothing of its own, and brings back nothing she set before
  await page.locator('.primary-nav [data-tip="Settings"]').click()
  await page.getByRole("link", {name: "Alerts"}).click()

  await expect(overridesCard(page)).toContainText("None yet")
})

const speechService = (page: Page) => page.getByLabel("Speech service")

const apiKey = (page: Page) => page.getByLabel("API key", {exact: true})

const saveSettings = (page: Page) => page.getByRole("button", {name: "Save Changes"}).click()

test("US-215 choose a speech service, or none", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/content")

  await speechService(page).selectOption({label: "PPQ"})
  await saveSettings(page)

  // A named service only answers with a key, so saving it without one would leave read out loud silently broken.
  await expect(toast(page)).toContainText("Enter your PPQ API key, or choose None.")

  await apiKey(page).fill("ppq-test")
  await saveSettings(page)

  await expect(toast(page)).toContainText("Your settings have been saved!")

  await waitForToastToClear(page)
  await page.reload()

  await expect(speechService(page)).toHaveValue("ppq")
  await expect(apiKey(page)).toHaveValue("ppq-test")

  await speechService(page).selectOption({label: "None"})

  // Choosing another service starts over, so one service's key never goes to another.
  await expect(apiKey(page)).toHaveCount(0)

  await saveSettings(page)

  await expect(toast(page)).toContainText("Your settings have been saved!")

  await waitForToastToClear(page)
  await page.reload()

  await expect(speechService(page)).toHaveValue("none")
  await expect(apiKey(page)).toHaveCount(0)
})

test("US-216 use a speech server of your own", async ({seed, as}) => {
  await seed(({relay, user}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")

    space.relayList(user.alice)
  })

  const page = await as(users.alice, "/settings/content")
  const serverUrl = page.getByLabel("Server URL")

  await speechService(page).selectOption({label: "Custom"})
  await serverUrl.fill("ftp://speech.test/v1")
  await saveSettings(page)

  await expect(toast(page)).toContainText(
    "Enter the server's full URL, starting with https or http.",
  )

  await serverUrl.fill("https://me:secret@speech.test/v1?model=kokoro")
  await saveSettings(page)

  await expect(toast(page)).toContainText("without a login, a query or a fragment")

  await serverUrl.fill("https://speech.test/v1/")
  await saveSettings(page)

  await expect(toast(page)).toContainText("Enter a transcription model, a speech model, or both.")

  // A server of your own can do without a key.
  await page.getByLabel("Speech model").fill("kokoro")
  await page.getByLabel("Speech voice").fill("af_bella")
  await saveSettings(page)

  await expect(toast(page)).toContainText("Your settings have been saved!")
  await expect(serverUrl).toHaveValue("https://speech.test/v1")

  await waitForToastToClear(page)
  await page.reload()

  await expect(speechService(page)).toHaveValue("custom")
  await expect(serverUrl).toHaveValue("https://speech.test/v1")
  await expect(apiKey(page)).toHaveValue("")
  await expect(page.getByLabel("Transcription model")).toHaveValue("")
  await expect(page.getByLabel("Speech model")).toHaveValue("kokoro")
  await expect(page.getByLabel("Speech voice")).toHaveValue("af_bella")
})

test("US-217 keep speech set up from an older version", async ({seed, as}) => {
  const words = "the ferry runs late on sundays"

  const scenario = await seed(({relay, user, at}) => {
    const space = relay("space")

    space.room("general", {name: "General"})
    space.join(user.alice, "general")
    space.join(user.bob, "general")

    space.relayList(user.alice)

    // Before there was a choice of service, the settings held only an OpenRouter key. The reader takes plain json too.
    space.event(user.alice, () =>
      makeEvent(APP_DATA, {
        tags: [["d", "flotilla/settings"]],
        content: JSON.stringify({openrouter_key: "sk-or-old"}),
      }),
    )

    space.message(user.bob, "general", words, at(10, MINUTE))
  })

  const page = await as(users.alice, "/settings/content")
  const tts = await mockSpeech(page.context())

  await expect(speechService(page)).toHaveValue("openrouter")
  await expect(apiKey(page)).toHaveValue("sk-or-old")

  await page.goto(roomPath(scenario.space("space").url, "general"))
  await openMessageMenu(page, words)
  await page.getByRole("button", {name: "Read Out Loud"}).click()

  // This device hasn't agreed to send OpenRouter anything, so the first read asks before it does.
  await dialog(page, "Send messages to OpenRouter?").getByRole("button", {name: "Continue"}).click()

  await expect.poll(() => tts.spoken).toEqual([expect.stringContaining(words)])
})
