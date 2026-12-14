import {afterAll, expect, it} from "vitest"
import {launch} from "./harness"

const {open, close} = await launch()

afterAll(close)

// "hi @alice", with the caret at the end of the mention.
const openWithMention = async () => {
  const editor = await open()

  await editor.type("hi ")
  await editor.mention("alice")

  return editor
}

it("takes a whole entity on Backspace at its end and Delete at its start, as undo steps", async () => {
  const editor = await openWithMention()

  await editor.type("! x")
  await editor.caret(9)
  await editor.press("Backspace")

  expect(await editor.read()).toMatchObject({value: "hi ! x", entities: []})

  await editor.undo()

  expect(await editor.read()).toMatchObject({
    value: "hi @alice! x",
    entities: [[3, 9, "profile"]],
  })

  await editor.redo()

  expect(await editor.read()).toMatchObject({value: "hi ! x", entities: []})

  await editor.undo()
  await editor.caret(3)
  await editor.press("Delete")

  expect(await editor.read()).toMatchObject({value: "hi ! x", entities: []})
})

it("takes the rest of an entity that a word deletion cut into", async () => {
  const editor = await open()

  await editor.mention("alice")
  await editor.press(process.platform === "darwin" ? "Alt+Backspace" : "Control+Backspace")

  expect(await editor.read()).toMatchObject({value: "", entities: []})
})

it("takes a whole entity on a Backspace with keyCode 229, through its cancelable beforeinput", async () => {
  const editor = await openWithMention()

  await editor.key229("rawKeyDown", ["deleteBackward"])
  await editor.key229("keyUp")

  await expect.poll(() => editor.read()).toMatchObject({value: "hi ", entities: []})
})

it("takes the rest of an entity that a delete command cut into, which fires no beforeinput", async () => {
  const editor = await openWithMention()

  await editor.api.evaluate(() => document.execCommand("delete"))
  await editor.settle()

  expect(await editor.read()).toMatchObject({value: "hi ", entities: []})
})

it("deletes once when the browser ignores preventDefault on beforeinput", async () => {
  const editor = await openWithMention()

  await editor.type(" x")
  await editor.caret(9)
  await editor.key229("rawKeyDown")
  await editor.api.evaluate(({textarea}) => {
    const init = {inputType: "deleteContentBackward", bubbles: true}

    textarea.dispatchEvent(new InputEvent("beforeinput", {...init, cancelable: true}))
    textarea.setRangeText("", 8, 9, "end")
    textarea.dispatchEvent(new InputEvent("input", init))
  })
  await editor.key229("keyUp")
  // Waits for the timer the composer set at beforeinput, since timers with the same delay run in the order they're set.
  await editor.page.evaluate(() => new Promise(resolve => setTimeout(resolve)))

  expect(await editor.read()).toMatchObject({value: "hi  x", entities: []})
})
