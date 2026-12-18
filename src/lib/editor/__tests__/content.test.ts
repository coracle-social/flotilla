import {describe, expect, it} from "vitest"
import {breakContent, highlightContent} from "../content"
import type {State} from "../state"

const state = (text: string, start = text.length, end = start): State => ({
  text,
  entities: [],
  selection: {start, end, direction: "none"},
})

describe("highlightContent", () => {
  it("puts code and topics in spans, as the renderer reads them", () => {
    expect(highlightContent(state("a `b` #nostr"))).toEqual([
      {type: "text", text: "a "},
      {type: "span", style: "content-code", runs: [{type: "text", text: "`b`"}]},
      {type: "text", text: " "},
      {type: "span", style: "content-topic", runs: [{type: "text", text: "#nostr"}]},
    ])
  })

  it("puts a code block on lines of its own in a span with the newline after it, and one inside a line in a plain code span", () => {
    expect(highlightContent(state("a\n```\nx\n```\nb ```y``` c"))).toEqual([
      {type: "text", text: "a\n"},
      {type: "span", style: "content-codeblock", runs: [{type: "text", text: "```\nx\n```\n"}]},
      {type: "text", text: "b "},
      {type: "span", style: "content-code", runs: [{type: "text", text: "```y```"}]},
      {type: "text", text: " c"},
    ])
  })
})

describe("breakContent", () => {
  it("closes a fence that opens a block, and makes a newline in code", () => {
    expect(breakContent(state("look\n```"))).toEqual({
      changes: [{from: 8, to: 8, insert: "\n\n```"}],
      selection: {start: 9, end: 9},
    })
    expect(breakContent(state("```\nab\n```", 6))).toEqual({
      changes: [{from: 6, to: 6, insert: "\n"}],
    })
  })

  it("leaves Enter alone outside code", () => {
    expect(breakContent(state("```\nab\n```"))).toBeUndefined()
    expect(breakContent(state("plain"))).toBeUndefined()
  })

  // EDT-7: every triple backtick before the caret counts, though this one opens no code
  it.fails("leaves Enter alone after a triple backtick inside a line", () => {
    expect(breakContent(state("wrap it in ``` like this"))).toBeUndefined()
  })
})
