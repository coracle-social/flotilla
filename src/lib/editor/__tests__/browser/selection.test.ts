import {afterAll, beforeEach, expect, it} from "vitest"
import {launch, type Editor} from "./harness"

const {open, close} = await launch()

afterAll(close)

let editor: Editor

// "hi @alice x", with the caret at the end.
beforeEach(async () => {
  editor = await open()
  await editor.type("hi ")
  await editor.mention("alice")
  await editor.type(" x")
})

const getSelection = async () => (await editor.read()).selection

const expectAtEdge = async () => {
  const [start, end] = await getSelection()

  expect(end).toBe(start)
  expect([3, 9]).toContain(start)
}

it("crosses an entity with one arrow key each way", async () => {
  await editor.press("ArrowLeft")
  await editor.press("ArrowLeft")

  expect(await getSelection()).toEqual([9, 9])

  await editor.press("ArrowLeft")

  expect(await getSelection()).toEqual([3, 3])

  await editor.press("ArrowRight")

  expect(await getSelection()).toEqual([9, 9])
})

it("selects a whole entity with Shift+Arrow", async () => {
  await editor.caret(9)
  await editor.press("Shift+ArrowLeft")

  expect(await getSelection()).toEqual([3, 9])
})

it("moves a caret clicked or set inside an entity to an edge", async () => {
  const box = await editor.page.locator(".overlay mark").boundingBox()

  if (box) {
    await editor.page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2)
    await editor.settle()
  }

  await expectAtEdge()
  await editor.caret(6)
  await expectAtEdge()
})

it("moves a caret set inside an entity to an edge after a touch pan", async () => {
  await editor.pan()
  await editor.caret(6)
  await expectAtEdge()
})

it("keeps text typed at either edge outside the entity", async () => {
  await editor.caret(9)
  await editor.type("!")
  await editor.caret(3)
  await editor.type("(")

  expect(await editor.read()).toMatchObject({
    value: "hi (@alice! x",
    entities: [[4, 10, "profile"]],
  })
})
