import {afterAll, expect, it} from "vitest"
import {launch, type Editor} from "./harness"

const {open, close} = await launch()

afterAll(close)

const openArticle = () => open({mode: "article"})

it("continues a list on Enter, and ends it on Enter in an empty item", async () => {
  const editor = await openArticle()

  await editor.type("- one")
  await editor.press("Enter")

  expect(await editor.read()).toMatchObject({value: "- one\n- ", selection: [8, 8]})

  await editor.type("two")
  await editor.press("Enter")
  await editor.press("Enter")

  expect(await editor.read()).toMatchObject({value: "- one\n- two\n", selection: [12, 12]})
})

it("makes a plain newline on Shift+Enter in a list", async () => {
  const editor = await openArticle()

  await editor.type("1. one")
  await editor.press("Shift+Enter")

  expect((await editor.read()).value).toBe("1. one\n")
})

it("continues a list on a phone's Enter, as a keyCode 229 key then beforeinput, or a newline typed as text", async () => {
  const editor = await openArticle()

  await editor.type("1. one")
  await editor.key229("rawKeyDown", ["insertNewline"])
  await editor.key229("keyUp")
  await editor.settle()

  expect((await editor.read()).value).toBe("1. one\n2. ")

  await editor.type("two")
  await editor.api.evaluate(({textarea}) => {
    textarea.dispatchEvent(new KeyboardEvent("keydown", {key: "Unidentified", keyCode: 229}))
    textarea.dispatchEvent(
      new InputEvent("beforeinput", {
        inputType: "insertLineBreak",
        bubbles: true,
        cancelable: true,
      }),
    )
  })
  await editor.settle()

  expect(await editor.read()).toMatchObject({value: "1. one\n2. two\n3. ", selection: [17, 17]})

  await editor.type("three")
  await editor.insertText("\n")

  expect((await editor.read()).value).toBe("1. one\n2. two\n3. three\n4. ")
})

it("undoes a list's continuation as one step", async () => {
  const editor = await openArticle()

  await editor.type("> quoted")
  await editor.press("Enter")
  await editor.undo()

  expect(await editor.read()).toMatchObject({value: "> quoted", selection: [8, 8]})
})

it("makes bold with Mod+B as one undo step, keeping a mention in it whole", async () => {
  const editor = await openArticle()

  await editor.type("hi ")
  await editor.mention("alice")
  await editor.type(" there")
  await editor.caret(0, 15)
  await editor.press("ControlOrMeta+KeyB")

  expect(await editor.read()).toMatchObject({
    value: "**hi @alice there**",
    entities: [[5, 11, "profile"]],
    selection: [2, 17],
  })

  await editor.undo()

  expect(await editor.read()).toMatchObject({
    value: "hi @alice there",
    entities: [[3, 9, "profile"]],
    selection: [0, 15],
  })

  await editor.redo()

  expect((await editor.read()).value).toBe("**hi @alice there**")
})

it("links the selection on Mod+K, with the caret where the URL goes", async () => {
  const editor = await openArticle()

  await editor.type("read this")
  await editor.caret(5, 9)
  await editor.press("ControlOrMeta+KeyK")

  expect(await editor.read()).toMatchObject({value: "read [this]()", selection: [12, 12]})

  await editor.type("https://x.example")
  await editor.press("End")
  await editor.type(" ok")

  expect(await editor.read()).toMatchObject({value: "read [this](https://x.example) ok"})
})

it("closes a fence on Enter, and makes a plain newline after the closing one", async () => {
  const editor = await openArticle()

  await editor.type("```js")
  await editor.press("Enter")

  expect(await editor.read()).toMatchObject({value: "```js\n\n```", selection: [6, 6]})

  await editor.type("let a")
  await editor.caret(15)
  await editor.press("Enter")
  await editor.type("after")

  expect((await editor.read()).value).toBe("```js\nlet a\n```\nafter")
})

it("puts an image in as markdown and publishes its URL, and takes its syntax away with it on Backspace", async () => {
  const editor = await openArticle()

  await editor.type("look ")
  await editor.pasteFiles(["sunset.png"])

  expect(await editor.read()).toMatchObject({
    value: "look ![](sunset.png)",
    entities: [[9, 19, "attachment"]],
  })

  await editor.finishUploads()

  expect(await editor.getEvent()).toEqual({
    content: "look ![](https://blossom.example/1.png)",
    tags: [["imeta", "url https://blossom.example/1.png", "m image/png", "size 10"]],
  })

  await editor.caret(19)
  await editor.press("Backspace")

  expect(await editor.read()).toMatchObject({value: "look ", entities: []})
})

// For the first and last character of each text node the overlay draws, the textarea offset under it, which is the character's own offset when the two line up.
const probe = (editor: Editor) =>
  editor.api.evaluate(({overlay}) => {
    const walker = document.createTreeWalker(overlay, NodeFilter.SHOW_TEXT)
    const probes: [number, number | undefined][] = []

    let position = 0

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? ""

      for (const index of [0, text.length - 1]) {
        const range = document.createRange()

        range.setStart(node, index)
        range.setEnd(node, index + 1)

        const rect = range.getClientRects()[0]

        if (rect && rect.width > 1 && /\S/.test(text[index])) {
          const at = document.caretPositionFromPoint(rect.left + 1, rect.top + rect.height / 2)

          probes.push([position + index, at?.offset])
        }
      }

      position += text.length
    }

    return probes
  })

it("lines the markdown overlay up with the textarea, character for character", async () => {
  const editor = await openArticle()
  const lines = [
    "# A heading with **bold** words",
    "",
    "Some _emphasis_, `inline code`, ~~struck~~ and a [link](https://x.example) to read.",
    "> A quote that is long enough to wrap onto a second line in the test page's narrow column, with **bold** in it.",
    "- one",
    "  - two",
    "1. three",
    "```",
    "code **not bold** [not](a link)",
    "```",
    "and a mention of ",
  ]

  await editor.insertText(lines.join("\n"))
  await editor.mention("alice")
  await editor.type(" at the end")

  const {value} = await editor.read()
  const text = await editor.api.evaluate(({overlay}) => overlay.textContent)
  const probes = await probe(editor)

  expect(value).toBe(lines.join("\n") + "@alice at the end")
  expect(text).toBe(value + " ")
  expect(probes.length).toBeGreaterThan(40)
  expect(probes.filter(([offset, at]) => offset !== at)).toEqual([])
})
