import {CLIENT_AUTH} from "@welshman/util"
import {ClientMessageType, RelayMessageType} from "@welshman/net"
import type {Page} from "@playwright/test"
import {
  expect,
  getTranscript,
  refuseStaleAuth,
  roomLink,
  roomPath,
  send,
  test,
  users,
} from "../harness"

// The slice of the app src/routes/+layout.svelte puts on window that this reaches.
type AppStore = {get: () => {pool: {get: (url: string) => {close: () => void}}}}

const authAnswers = (page: Page, url: string) =>
  getTranscript(page.context()).filter(
    entry =>
      entry.url === url &&
      entry.direction === "toRelay" &&
      entry.message[0] === ClientMessageType.Auth,
  )

test("authenticates over nip-42 before a members-only relay serves anything", async ({
  seed,
  as,
}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("backroom", {name: "Backroom"})
    space.join(user.alice, "backroom")
    space.message(user.alice, "backroom", "the secret handshake")
  })

  const {url} = scenario.space("space")
  const page = await as(users.alice, roomPath(url, "backroom"))

  await expect(page.getByText("the secret handshake")).toBeVisible()

  const transcript = getTranscript(page.context()).filter(entry => entry.url === url)
  const challengedAt = transcript.findIndex(
    ({direction, message}) => direction === "toClient" && message[0] === RelayMessageType.Auth,
  )
  const authenticatedAt = transcript.findIndex(
    ({direction, message}) => direction === "toRelay" && message[0] === ClientMessageType.Auth,
  )
  const firstEventAt = transcript.findIndex(
    ({direction, message}) => direction === "toClient" && message[0] === RelayMessageType.Event,
  )

  expect(challengedAt).toBeGreaterThanOrEqual(0)
  expect(authenticatedAt).toBeGreaterThan(challengedAt)
  expect(transcript[authenticatedAt].message[1]).toMatchObject({
    kind: CLIENT_AUTH,
    pubkey: users.alice.pubkey,
  })

  // Until the client proves who it is, the relay hands it nothing at all.
  expect(firstEventAt).toBeGreaterThan(authenticatedAt)
})

test("answers an expired auth challenge again rather than reporting a denial", async ({
  seed,
  as,
}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("backroom", {name: "Backroom"})
    space.join(user.alice, "backroom")
    space.message(user.alice, "backroom", "the secret handshake")
  })

  const {url} = scenario.space("space")

  // Away from the space, so the answer the policy sends in the background is the only one until she opens it.
  const page = await as(users.alice, "/home", {staleAuth: [url]})

  await expect
    .poll(() =>
      getTranscript(page.context()).some(
        entry =>
          entry.url === url &&
          entry.direction === "toClient" &&
          entry.message[0] === RelayMessageType.Ok &&
          entry.message[2] === false,
      ),
    )
    .toBe(true)

  await page.locator(".primary-nav [data-drag-key]").first().click()

  await expect(page.getByText("Access Error")).toBeHidden()

  await roomLink(page, "Backroom").click()

  // Nothing is served until a second signature lands, so this is the whole proof it did.
  await expect(page.getByText("the secret handshake")).toBeVisible()
  await expect(page.getByText("Access Error")).toBeHidden()
  expect(authAnswers(page, url)).toHaveLength(2)
})

test("closes the Access Error once a space that refused a stale answer lets you in", async ({
  seed,
  as,
}) => {
  const scenario = await seed(({relay, user}) => {
    const space = relay("space")

    space.room("backroom", {name: "Backroom"})
    space.join(user.alice, "backroom")
    space.message(user.alice, "backroom", "the secret handshake")
  })

  const {url} = scenario.space("space")
  const page = await as(users.alice, roomPath(url, "backroom"), {staleAuth: [url]})

  await expect(page.getByText("the secret handshake")).toBeVisible()
  await expect(page.getByText("Access Error")).toBeHidden()
  expect(authAnswers(page, url)).toHaveLength(2)
})

// CORE-1: ce3ea036 dropped the retry, so a socket that reconnects into a stale refusal stays refused.
test.fail(
  "answers an expired auth challenge again after the socket reconnects",
  async ({seed, as}) => {
    const scenario = await seed(({relay, user}) => {
      const space = relay("space")

      space.room("backroom", {name: "Backroom"})
      space.join(user.alice, "backroom")
      space.join(user.bob, "backroom")
      space.message(user.alice, "backroom", "the secret handshake")
    })

    const {url} = scenario.space("space")
    const path = roomPath(url, "backroom")
    const alice = await as(users.alice, path)
    const bob = await as(users.bob, path)

    await expect(alice.getByText("the secret handshake")).toBeVisible()
    await expect(bob.getByText("the secret handshake")).toBeVisible()

    // A reload opens a fresh socket that signs a fresh challenge, which would pass this without a retry.
    let reloads = 0

    alice.on("load", () => reloads++)

    // A phone that wakes from a suspend finds its socket dead and answers the next challenge too late.
    refuseStaleAuth(alice.context(), url)

    await alice.evaluate(url => {
      const app: AppStore = Reflect.get(window, "app")

      app.get().pool.get(url).close()
    }, url)

    await expect.poll(() => authAnswers(alice, url).length).toBeGreaterThanOrEqual(2)

    await send(bob, "the password changed at noon")

    await expect(bob.getByText("the password changed at noon")).toBeVisible()
    await expect(alice.getByText("the password changed at noon")).toBeVisible()
    expect(authAnswers(alice, url)).toHaveLength(3)
    expect(reloads).toBe(0)
  },
)
