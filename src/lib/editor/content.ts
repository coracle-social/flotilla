import {parse, ParsedType} from "@welshman/content"
import type {Patch} from "./change"
import {mask, type Entity} from "./entities"
import {markEntities, type Renderer, type Run} from "./overlay"
import type {State} from "./state"

// The pieces of a text as the renderer reads it, each with its range.
const read = (text: string, entities: Entity[]) => {
  const masked = mask(text, entities)

  let start = masked.length - masked.trimStart().length

  return parse({content: masked}).map(({type, raw}) => {
    const piece = {type, start, end: start + raw.length}

    start = piece.end

    return piece
  })
}

// Code and topics in spans, as the renderer reads them, and each entity in a mark. A code block on lines of its own holds the newline after it, so it can be a block whose background spans the lines.
export const highlightContent: Renderer = ({text, entities}) => {
  const runs: Run[] = []

  let position = 0

  const push = (style: string, start: number, end: number) => {
    runs.push(...markEntities(text, entities, position, start), {
      type: "span",
      style,
      runs: markEntities(text, entities, start, end),
    })
    position = end
  }

  for (const {type, start, end} of read(text, entities)) {
    const isBlock =
      text.startsWith("```", start) &&
      (start === 0 || text[start - 1] === "\n") &&
      (end === text.length || text[end] === "\n")

    if (type === ParsedType.Code && isBlock) {
      push("content-codeblock", start, text[end] === "\n" ? end + 1 : end)
    } else if (type === ParsedType.Code) {
      push("content-code", start, end)
    } else if (type === ParsedType.Topic) {
      push("content-topic", start, end)
    }
  }

  return [...runs, ...markEntities(text, entities, position)]
}

// What Enter does in content. In code it's a newline, and at the end of a fence nothing after it closes, it closes the fence below, with the caret on an empty line between.
export const breakContent = ({text, entities, selection}: State): Patch | undefined => {
  const {start, end} = selection
  const masked = mask(text, entities)
  const before = masked.slice(0, start)
  const after = masked.slice(end)
  const isInCode = (before.match(/```/g) ?? []).length % 2 === 1
  const isFenceEnd = /(?:^|\n)[ \t]*```[\w+-]*$/.test(before) && /^(?:\n|$)/.test(after)

  if (isInCode && isFenceEnd && !after.includes("```")) {
    return {
      changes: [{from: start, to: end, insert: "\n\n```"}],
      selection: {start: start + 1, end: start + 1},
    }
  }

  if (isInCode) {
    return {changes: [{from: start, to: end, insert: "\n"}]}
  }
}
