import {npubEncode} from "nostr-tools/nip19"
import {afterAll, expect, it} from "vitest"
import {launch} from "./harness"
import {remote} from "./page"

const {open, close} = await launch()

afterAll(close)

const [dave] = remote

it("leaves an entity before the composed text intact", async () => {
  const editor = await open()

  await editor.type("hi ")
  await editor.mention("alice")
  await editor.type(" ")
  await editor.compose("か")
  await editor.compose("かん")
  await editor.insertText("漢")

  expect(await editor.read()).toMatchObject({
    value: "hi @alice 漢",
    entities: [[3, 9, "profile"]],
  })
})

it("searches for the composing text", async () => {
  const editor = await open()

  await editor.type("@")
  await editor.compose("a")
  await editor.compose("al")
  await editor.waitForPopup("al")

  expect((await editor.read()).popup).toContain("alice")
})

// "hi @alice", where a keyboard then recomposes the mention's word, as Gboard does with the word before the caret.
const recompose = async (text: string) => {
  const editor = await open()

  await editor.type("hi ")
  await editor.mention("alice")
  await editor.compose(text, {replacementStart: 4, replacementEnd: 9})
  await editor.insertText(text)

  return editor.read()
}

it("keeps an entity a composition rewrote with its label still in place", async () => {
  expect(await recompose("alices")).toMatchObject({
    value: "hi @alices",
    entities: [[3, 9, "profile"]],
  })
})

it("deletes an entity a composition cut into, when the composition ends", async () => {
  expect(await recompose("alic")).toMatchObject({value: "hi ", entities: []})
})

it("does nothing on undo during a composition, and undoes the composition as one step", async () => {
  const editor = await open()

  await editor.type("hi ")
  await editor.compose("か")
  await editor.compose("かん")
  await editor.undo()

  expect((await editor.read()).value).toBe("hi かん")

  await editor.insertText("漢字")
  await editor.undo()

  expect((await editor.read()).value).toBe("hi ")
})

it("ends a composition before a pick writes, and leaves none behind", async () => {
  const editor = await open()

  await editor.api.evaluate(({textarea}) => {
    textarea.dataset.ends = ""
    textarea.addEventListener("compositionend", () => {
      textarea.dataset.ends += textarea.value + "|"
    })
  })
  await editor.type("@")
  await editor.compose("a")
  await editor.compose("al")
  await editor.waitForPopup("al")
  await editor.page.click(".popup li")
  await editor.settle()

  const ends = await editor.api.evaluate(({textarea}) => textarea.dataset.ends)

  expect(ends).toBe("@al|")
  expect(await editor.read()).toMatchObject({value: "@alice", entities: [[0, 6, "profile"]]})

  await editor.press("Backspace")

  expect((await editor.read()).value).toBe("")
})

it("holds a name that loads during a composition until it ends", async () => {
  const editor = await open()
  const npub = npubEncode(dave.pubkey)

  await editor.paste(`nostr:${npub} `)
  await editor.compose("か")
  await editor.api.evaluate(({load}, pubkey) => load(pubkey), dave.pubkey)

  expect((await editor.read()).value).toBe(`@${npub.slice(0, 10)}… か`)

  await editor.compose("かん")
  await editor.insertText("漢")

  expect(await editor.read()).toMatchObject({
    value: "@dave 漢",
    selection: [7, 7],
    entities: [[0, 5, "profile"]],
  })

  await editor.undo()

  expect((await editor.read()).value).toBe("@dave ")
})
