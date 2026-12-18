import {MINUTE, now} from "@welshman/lib"
import {APP_DATA} from "@welshman/util"
import {expect, message, readCachedEvents, roomPath, send, test, users} from "../harness"

const fontSizes = "__fontSizes"

// CORE-2: the theme writes the size before the settings are read back, so a restart paints the default between.
test.fail(
  "US-194 keep a larger text size from the first paint of a restart",
  async ({seed, as, browserName}) => {
    test.skip(browserName !== "chromium", "CPU throttling is a chromium devtools protocol call")

    await seed(({relay, user}) => {
      const space = relay("space")

      space.room("general", {name: "General"})
      space.join(user.alice, "general")
      space.relayList(user.alice)
    })

    const page = await as(users.alice, "/settings/content")
    const html = page.locator("html")
    const changedAt = now()

    await page.getByLabel("Font size").fill("1.3")

    await expect(html).toHaveAttribute("style", /font-size:\s*1\.3rem/)

    // A restart reads the setting back from the database, so the saved copy has to be there first.
    await expect
      .poll(async () => {
        const events = await readCachedEvents(page, users.alice.pubkey)

        return events.some(event => event.kind === APP_DATA && event.created_at >= changedAt)
      })
      .toBe(true)

    // Every size the document takes from its first script on, since a wrong one lasts a frame or two.
    await page.addInitScript(key => {
      const sizes: string[] = []

      Object.assign(window, {[key]: sizes})

      new MutationObserver(() => {
        const size = document.documentElement?.style.fontSize

        if (size && size !== sizes.at(-1)) {
          sizes.push(size)
        }
      }).observe(document, {subtree: true, childList: true, attributeFilter: ["style"]})
    }, fontSizes)

    // A phone takes longer than the theme's 100ms to read the settings back, and devtools' low-end preset is that phone.
    const cdp = await page.context().newCDPSession(page)

    await cdp.send("Emulation.setCPUThrottlingRate", {rate: 6})
    await page.reload()

    await expect(page.locator(".primary-nav")).toBeVisible()

    // The theme writes the size 100ms after the session is back, and the settings decrypt soon after.
    await page.waitForTimeout(3000)

    const sizes = await page.evaluate(key => Reflect.get(window, key), fontSizes)

    expect(sizes).toEqual(["1.3rem"])
  },
)

// CORE-7: only the startup component removes the splash, and it never loads.
test.fail(
  "US-195 see an error rather than the splash when the app can't load",
  async ({seed, as}) => {
    await seed(({relay, user}) => {
      const space = relay("space")

      space.room("general", {name: "General"})
      space.join(user.alice, "general")
    })

    const page = await as(users.alice, "/home")

    // The dev server serves the root layout as a module of its own, which a deploy serves as a chunk.
    await page.route(
      url => url.pathname === "/src/routes/+layout.svelte",
      route => route.abort(),
    )

    await page.reload()

    await expect(page.locator("#splash")).toBeHidden()
  },
)

// CORE-6: pagehide closes the database even when the page goes into the back/forward cache.
test.fail(
  "US-196 keep reading and saving after coming back to the app with Back",
  async ({seed, as}) => {
    const scenario = await seed(({relay, user, at}) => {
      const space = relay("space")

      space.room("general", {name: "General"})
      space.join(user.alice, "general")
      space.join(user.bob, "general")
      space.message(user.bob, "general", "back from the chandlery", at(1, MINUTE))
    })

    const {url} = scenario.space("space")
    const page = await as(users.alice, roomPath(url, "general"))

    await expect(message(page, "back from the chandlery")).toBeVisible()

    // Playwright's browsers run with the back/forward cache off, so the page gets its two events by hand.
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true}))
      window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}))
    })

    await send(page, "did anyone see the harbormaster")

    await expect(message(page, "did anyone see the harbormaster")).toBeVisible()

    // Read through the app, which rejects every call once its database connection is closed.
    await expect
      .poll(async () => {
        const events = await readCachedEvents(page, users.alice.pubkey).catch(() => [])

        return events.some(event => event.content === "did anyone see the harbormaster")
      })
      .toBe(true)
  },
)
