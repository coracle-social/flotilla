import {afterAll, expect, it} from "vitest"
import {launch, type Editor} from "./harness"

const {open, close} = await launch()

afterAll(close)

const measure = (editor: Editor) =>
  editor.api.evaluate(({textarea, overlay}) => ({
    height: textarea.offsetHeight,
    clientHeight: textarea.clientHeight,
    scrollHeight: textarea.scrollHeight,
    scrollTop: textarea.scrollTop,
    overlayHeight: overlay.offsetHeight,
    overlayScrollTop: overlay.scrollTop,
  }))

const setText = async (editor: Editor, text: string) => {
  await editor.api.evaluate(
    ({composer}, text) => composer.setDraft({text, entities: [], attachments: []}),
    text,
  )
  await editor.settle()
}

it("grows with its text up to the max-height, scrolls there, and shrinks when cleared", async () => {
  const editor = await open({fieldSizing: "fixed"})
  const empty = await measure(editor)

  for (let i = 0; i < 4; i++) {
    await editor.type(`line ${i}`)
    await editor.press("Shift+Enter")
  }

  await editor.type("line 4")
  await editor.settle()

  const typed = await measure(editor)

  expect(typed.height).toBeGreaterThan(empty.height)
  expect(typed.scrollHeight).toBe(typed.clientHeight)
  expect(typed.overlayHeight).toBe(typed.height)

  await setText(editor, Array.from({length: 12}, (_, i) => `line ${i}`).join("\n"))

  const capped = await measure(editor)

  expect(capped.height).toBe(160)

  await editor.api.evaluate(({textarea}) => {
    textarea.scrollTop = 0
    textarea.dispatchEvent(new Event("scroll"))
  })
  await editor.page.hover("textarea")
  await editor.page.mouse.wheel(0, 60)
  await expect
    .poll(async () => {
      const {scrollTop} = await measure(editor)

      return scrollTop
    })
    .toBeGreaterThan(0)
  await editor.settle()

  const scrolled = await measure(editor)

  expect(scrolled.overlayScrollTop).toBe(scrolled.scrollTop)

  await setText(editor, "")

  const cleared = await measure(editor)

  expect(cleared.height).toBe(empty.height)
})

it("fits the text again when the width changes, without a resize loop error", async () => {
  const editor = await open({fieldSizing: "fixed"})
  const errors = await editor.page.evaluateHandle(() => {
    const messages: string[] = []

    window.addEventListener("error", event => messages.push(event.message))

    return messages
  })

  await editor.insertText(
    "The quick brown fox jumps over the lazy dog and keeps running far away. ".repeat(2),
  )

  const wide = await measure(editor)

  await editor.page.setViewportSize({width: 420, height: 600})
  await expect
    .poll(async () => {
      const {height} = await measure(editor)

      return height
    })
    .toBeGreaterThan(wide.height)

  const narrow = await measure(editor)

  expect(narrow.scrollHeight).toBe(narrow.clientHeight)
  await expect
    .poll(async () => {
      const {overlayHeight} = await measure(editor)

      return overlayHeight
    })
    .toBe(narrow.height)
  expect(await errors.jsonValue()).toEqual([])
})

it("keeps the page's scroll while it measures a long article", async () => {
  const editor = await open({mode: "article", fieldSizing: "fixed"})
  const lines = Array.from({length: 60}, (_, i) => `line ${i}`)
  const text = [...lines, "the end"].join("\n")

  // Scroll anchoring, which Safari lacks before 27, would put the page's scroll back by itself.
  await editor.page.addStyleTag({
    content: "main { padding-bottom: 400px } html { overflow-anchor: none }",
  })
  await setText(editor, text)
  await editor.caret(text.length)
  await editor.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await editor.settle()

  const scrollY = await editor.page.evaluate(() => window.scrollY)

  expect(scrollY).toBeGreaterThan(0)

  for (let i = 0; i < 3; i++) {
    await editor.press("Backspace")
  }

  expect(await editor.page.evaluate(() => window.scrollY)).toBe(scrollY)
})
