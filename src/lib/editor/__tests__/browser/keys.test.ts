import {afterAll, expect, it} from "vitest"
import {launch} from "./harness"

const {open, close} = await launch()

afterAll(close)

const getSent = (editor: Awaited<ReturnType<typeof open>>) =>
  editor.api.evaluate(({log}) => log.sent.map(event => event.content))

it("makes a newline on Shift+Enter and submits on Enter in chat", async () => {
  const editor = await open()

  await editor.type("line one")
  await editor.press("Shift+Enter")
  await editor.type("line two")

  expect(await editor.read()).toMatchObject({value: "line one\nline two", sent: 0})

  await editor.press("Enter")

  expect(await getSent(editor)).toEqual(["line one\nline two"])
})

it("submits once on Mod+Enter in chat", async () => {
  const editor = await open()

  await editor.type("hi")
  await editor.press("ControlOrMeta+Enter")

  expect(await getSent(editor)).toEqual(["hi"])
})

it("makes a newline on Enter and submits on Mod+Enter in a form", async () => {
  const editor = await open({mode: "form"})

  await editor.type("a")
  await editor.press("Enter")
  await editor.type("b")
  await editor.press("ControlOrMeta+Enter")

  expect(await getSent(editor)).toEqual(["a\nb"])
})

it("doesn't submit on an Enter that an IME is composing with", async () => {
  const editor = await open()

  await editor.type("hi ")
  await editor.compose("か")
  await editor.compose("かん")
  await editor.press("Enter")
  await editor.insertText("漢")

  expect(await getSent(editor)).toEqual([])
})

it("doesn't submit on an Enter with keyCode 229, which a soft keyboard sends", async () => {
  const editor = await open()

  await editor.type("hello")
  await editor.key229("rawKeyDown")
  await editor.insertText("\n")
  await editor.key229("keyUp")

  expect(await editor.read()).toMatchObject({value: "hello\n", sent: 0})
})

it("closes a fence on Enter in chat, makes newlines in the block, and sends from after it", async () => {
  const editor = await open()

  await editor.type("```")
  await editor.press("Enter")
  await editor.type("one")
  await editor.press("Enter")
  await editor.type("two")

  expect(await editor.read()).toMatchObject({value: "```\none\ntwo\n```", sent: 0})

  await editor.caret(15)
  await editor.type(" ok")

  expect(await editor.read()).toMatchObject({value: "```\none\ntwo\n``` ok"})

  await editor.press("Enter")

  expect(await getSent(editor)).toEqual(["```\none\ntwo\n``` ok"])
})
