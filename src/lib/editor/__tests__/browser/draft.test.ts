import {afterAll, expect, it} from "vitest"
import {launch} from "./harness"
import {directory} from "./page"

const {open, close} = await launch()

afterAll(close)

const [alice] = directory

it("replaces what it holds with an empty draft, and starts its history again", async () => {
  const editor = await open()

  await editor.type("hello ")
  await editor.mention("alice")
  await editor.api.evaluate(({composer}) =>
    composer.setDraft({text: "", entities: [], attachments: []}),
  )
  await editor.settle()

  expect(await editor.read()).toMatchObject({value: "", entities: [], chips: [], selection: [0, 0]})

  await editor.undo()

  expect((await editor.read()).value).toBe("")

  await editor.type("next")
  await editor.undo()

  expect((await editor.read()).value).toBe("")
})

it("labels a draft it's given, with the caret at its end", async () => {
  const editor = await open()

  await editor.type("old")
  await editor.api.evaluate(
    ({composer}, pubkey) =>
      composer.setDraft({
        text: "hi @someone",
        entities: [{type: "profile", value: {pubkey}, start: 3, end: 11}],
        attachments: [],
      }),
    alice.pubkey,
  )
  await editor.settle()

  expect(await editor.read()).toMatchObject({
    value: "hi @alice",
    entities: [[3, 9, "profile"]],
    chips: ["@alice"],
    selection: [9, 9],
  })
})

it("keeps a file whose upload failed in the text with its error, and sends nothing until it's removed", async () => {
  const editor = await open()

  await editor.type("look ")
  await editor.pasteFiles(["fail.png"])
  await editor.type(" here")
  await editor.finishUploads()

  expect(await editor.read()).toMatchObject({
    value: "look fail.png here",
    cards: ["fail.pngfail.png: refused×"],
  })

  await editor.press("Enter")

  expect(await editor.read()).toMatchObject({value: "look fail.png here", sent: 0})

  await editor.page.click(".card button")
  await editor.page.focus("textarea")
  await editor.press("Enter")

  expect(await editor.read()).toMatchObject({value: "look  here", cards: [], sent: 1})
})
