import {ms} from "@welshman/lib"
import {afterAll, expect, it} from "vitest"
import {launch, type Editor} from "./harness"

const {open, close} = await launch()

afterAll(close)

// "hi @alice", where the mention was picked.
const openWithPick = async () => {
  const editor = await open()

  await editor.type("hi ")
  await editor.mention("al")

  return editor
}

// The values from now back to the first step.
const undoAll = async (editor: Editor) => {
  const values = [(await editor.read()).value]

  for (let i = 0; i < 6; i++) {
    await editor.undo()

    const {value} = await editor.read()

    if (value !== values.at(-1)) {
      values.push(value)
    }
  }

  return values
}

it("undoes a pick back to the query, and redoes it as an entity", async () => {
  const editor = await openWithPick()

  await editor.undo()

  expect(await editor.read()).toMatchObject({value: "hi @al", entities: []})

  await editor.undo()
  await editor.redo()
  await editor.redo()

  expect(await editor.read()).toMatchObject({value: "hi @alice", entities: [[3, 9, "profile"]]})
})

it("takes its own step for an Undo command from outside the keyboard, as the Edit menu sends", async () => {
  const editor = await openWithPick()

  await editor.command("undo")

  expect(await editor.read()).toMatchObject({value: "hi @al", entities: []})
})

it("takes its own step in place of a native undo that skipped beforeinput", async () => {
  const editor = await openWithPick()

  await editor.api.evaluate(() => document.execCommand("undo"))
  await editor.settle()

  expect(await editor.read()).toMatchObject({value: "hi @al", entities: []})
})

it("undoes on Ctrl+Z and redoes on Ctrl+Y off macOS", async () => {
  const editor = await open()

  await editor.api.evaluate(() =>
    Object.defineProperty(Navigator.prototype, "platform", {get: () => "Linux x86_64"}),
  )
  await editor.type("one ")
  await editor.type("two")
  await editor.press("Control+KeyZ")

  expect((await editor.read()).value).toBe("one ")

  await editor.press("Control+KeyY")

  expect((await editor.read()).value).toBe("one two")
})

it("starts a step at each word", async () => {
  const editor = await open()

  await editor.type("hello world again")

  expect(await undoAll(editor)).toEqual(["hello world again", "hello world ", "hello ", ""])
})

it("starts a step after a pause of over half a second", async () => {
  const editor = await open()

  await editor.type("abc")
  await editor.api.evaluate(({pause}, duration) => pause(duration), ms(0.7))
  await editor.type("def")

  expect(await undoAll(editor)).toEqual(["abcdef", "abc", ""])
})

it("starts a step when the caret moves, even when it comes back", async () => {
  const editor = await open()

  await editor.type("abc")
  await editor.press("ArrowLeft")
  await editor.press("ArrowRight")
  await editor.type("d")

  expect(await undoAll(editor)).toEqual(["abcd", "abc", ""])
})

it("undoes a run of Backspaces as one step, and puts the caret back", async () => {
  const editor = await open()

  await editor.type("hello")
  await editor.press("Backspace")
  await editor.press("Backspace")
  await editor.press("Backspace")
  await editor.undo()

  expect(await editor.read()).toMatchObject({value: "hello", selection: [5, 5]})
})

it("undoes Backspace over a space and then an entity as one step", async () => {
  const editor = await open()

  await editor.type("hi ")
  await editor.mention("alice")
  await editor.type(" ")
  await editor.press("Backspace")
  await editor.press("Backspace")

  expect((await editor.read()).value).toBe("hi ")

  await editor.undo()

  expect(await editor.read()).toMatchObject({value: "hi @alice ", entities: [[3, 9, "profile"]]})
})
