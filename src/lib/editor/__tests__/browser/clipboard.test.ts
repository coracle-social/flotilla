import {decode, naddrEncode, neventEncode, npubEncode, nsecEncode} from "nostr-tools/nip19"
import {afterAll, expect, it} from "vitest"
import {launch} from "./harness"
import {RELAY, directory} from "./page"

const {open, close} = await launch()

afterAll(close)

const [alice, , , , bob, carol] = directory

const NOTE = "c3".repeat(32)

const nevent = neventEncode({id: NOTE, relays: [RELAY], author: bob.pubkey})

const quoted = (id: string) => neventEncode({id, relays: [RELAY]})

const label = (nip19: string) => "nevent1…" + nip19.slice(-4)

it("turns pasted NIP-19 entities into entities, as one undo step", async () => {
  const editor = await open()

  await editor.type("look ")
  await editor.paste(`nostr:${nevent} from nostr:${npubEncode(alice.pubkey)} #Nostr`)

  const event = await editor.getEvent()

  expect(await editor.read()).toMatchObject({
    value: `look ${label(nevent)} from @alice #Nostr`,
    entities: [
      [5, 17, "event"],
      [23, 29, "profile"],
    ],
    cards: [`${label(nevent)}Note c3c3c3c3×`],
  })
  expect(event.content).toBe(`look nostr:${nevent} from nostr:${npubEncode(alice.pubkey)} #Nostr`)
  expect(event.tags).toEqual([
    ["p", alice.pubkey, ""],
    ["q", NOTE, RELAY, bob.pubkey],
    ["t", "nostr"],
  ])

  await editor.page.click(".card button")

  expect(await editor.read()).toMatchObject({value: "look  from @alice #Nostr", cards: []})

  await editor.undo()

  expect(await editor.read()).toMatchObject({
    value: `look ${label(nevent)} from @alice #Nostr`,
    cards: [`${label(nevent)}Note c3c3c3c3×`],
  })

  await editor.undo()

  expect(await editor.read()).toMatchObject({value: "look ", entities: []})
})

it("tags a pasted naddr", async () => {
  const editor = await open()

  await editor.paste(
    naddrEncode({kind: 30023, pubkey: carol.pubkey, identifier: "post", relays: [RELAY]}),
  )

  expect((await editor.getEvent()).tags).toEqual([["a", `30023:${carol.pubkey}:post`, RELAY]])
})

it("copies what entities stand for, which pastes back as entities", async () => {
  const editor = await open()

  await editor.type("hey ")
  await editor.mention("alice")
  await editor.press("ControlOrMeta+KeyA")

  const copied = await editor.clip("copy")

  expect(copied).toMatch(/^hey nostr:nprofile1\w+$/)

  await editor.type("x")
  await editor.paste(copied)

  expect(await editor.read()).toMatchObject({
    value: "xhey @alice",
    entities: [[5, 11, "profile"]],
  })
})

it("cuts what an entity stands for, and pastes it back as an entity", async () => {
  const editor = await open()
  const a = quoted("aa".repeat(32))
  const b = quoted("bb".repeat(32))

  await editor.paste(`nostr:${a}`)
  await editor.type(" then ")
  await editor.paste(`nostr:${b}`)
  await editor.caret(0, 12)

  const cut = await editor.clip("cut")

  expect(decode(cut.replace("nostr:", ""))).toMatchObject({data: {id: "aa".repeat(32)}})
  expect((await editor.read()).value).toBe(` then ${label(b)}`)

  await editor.caret(18)
  await editor.type(" ")
  await editor.paste(cut)

  const {content} = await editor.getEvent()

  expect(await editor.read()).toMatchObject({value: ` then ${label(b)} ${label(a)}`})
  expect(content).toBe(`then nostr:${b} nostr:${a}`)
})

it("leaves a pasted secret key out, and tells the app", async () => {
  const editor = await open()
  const nsec = nsecEncode(new Uint8Array(32).fill(1))

  await editor.paste(`my key is ${nsec} ok`)

  expect((await editor.read()).value).toBe("my key is  ok")
  expect(await editor.api.evaluate(({log}) => log.secrets)).toBe(1)
})

it("hands pasted files to the app", async () => {
  const editor = await open()

  await editor.pasteFiles(["cat.png", "dog.png"])

  expect(await editor.api.evaluate(({log}) => log.files)).toEqual(["cat.png", "dog.png"])
})

it("hands dropped files to the app, rather than letting the browser open them", async () => {
  const editor = await open()

  await editor.dropFiles(["cat.png"])

  expect(await editor.api.evaluate(({log}) => log.files)).toEqual(["cat.png"])
  expect((await editor.read()).value).toBe("cat.png")
})

it("blocks dragging a selection with an entity in it", async () => {
  const editor = await open()

  await editor.mention("alice")
  await editor.caret(0, 6)

  const isBlocked = await editor.api.evaluate(({textarea}) => {
    const event = new DragEvent("dragstart", {bubbles: true, cancelable: true})

    textarea.dispatchEvent(event)

    return event.defaultPrevented
  })

  expect(isBlocked).toBe(true)
})
