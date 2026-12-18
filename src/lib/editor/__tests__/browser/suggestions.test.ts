import {decode} from "nostr-tools/nip19"
import {afterAll, expect, it} from "vitest"
import {launch} from "./harness"
import {RELAY, directory} from "./page"

const {open, close} = await launch()

afterAll(close)

const alfred = directory[1]

it("lists the results of a search, aborting the one it replaced", async () => {
  const editor = await open({searches: "held"})

  await editor.type("hi @a")
  await expect.poll(() => editor.api.evaluate(({log}) => log.queries)).toContain("@a")
  await editor.type("l")
  await expect.poll(() => editor.api.evaluate(({log}) => log.queries)).toContain("@al")
  await editor.api.evaluate(({finishSearches}) => finishSearches())
  await editor.waitForPopup("al")

  const log = await editor.api.evaluate(({log}) => log)

  expect((await editor.read()).popup).toEqual(["alice", "alfred", "albert", "Alice Wonder"])
  expect(log.aborts).toContain("@a")
})

it("picks the highlighted item with Enter, without submitting, as one entity", async () => {
  const editor = await open()

  await editor.mention("al", 1)

  const state = await editor.read()
  const event = await editor.getEvent()
  const [, bech32] = event.content.split("nostr:")
  const decoded = decode(bech32.trim())

  expect(state).toMatchObject({
    value: "@alfred",
    entities: [[0, 7, "profile"]],
    chips: ["@alfred"],
    popup: undefined,
    sent: 0,
  })
  expect(decoded).toEqual({type: "nprofile", data: {pubkey: alfred.pubkey, relays: alfred.relays}})
  expect(event.tags).toEqual([["p", alfred.pubkey, alfred.relays[0]]])
})

it("picks with Tab too", async () => {
  const editor = await open()

  await editor.type("@car")
  await editor.waitForPopup("car")
  await editor.press("Tab")

  expect((await editor.read()).value).toBe("@carol")
})

it("picks the first result when Enter comes before the search settles", async () => {
  const editor = await open({searches: "held"})

  await editor.type("@bo")
  await editor.press("Enter")
  await editor.api.evaluate(({finishSearches}) => finishSearches())
  await editor.settle()

  expect(await editor.read()).toMatchObject({value: "@bob", sent: 0})
})

// EDT-1: Enter picks alice from the results for "al" while the search for "alf" is held
it.fails("picks from the results for the query at the caret, not the one before it", async () => {
  const editor = await open({searches: "held"})

  await editor.type("@al")
  await expect.poll(() => editor.api.evaluate(({log}) => log.queries)).toContain("@al")
  await editor.api.evaluate(({finishSearches}) => finishSearches())
  await editor.waitForPopup("al")
  await editor.type("f")
  await editor.press("Enter")

  await expect
    .poll(async () => {
      await editor.api.evaluate(({finishSearches}) => finishSearches())

      return (await editor.read()).value
    })
    .toBe("@alfred")
})

// EDT-1: the pick that Enter left pending for "@a" lands on the results for "@al"
it.fails("drops a pick left pending when the query changes before its search settles", async () => {
  const editor = await open({searches: "held"})

  await editor.type("@a")
  await editor.press("Enter")
  await editor.type("l")
  await expect.poll(() => editor.api.evaluate(({log}) => log.queries)).toContain("@al")
  await editor.api.evaluate(({finishSearches}) => finishSearches())
  await editor.settle()

  expect(await editor.read()).toMatchObject({
    value: "@al",
    popup: ["alice", "alfred", "albert", "Alice Wonder"],
  })
})

it("closes on Escape and stays closed for that query, so Enter then submits", async () => {
  const editor = await open()

  await editor.type("some text @al")
  await editor.waitForPopup("al")
  await editor.press("Escape")
  await editor.type("i")

  expect(await editor.api.evaluate(({getSuggestions}) => getSuggestions()?.query)).toBeUndefined()
  expect(await editor.read()).toMatchObject({value: "some text @ali", popup: undefined})

  await editor.press("Enter")

  expect((await editor.read()).sent).toBe(1)
})

it("suggests rooms after ~ and commands after / at the start of the text only", async () => {
  const editor = await open()

  await editor.type("/ro")
  await editor.waitForPopup("roll")
  await editor.press("Enter")
  await editor.type(" ~gen")
  await editor.waitForPopup("general")
  await editor.press("Enter")
  await editor.type(" /ro")

  expect(await editor.api.evaluate(({getSuggestions}) => getSuggestions()?.query)).toBeUndefined()
  expect(await editor.read()).toMatchObject({
    value: "/roll ~General /ro",
    entities: [
      [0, 5, "command"],
      [6, 14, "room"],
    ],
    popup: undefined,
  })
  expect((await editor.getEvent()).content).toBe(`/roll ${RELAY}'general /ro`)
})

it("leaves the caret right after a picked mention, so one space makes one space", async () => {
  const editor = await open()

  await editor.type("hi ")
  await editor.mention("alice")

  expect(await editor.read()).toMatchObject({value: "hi @alice", selection: [9, 9]})

  await editor.type(" x")

  expect((await editor.read()).value).toBe("hi @alice x")
})

it("keeps a mention picked before a word apart from it", async () => {
  const editor = await open()

  await editor.type("hi there")
  await editor.caret(3)
  await editor.type("@al")
  await editor.waitForPopup("al")
  await editor.press("Enter")

  expect(await editor.read()).toMatchObject({value: "hi @alice there", selection: [10, 10]})
})
