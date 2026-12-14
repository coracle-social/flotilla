import {neventEncode, npubEncode} from "nostr-tools/nip19"
import {afterAll, expect, it} from "vitest"
import {launch, type Editor} from "./harness"
import {RELAY, directory, remote} from "./page"

const {open, close} = await launch()

afterAll(close)

const bob = directory[4]

const [dave, erin] = remote

const short = (pubkey: string) => `@${npubEncode(pubkey).slice(0, 10)}…`

const load = (editor: Editor, pubkey: string) =>
  editor.api.evaluate(({load}, pubkey) => load(pubkey), pubkey)

const quoted = (id: string) => neventEncode({id, relays: [RELAY]})

const label = (nip19: string) => "nevent1…" + nip19.slice(-4)

it("shows a short npub until the name loads, then moves what follows with it", async () => {
  const editor = await open()
  const nevent = quoted("a1".repeat(32))

  await editor.paste(`nostr:${npubEncode(dave.pubkey)} and nostr:${nevent}`)
  await editor.type(" tail")
  await editor.caret(15)

  expect(await editor.read()).toMatchObject({
    value: `${short(dave.pubkey)} and ${label(nevent)} tail`,
    entities: [
      [0, 12, "profile"],
      [17, 29, "event"],
    ],
  })

  await load(editor, dave.pubkey)

  expect(await editor.read()).toMatchObject({
    value: `@dave and ${label(nevent)} tail`,
    entities: [
      [0, 5, "profile"],
      [10, 22, "event"],
    ],
    chips: ["@dave", label(nevent)],
    selection: [8, 8],
  })
  expect(await editor.getEvent()).toEqual({
    content: `nostr:${npubEncode(dave.pubkey)} and nostr:${nevent} tail`,
    tags: [
      ["p", dave.pubkey, ""],
      ["q", "a1".repeat(32), RELAY],
    ],
  })

  await editor.undo()

  expect((await editor.read()).value).toBe(`@dave and ${label(nevent)} `)
})

it("keeps a loaded name through undo and redo", async () => {
  const editor = await open()
  const values = []

  await editor.paste(`nostr:${npubEncode(erin.pubkey)}`)
  await load(editor, erin.pubkey)
  await editor.type(" hi")

  for (const step of [
    editor.undo,
    editor.undo,
    editor.undo,
    editor.redo,
    editor.redo,
    editor.redo,
  ]) {
    await step()
    values.push((await editor.read()).value)
  }

  expect(values).toEqual(["@erin ", "@erin", "", "@erin", "@erin ", "@erin hi"])
})

it("shows a name that loaded while a step was undone when it's redone", async () => {
  const editor = await open()

  await editor.paste(`nostr:${npubEncode(erin.pubkey)}`)
  await editor.type(" yo")
  await editor.undo()

  expect((await editor.read()).value).toBe(`${short(erin.pubkey)} `)

  await load(editor, erin.pubkey)
  await editor.redo()

  expect((await editor.read()).value).toBe("@erin yo")
})

it("writes a name that loads while blurred without focusing the textarea", async () => {
  const editor = await open()

  await editor.paste(`nostr:${npubEncode(dave.pubkey)}`)
  await editor.page.click("h1")
  await load(editor, dave.pubkey)

  expect((await editor.read()).value).toBe("@dave")
  expect(await editor.page.evaluate(() => document.activeElement?.tagName)).toBe("BODY")
})

it("names a loaded profile at once", async () => {
  const editor = await open()

  await editor.paste(`nostr:${npubEncode(bob.pubkey)}`)

  expect((await editor.read()).value).toBe("@bob")
})

it("keeps a card per quote, in the order of the text, through undo", async () => {
  const editor = await open()
  const a = quoted("aa".repeat(32))
  const b = quoted("bb".repeat(32))

  await editor.paste(`nostr:${a}`)
  await editor.caret(0)
  await editor.paste(`nostr:${b} `)

  const {content} = await editor.getEvent()

  expect(await editor.read()).toMatchObject({
    value: `${label(b)} ${label(a)}`,
    cards: [`${label(b)}Note bbbbbbbb×`, `${label(a)}Note aaaaaaaa×`],
  })
  expect(content).toBe(`nostr:${b} nostr:${a}`)

  await editor.caret(12)
  await editor.press("Backspace")

  expect(await editor.read()).toMatchObject({
    value: ` ${label(a)}`,
    cards: [`${label(a)}Note aaaaaaaa×`],
  })

  await editor.undo()

  expect(await editor.read()).toMatchObject({
    value: `${label(b)} ${label(a)}`,
    cards: [`${label(b)}Note bbbbbbbb×`, `${label(a)}Note aaaaaaaa×`],
  })

  await editor.undo()

  expect(await editor.read()).toMatchObject({
    value: label(a),
    cards: [`${label(a)}Note aaaaaaaa×`],
  })

  await editor.caret(12)
  await editor.press("ArrowLeft")

  expect((await editor.read()).selection).toEqual([0, 0])
})

it("puts each attachment's label at the caret, and its URL in the event once it's uploaded", async () => {
  const editor = await open()

  await editor.type("look more")
  await editor.caret(5)
  await editor.pasteFiles(["cat.png"])
  await editor.caret(0)
  await editor.pasteFiles(["dog.png"])

  expect(await editor.read()).toMatchObject({
    value: "dog.png look cat.png more",
    chips: ["dog.png", "cat.png"],
    cards: ["dog.pngdog.png: uploading×", "cat.pngcat.png: uploading×"],
  })

  await editor.press("Enter")

  expect((await editor.read()).sent).toBe(0)

  await editor.finishUploads()

  const event = await editor.getEvent()

  expect(event.content).toBe(
    "https://blossom.example/2.png look https://blossom.example/1.png more",
  )
  expect(event.tags).toHaveLength(2)

  await editor.page.click(".card button")

  expect(await editor.read()).toMatchObject({
    value: " look cat.png more",
    cards: ["cat.pngcat.png: ready×"],
  })

  await editor.undo()

  expect(await editor.read()).toMatchObject({
    value: "dog.png look cat.png more",
    cards: ["dog.pngdog.png: ready×", "cat.pngcat.png: ready×"],
  })
  expect((await editor.getEvent()).tags).toHaveLength(2)
})

it("restores a draft as the same event", async () => {
  const editor = await open()

  await editor.type("draft for ")
  await editor.mention("bob")

  const draft = await editor.api.evaluate(({composer}) => composer.getDraft())
  const event = await editor.getEvent()
  const restored = await open({draft})

  expect(await restored.getEvent()).toEqual(event)
  expect((await restored.read()).value).toBe("draft for @bob")
})
