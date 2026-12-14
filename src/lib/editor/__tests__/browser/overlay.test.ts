import {afterAll, expect, it} from "vitest"
import {launch, type Editor} from "./harness"

const {open, close} = await launch()

afterAll(close)

const FILLER = "The quick brown fox jumps over the lazy dog and keeps running far away. "

// For the first and last character of each visible mark, the textarea offset under it, which matches the entity's ends when the overlay lines up with the textarea's own text.
const align = (editor: Editor) =>
  editor.api.evaluate(({textarea, overlay, getSnapshot}) => {
    const box = textarea.getBoundingClientRect()
    const style = getComputedStyle(textarea)
    const top = box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop)
    const bottom =
      box.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom)
    const marks = [...overlay.querySelectorAll("mark")]

    return (getSnapshot()?.entities ?? []).flatMap((entity, i) => {
      const rects = [...marks[i].getClientRects()]
      const text = marks[i].firstChild

      if (text && rects.every(rect => rect.top >= top - 1 && rect.bottom <= bottom + 1)) {
        const isRtl = /[֐-׿]/.test(text.textContent ?? "")
        const probe = (index: number) => {
          const range = document.createRange()

          range.setStart(text, index)
          range.setEnd(text, index + 1)

          const rect = range.getClientRects()[0]
          const x = isRtl ? rect.right - 1 : rect.left + 1

          return document.caretPositionFromPoint(x, rect.top + rect.height / 2)?.offset
        }
        const last = (text.textContent?.length ?? 0) - 1

        return [
          {
            entity: [entity.start, entity.end],
            probed: [probe(0), (probe(last) ?? 0) + 1],
            lines: rects.length,
          },
        ]
      }

      return []
    })
  })

const isAligned = (alignment: Awaited<ReturnType<typeof align>>) =>
  alignment.length > 0 &&
  alignment.every(({entity, probed}) => entity[0] === probed[0] && entity[1] === probed[1])

const scrollTo = async (editor: Editor, top: number) => {
  await editor.api.evaluate(({textarea}, top) => {
    textarea.scrollTop = top
    textarea.dispatchEvent(new Event("scroll"))
  }, top)
  await editor.settle()
}

it("places the popup under the trigger", async () => {
  const editor = await open()

  await editor.type("some text then @al")
  await editor.waitForPopup("al")

  const geometry = await editor.api.evaluate(({textarea, popup}) => {
    const rect = popup.getBoundingClientRect()
    const at = document.caretPositionFromPoint(rect.left + 1, rect.top - 8)

    return {offset: at?.offset, trigger: textarea.value.indexOf("@")}
  })

  expect(geometry.offset).toBe(geometry.trigger)
})

it("lines marks up with the text as it wraps, grows, scrolls and narrows", async () => {
  const editor = await open()

  await editor.insertText(FILLER)
  await editor.mention("Alice", 1)
  await editor.insertText(FILLER + FILLER)
  await editor.mention("alfred")
  await editor.insertText("end of the line")

  expect(isAligned(await align(editor))).toBe(true)

  const sizes = await editor.api.evaluate(({textarea, overlay}) => ({
    height: textarea.offsetHeight,
    overlay: overlay.offsetHeight,
  }))

  expect(sizes.height).toBeGreaterThan(60)
  expect(sizes.overlay).toBe(sizes.height)

  await editor.insertText("\nmore 0\nmore 1\nmore 2\nmore 3\nline with ")
  await editor.mention("bob")
  await editor.insertText("\nmore 5\nmore 6\nmore 7")

  const scrolled = await editor.api.evaluate(({textarea, overlay}) => ({
    height: textarea.offsetHeight,
    scrollTop: textarea.scrollTop,
    overlay: overlay.scrollTop,
  }))

  expect(scrolled.height).toBeLessThanOrEqual(162)
  expect(scrolled.scrollTop).toBeGreaterThan(0)
  expect(scrolled.overlay).toBe(scrolled.scrollTop)
  expect(isAligned(await align(editor))).toBe(true)

  await scrollTo(editor, 40)

  expect(isAligned(await align(editor))).toBe(true)

  await editor.page.setViewportSize({width: 420, height: 800})
  await expect.poll(() => editor.page.evaluate(() => innerWidth)).toBe(420)
  await expect.poll(async () => isAligned(await align(editor))).toBe(true)
})

it("lines up a mark that wraps onto two lines", async () => {
  const editor = await open()

  await editor.insertText(FILLER)
  await editor.mention("Alice", 1)
  await editor.insertText(FILLER)

  let alignment = await align(editor)

  for (let width = 300; width <= 480 && !alignment.some(({lines}) => lines === 2); width += 4) {
    await editor.page.setViewportSize({width, height: 800})
    await expect.poll(() => editor.page.evaluate(() => innerWidth)).toBe(width)
    await scrollTo(editor, 0)
    alignment = await align(editor)
  }

  expect(alignment.some(({lines}) => lines === 2)).toBe(true)
  expect(isAligned(alignment)).toBe(true)
})

it("lines marks up around a code block, which the overlay draws as a block", async () => {
  const editor = await open()

  await editor.type("before ")
  await editor.mention("bob")
  await editor.press("Shift+Enter")
  await editor.type("```")
  await editor.press("Enter")
  await editor.type("let a = 1")
  await editor.caret((await editor.read()).value.length)
  await editor.press("Shift+Enter")
  await editor.type("after ")
  await editor.mention("alice")

  const alignment = await align(editor)
  const block = await editor.api.evaluate(
    ({overlay}) => overlay.querySelector(".content-codeblock")?.textContent,
  )

  expect((await editor.read()).value).toBe("before @bob\n```\nlet a = 1\n```\nafter @alice")
  expect(block).toBe("```\nlet a = 1\n```\n")
  expect(alignment).toHaveLength(2)
  expect(isAligned(alignment)).toBe(true)
})

it("lines marks up beside a scrollbar on the right, and on the left in RTL", async () => {
  const editor = await open()

  await editor.insertText(FILLER + FILLER)
  await editor.mention("alice")
  await editor.insertText("\nline 0 \nline 1 \nline 2 \nline 3 \nline 4 \nline 5 ")
  await editor.mention("bob")
  await editor.page.addStyleTag({
    content:
      "textarea::-webkit-scrollbar { width: 14px } textarea::-webkit-scrollbar-thumb { background: #999 }",
  })
  await expect
    .poll(() =>
      editor.api.evaluate(({textarea}) => textarea.offsetWidth - textarea.clientWidth - 2),
    )
    .toBe(14)
  await scrollTo(editor, 60)

  expect(isAligned(await align(editor))).toBe(true)

  await editor.api.evaluate(({textarea}) => textarea.setAttribute("dir", "rtl"))
  await expect.poll(() => editor.api.evaluate(({textarea}) => textarea.clientLeft)).toBe(15)
  await scrollTo(editor, 60)

  expect(isAligned(await align(editor))).toBe(true)
})

it("lines marks up on a Hebrew line and an English line", async () => {
  const editor = await open()

  await editor.type("שלום לכולם ")
  await editor.mention("יע")
  await editor.type(" מה נשמע היום? ")
  await editor.press("Shift+Enter")
  await editor.type("and an English line for ")
  await editor.mention("alice")
  await editor.type("too")

  const direction = await editor.api.evaluate(({textarea}) => getComputedStyle(textarea).direction)
  const alignment = await align(editor)

  expect(direction).toBe("rtl")
  expect(alignment).toHaveLength(2)
  expect(isAligned(alignment)).toBe(true)
})
