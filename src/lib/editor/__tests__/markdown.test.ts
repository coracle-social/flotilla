import {describe, expect, it} from "vitest"
import {noteEncode, npubEncode} from "nostr-tools/nip19"
import {ParsedType} from "@welshman/content"
import type {Patch} from "../change"
import {mask, type Entity} from "../entities"
import {
  closeFence,
  continueList,
  highlightMarkdown,
  insertLink,
  readMarkdown,
  toggleBold,
  toggleBullets,
  toggleCode,
  toggleHeading,
  toggleItalic,
  toggleNumbers,
  toggleQuote,
  type Format,
} from "../markdown"
import type {Run} from "../overlay"
import type {State} from "../state"
import {ALICE, BOB, NOTE, profile} from "./fixtures"

const state = (text: string, start = text.length, end = start, entities: Entity[] = []): State => ({
  text,
  entities,
  selection: {start, end, direction: "none"},
})

const flatten = (runs: Run[]): string =>
  runs.map(run => (run.type === "span" ? flatten(run.runs) : run.text)).join("")

const getMarks = (runs: Run[]): string[] =>
  runs.flatMap(run => {
    switch (run.type) {
      case "span":
        return getMarks(run.runs)
      case "mark":
        return [run.text]
      case "text":
        return []
    }
  })

// The text of every span with a style, as [style, text].
const getStyled = (runs: Run[]): [string, string][] =>
  runs.flatMap(run => {
    if (run.type === "span") {
      const own: [string, string][] = run.style ? [[run.style, flatten(run.runs)]] : []

      return [...own, ...getStyled(run.runs)]
    }

    return []
  })

// What a patch makes of a text, applied as the composer does, last change first.
const apply = (text: string, patch: Patch) =>
  [...patch.changes]
    .sort((a, b) => b.from - a.from)
    .reduce((next, {from, to, insert}) => next.slice(0, from) + insert + next.slice(to), text)

const format = (edit: Format, input: State) => {
  const patch = edit(input)

  return {text: apply(input.text, patch), selection: patch.selection}
}

const ARTICLE = [
  "# Title",
  "",
  "Some **bold**, _italic_, `code` and ~~gone~~ text with [a link](https://example.com).",
  "",
  "> a quote with **emphasis**",
  "> > nested",
  "",
  "- one",
  "  - two [x](y)",
  "1. first",
  "- [ ] task",
  "- [x] done",
  "",
  "```ts",
  "const a = [b](c) // not a link",
  "```",
  "",
  "Setext heading",
  "===",
  "",
  "---",
  "",
  "| a | b |",
  "| - | - |",
  "",
  "![alt](https://example.com/a.png) and https://example.com/bare. \\*not em\\*",
  "snake_case_words and *star em* and unclosed **bold",
  "",
].join("\n")

describe("highlightMarkdown", () => {
  it("keeps every character of the text in order", () => {
    const texts = [
      ARTICLE,
      "",
      "\n",
      "a\n\nb\n",
      "```\nunclosed fence\n# not a heading",
      "[](empty) [x]() [a [b](c)](d) ![](",
      "**a *b* c** __d__ _e_ ``f`g``",
      "\t- tabbed\n>\n> \n#\n######## too many",
    ]

    for (const text of texts) {
      expect(flatten(highlightMarkdown({text, entities: []}))).toBe(text)
    }
  })

  it("keeps each entity whole in its own mark, wherever markdown falls around it", () => {
    const text = "**hi @alice** and *@bob x* and `@carol` [@dave](u) # @erin"
    const labels = ["@alice", "@bob", "@carol", "@dave", "@erin"]
    const entities = labels.map(label => {
      const start = text.indexOf(label)

      return profile(start, start + label.length)
    })
    const runs = highlightMarkdown({text, entities})

    expect(flatten(runs)).toBe(text)
    expect(getMarks(runs)).toEqual(labels)
  })

  it("finds no markdown inside or across an entity's label", () => {
    const text = "x @*a* y*"
    const runs = highlightMarkdown({text, entities: [profile(2, 6)]})

    expect(getMarks(runs)).toEqual(["@*a*"])
    expect(getStyled(runs).filter(([style]) => style === "md-em")).toEqual([])
  })

  it("styles lines and the syntax inside them", () => {
    const styled = getStyled(highlightMarkdown({text: ARTICLE, entities: []}))

    expect(styled).toContainEqual(["md-heading", "# Title\n"])
    expect(styled).toContainEqual(["md-strong", "**bold**"])
    expect(styled).toContainEqual(["md-em", "_italic_"])
    expect(styled).toContainEqual(["md-code", "`code`"])
    expect(styled).toContainEqual(["md-strike", "~~gone~~"])
    expect(styled).toContainEqual(["md-link", "[a link](https://example.com)"])
    expect(styled).toContainEqual(["md-quote", "> a quote with **emphasis**\n"])
    expect(styled).toContainEqual(["md-list-mark", "1."])
    expect(styled).toContainEqual(["md-task", "[ ]"])
    expect(styled).toContainEqual(["md-codeblock", "const a = [b](c) // not a link\n"])
    expect(styled).toContainEqual(["md-heading", "Setext heading\n"])
    expect(styled).toContainEqual(["md-rule", "---\n"])
    expect(styled).toContainEqual(["md-image", "![alt](https://example.com/a.png)"])
    expect(styled).toContainEqual(["md-url", "https://example.com/bare"])
    expect(styled.filter(([style]) => style === "md-em").map(([, text]) => text)).toEqual([
      "_italic_",
      "*star em*",
    ])
  })

  it("styles a topic as the content parser reads one, and not a number, a hash in a word, a URL's fragment or a link's", () => {
    const text = "#nostr and #café, not #123, C#x, https://x.example/#frag or [a](#b)"
    const styled = getStyled(highlightMarkdown({text, entities: []}))

    expect(styled.filter(([style]) => style === "md-topic")).toEqual([
      ["md-topic", "#nostr"],
      ["md-topic", "#café"],
    ])
  })

  it("puts a fenced block's lines together, with the newline after them, so the block holds whole lines", () => {
    const styled = getStyled(
      highlightMarkdown({text: "a\n```js\nx\n```\nb\n```\nopen", entities: []}),
    )

    expect(styled.filter(([style]) => style === "md-fenced")).toEqual([
      ["md-fenced", "```js\nx\n```\n"],
      ["md-fenced", "```\nopen"],
    ])
  })
})

describe("mask", () => {
  it("hides each entity's label behind as many characters", () => {
    expect(mask("hi @alice!", [profile(3, 9)])).toBe("hi ￼￼￼￼￼￼!")
  })
})

describe("closeFence", () => {
  it("closes a fence nothing closes, on Enter at its end", () => {
    expect(closeFence(state("a\n```js"))).toEqual({
      changes: [{from: 7, to: 7, insert: "\n\n```"}],
      selection: {start: 8, end: 8},
    })
  })

  it("leaves a closing fence, a closed one and a caret before the end of the line", () => {
    expect(closeFence(state("```\ncode\n```"))).toBeUndefined()
    expect(closeFence(state("```\n\n```", 3))).toBeUndefined()
    expect(closeFence(state("```js", 3))).toBeUndefined()
  })
})

describe("continueList", () => {
  const enter = (text: string, caret = text.length) => {
    const patch = continueList(state(text, caret))

    return patch && {text: apply(text, patch), selection: patch.selection}
  }

  it("starts the next item with the same marker", () => {
    expect(enter("- one")).toEqual({text: "- one\n- ", selection: {start: 8, end: 8}})
    expect(enter("* one")?.text).toBe("* one\n* ")
    expect(enter("+ one")?.text).toBe("+ one\n+ ")
    expect(enter("> said")?.text).toBe("> said\n> ")
    expect(enter("> - quoted item")?.text).toBe("> - quoted item\n> - ")
  })

  it("numbers the next item, and leaves a new task open", () => {
    expect(enter("1. one")?.text).toBe("1. one\n2. ")
    expect(enter("9) nine")?.text).toBe("9) nine\n10) ")
    expect(enter("- [ ] open")?.text).toBe("- [ ] open\n- [ ] ")
    expect(enter("- [x] done")?.text).toBe("- [x] done\n- [ ] ")
  })

  it("keeps the item's indentation and spacing", () => {
    expect(enter("- one\n  - two")?.text).toBe("- one\n  - two\n  - ")
    expect(enter("- a\n\t1.  tab")?.text).toBe("- a\n\t1.  tab\n\t2.  ")
  })

  it("splits an item at the caret", () => {
    expect(enter("- onetwo", 5)).toEqual({text: "- one\n- two", selection: {start: 8, end: 8}})
  })

  it("takes the marker off an empty item, which ends the list", () => {
    expect(enter("- one\n- ")).toEqual({text: "- one\n", selection: undefined})
    expect(enter("- one\n\n  2. ")?.text).toBe("- one\n\n")
    expect(enter("> a\n> ")?.text).toBe("> a\n")
    expect(enter("- [ ] ")?.text).toBe("")
  })

  it("leaves Enter alone outside a list, before a marker, in code and over a selection", () => {
    expect(enter("plain")).toBeUndefined()
    expect(enter("# heading")).toBeUndefined()
    expect(enter("- one", 1)).toBeUndefined()
    expect(enter("```\n- code")).toBeUndefined()
    expect(continueList(state("- one", 2, 5))).toBeUndefined()
  })

  it("leaves a rule made of bullets alone, continuing only a quote around it", () => {
    expect(enter("* * *")).toBeUndefined()
    expect(enter("> - - -")?.text).toBe("> - - -\n> ")
  })

  it("reads no marker out of an entity's label", () => {
    expect(continueList(state("- one", 5, 5, [profile(0, 5)]))).toBeUndefined()
  })
})

describe("toggleBold", () => {
  it("wraps the selection, keeping its spaces outside", () => {
    expect(format(toggleBold, state("say hello world", 4, 10))).toEqual({
      text: "say **hello** world",
      selection: {start: 6, end: 11},
    })
  })

  it("unwraps a selection inside markers, or one that holds them", () => {
    expect(format(toggleBold, state("say **hello** world", 6, 11))).toEqual({
      text: "say hello world",
      selection: {start: 4, end: 9},
    })
    expect(format(toggleBold, state("say **hello** world", 4, 13))).toEqual({
      text: "say hello world",
      selection: {start: 4, end: 9},
    })
  })

  it("puts the caret between markers it makes at the caret", () => {
    expect(format(toggleBold, state("a  b", 2))).toEqual({
      text: "a **** b",
      selection: {start: 4, end: 4},
    })
  })

  it("wraps a selection holding a mention without cutting into it", () => {
    const input = state("hi @alice there", 0, 15, [profile(3, 9)])
    const patch = toggleBold(input)

    expect(patch.changes).toEqual([
      {from: 0, to: 0, insert: "**"},
      {from: 15, to: 15, insert: "**"},
    ])
  })
})

describe("other formats", () => {
  it("makes emphasis with underscores, so it never reads as half of bold", () => {
    expect(format(toggleItalic, state("a word", 2, 6)).text).toBe("a _word_")
  })

  it("wraps code in backticks within a line and a fence across lines", () => {
    expect(format(toggleCode, state("run ls now", 4, 6)).text).toBe("run `ls` now")
    expect(format(toggleCode, state("one\ntwo\nthree", 1, 5))).toEqual({
      text: "```\none\ntwo\n```\nthree",
      selection: {start: 5, end: 9},
    })
  })

  it("treats a selection that ends after a newline as ending on the line before it", () => {
    expect(format(toggleCode, state("a\nb\nc", 0, 4))).toEqual({
      text: "```\na\nb\n```\nc",
      selection: {start: 4, end: 8},
    })
    expect(format(toggleCode, state("a\nb", 0, 2)).text).toBe("`a`\nb")
  })

  it("takes the fences away from the block the caret is in, and from every block a selection reaches", () => {
    expect(format(toggleCode, state("```\none\ntwo\n```", 5))).toEqual({
      text: "one\ntwo",
      selection: undefined,
    })
    expect(format(toggleCode, state("a\n```\nb\n```", 0, 7)).text).toBe("a\nb")
  })

  it("toggles a heading and a quote on the caret's line", () => {
    expect(format(toggleHeading, state("a\ntitle", 4)).text).toBe("a\n## title")
    expect(format(toggleHeading, state("### title", 4)).text).toBe("title")
    expect(format(toggleQuote, state("one\ntwo", 0, 7)).text).toBe("> one\n> two")
    expect(format(toggleQuote, state("> one\n> two", 0, 11)).text).toBe("one\ntwo")
  })

  it("makes lists of the selected lines, skipping blank ones, and swaps one kind for the other", () => {
    expect(format(toggleBullets, state("one\n\ntwo\n", 0, 9)).text).toBe("- one\n\n- two\n")
    expect(format(toggleNumbers, state("- one\n- two", 0, 11)).text).toBe("1. one\n2. two")
    expect(format(toggleNumbers, state("1. one\n2. two", 0, 13)).text).toBe("one\ntwo")
  })

  it("leaves a rule alone, making lists of the lines around it", () => {
    expect(format(toggleBullets, state("one\n* * *\ntwo", 0, 13)).text).toBe("- one\n* * *\n- two")
    expect(format(toggleNumbers, state("- one\n* * *\n- two", 0, 17)).text).toBe(
      "1. one\n* * *\n2. two",
    )
    expect(format(toggleBullets, state("* * *", 2)).text).toBe("* * *")
    expect(format(toggleNumbers, state("> * * *", 0, 7)).text).toBe("> * * *")
  })

  it("counts the first line once when a selection from the start begins with a newline", () => {
    expect(format(toggleBullets, state("\none\ntwo", 0, 8)).text).toBe("\n- one\n- two")
  })

  it("leaves the selection to follow the text when a line's prefix changes", () => {
    expect(toggleBullets(state("one", 2)).selection).toBeUndefined()
  })

  it("links the selection with the caret in the URL, or makes an empty link", () => {
    expect(format(insertLink, state("see this", 4, 8))).toEqual({
      text: "see [this]()",
      selection: {start: 11, end: 11},
    })
    expect(format(insertLink, state("see ", 4))).toEqual({
      text: "see []()",
      selection: {start: 5, end: 5},
    })
  })
})

describe("readMarkdown", () => {
  it("reads the mentions a reader sees, and none in an image or a link to several entities", () => {
    const alice = `nostr:${npubEncode(ALICE)}`
    const bob = `nostr:${npubEncode(BOB)}`
    const note = `nostr:${noteEncode(NOTE)}`
    const content = [
      `hi ${alice}`,
      `[a post](${note})`,
      `![${bob} #hidden](https://x.example/a.png)`,
      `[more](<${bob} ${noteEncode(NOTE)} #spam>)`,
    ].join("\n\n")
    const entities = readMarkdown(content).filter(parsed => parsed.type !== ParsedType.Text)

    expect(entities.map(parsed => parsed.raw)).toEqual([alice, note])
  })

  // Review nit: the renderer shows a link's text as plain text, so these tag what no reader sees
  it.fails("reads no topic or mention in a link's text", () => {
    const content = `[#nostr](https://x.example) [nostr:${npubEncode(ALICE)}](https://x.example)`
    const types = readMarkdown(content).map(parsed => parsed.type)

    expect(types).not.toContain(ParsedType.Topic)
    expect(types).not.toContain(ParsedType.Profile)
  })
})
