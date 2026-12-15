import {groupBy, last} from "@welshman/lib"
import {parse, ParsedType, type Parsed} from "@welshman/content"
import {
  isMarkdownLeaf,
  isMarkdownMark,
  isMarkdownNode,
  parseMarkdown,
  type MarkdownLeaf,
  type MarkdownNode,
} from "@welshman/content/markdown"
import type {Change, Patch} from "./change"
import type {Composer} from "./composer"
import type {Attachment} from "./draft"
import {mask} from "./entities"
import {isMac} from "./keys"
import {markEntities, type Renderer, type Run} from "./overlay"
import type {State} from "./state"

// A styled range of the text, with the ranges styled inside it.
export type Token = {style: string; start: number; end: number; tokens: Token[]}

// A line of a text: where it starts and ends, the style of the whole line, its tokens, and where the code block it's in starts.
export type Line = {start: number; end: number; style: string; tokens: Token[]; fence?: number}

// An edit the toolbar makes to the text at the selection.
export type Format = (state: State) => Patch

const token = (style: string, start: number, end: number, tokens: Token[] = []): Token => ({
  style,
  start,
  end,
  tokens,
})

const marker = (start: number, end: number) => token("md-mark", start, end)

const LINE_STYLES: Partial<Record<MarkdownNode["type"], string>> = {
  quote: "md-quote",
  heading: "md-heading",
  rule: "md-rule",
  table: "md-table",
}

const INLINE_STYLES: Partial<Record<MarkdownNode["type"], string>> = {
  strong: "md-strong",
  em: "md-em",
  strike: "md-strike",
  anchor: "md-link",
  image: "md-image",
}

const hasStyle = (line: Line, style: string) => line.style.split(" ").includes(style)

// The marker that opens an item, a task's box and a fence's info string stand out from other syntax.
const getMarkStyle = (parent: MarkdownNode, index: number, isTask: boolean) => {
  if (parent.type === "item" && index === 0) {
    return "md-list-mark"
  }

  if (isTask && index === 0) {
    return "md-task"
  }

  if (parent.type === "fence" && parent.lang && index === 1) {
    return "md-info"
  }

  return "md-mark"
}

const getLeafTokens = (leaf: MarkdownLeaf) => {
  const {from, to} = leaf

  switch (leaf.type) {
    case ParsedType.Code: {
      const ticks = leaf.raw.length - leaf.raw.replace(/^`+/, "").length

      return [token("md-code", from, to, [marker(from, from + ticks), marker(to - ticks, to)])]
    }
    case ParsedType.Topic:
      return [token("md-topic", from, to)]
    case ParsedType.Link:
      return [token("md-url", from, to)]
    default:
      return []
  }
}

// The tokens a text's lines hold between two offsets, cut at those offsets.
const clip = (tokens: Token[], from: number, to: number): Token[] =>
  tokens
    .filter(({start, end}) => start < to && end > from)
    .map(({style, start, end, tokens: inner}) =>
      token(style, Math.max(start, from), Math.min(end, to), clip(inner, from, to)),
    )

const parseLines = (text: string): Line[] => {
  const lines: Line[] = []
  const styles: string[][] = []

  let start = 0

  for (const line of text.split("\n")) {
    lines.push({start, end: start + line.length, style: "", tokens: []})
    styles.push([])
    start += line.length + 1
  }

  // The index of the line an offset is on.
  const find = (offset: number) => {
    let low = 0
    let high = lines.length - 1

    while (low < high) {
      const middle = Math.ceil((low + high) / 2)

      if (lines[middle].start <= offset) {
        low = middle
      } else {
        high = middle - 1
      }
    }

    return low
  }

  // The indexes of the lines a range is on, which ends on the line of its last character.
  const findAll = (from: number, to: number) => {
    const indexes: number[] = []

    for (let i = find(from); i <= find(Math.max(from, to - 1)); i++) {
      indexes.push(i)
    }

    return indexes
  }

  const styleLines = (style: string, from: number, to: number) => {
    for (const i of findAll(from, to)) {
      if (!styles[i].includes(style)) {
        styles[i].push(style)
      }
    }
  }

  // A fence's first and last lines are its fences, unless it's indented or nothing closes it.
  const styleFence = (fence: MarkdownNode) => {
    const opening = fence.children[0]
    const closing = last(fence.children)
    const indexes = findAll(fence.from, fence.to)
    const first = indexes[0]
    const final = last(indexes)
    const isFenced = isMarkdownMark(opening) && opening.from === fence.from
    const isClosed =
      isFenced && isMarkdownMark(closing) && /^[`~]+$/.test(closing.raw) && final > first

    for (const i of indexes) {
      const isFence = (isFenced && i === first) || (isClosed && i === final)

      styles[i].push(isFence ? "md-fence" : "md-codeblock")
      lines[i].fence = fence.from
    }
  }

  const collect = (node: MarkdownNode, isTask = false): Token[] =>
    node.children.flatMap((child, i) => {
      if (isMarkdownNode(child)) {
        const lineStyle = LINE_STYLES[child.type]
        const inlineStyle = INLINE_STYLES[child.type]
        const isChildTask = node.type === "item" && node.checked !== undefined && i === 1

        if (lineStyle) {
          styleLines(lineStyle, child.from, child.to)
        }

        if (child.type === "item") {
          styleLines("md-item", child.from, child.from)
        }

        if (child.type === "fence") {
          styleFence(child)
        }

        const inner = collect(child, isChildTask)

        return inlineStyle ? [token(inlineStyle, child.from, child.to, inner)] : inner
      }

      if (isMarkdownMark(child)) {
        return [token(getMarkStyle(node, i, isTask), child.from, child.to)]
      }

      return isMarkdownLeaf(child) ? getLeafTokens(child) : []
    })

  for (const styled of collect(parseMarkdown({content: text}))) {
    for (const i of findAll(styled.start, styled.end)) {
      lines[i].tokens.push(...clip([styled], lines[i].start, lines[i].end))
    }
  }

  return lines.map((line, i) => ({...line, style: styles[i].join(" ")}))
}

// Enter and the formats read the text the overlay just drew, so the last text's lines are kept.
let tokenized: {text: string; lines: Line[]} | undefined

// The lines of a text, each styled for the blocks it's in, with the tokens of the markdown on it.
export const tokenize = (text: string) => {
  if (tokenized?.text !== text) {
    tokenized = {text, lines: parseLines(text)}
  }

  return tokenized.lines
}

export const isFenced = (line: Line) => hasStyle(line, "md-codeblock") || hasStyle(line, "md-fence")

const isRule = (line: Line) => hasStyle(line, "md-rule")

// Each line in a span styled for what it is, holding its newline, with the markers, emphasis, code and links in it styled too and each entity's label whole in its mark. A code block's lines are together in a span, which can be a block since it holds whole lines. Styles may change colour, opacity, background and decoration but nothing that moves a glyph.
export const highlightMarkdown: Renderer = ({text, entities}) => {
  const toRuns = (tokens: Token[], from: number, to: number) => {
    const runs: Run[] = []

    let position = from

    for (const {style, start, end, tokens: inner} of tokens) {
      runs.push(...markEntities(text, entities, position, start), {
        type: "span",
        style,
        runs: toRuns(inner, start, end),
      })
      position = end
    }

    runs.push(...markEntities(text, entities, position, to))

    return runs
  }

  const lines = tokenize(mask(text, entities))
  const runs: Run[] = []

  let block: Run[] = []

  for (const [i, line] of lines.entries()) {
    const {start, end, style, tokens, fence} = line
    const lineRuns = toRuns(tokens, start, end)
    const isBlockEnd = lines[i + 1]?.fence !== fence

    if (i < lines.length - 1) {
      lineRuns.push({type: "text", text: "\n"})
    }

    if (fence === undefined) {
      runs.push({type: "span", style, runs: lineRuns})
    } else {
      block.push({type: "span", style, runs: lineRuns})
    }

    if (block.length > 0 && isBlockEnd) {
      runs.push({type: "span", style: "md-fenced", runs: block})
      block = []
    }
  }

  return runs
}

// The text's code blocks that open with a fence, each as its lines.
const getFences = (lines: Line[]) =>
  Array.from(groupBy(line => line.fence, lines.filter(isFenced)).values()).filter(([first]) =>
    hasStyle(first, "md-fence"),
  )

// Whether a fenced block's last line closes it.
const isClosed = (fence: Line[]) => fence.length > 1 && hasStyle(last(fence), "md-fence")

const QUOTE_PREFIX = /^(?: {0,3}>[ \t]?)*/
const ITEM_PREFIX = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]+)?/

// What Enter in a list item or a quote adds: a newline and the next item's marker at the same indent. Enter on an empty item takes its marker away instead, which ends the list. In code, only a quote around it carries on.
export const continueList = ({text, entities, selection}: State): Patch | undefined => {
  const caret = selection.end
  const masked = mask(text, entities)
  const line = tokenize(masked).find(({start, end}) => start <= caret && caret <= end)

  if (line && selection.start === caret) {
    const lineText = masked.slice(line.start, line.end)
    const quote = lineText.match(QUOTE_PREFIX)?.[0] ?? ""
    const isCode = isFenced(line)
    const isItem = hasStyle(line, "md-item") && !isCode
    const item = isItem ? lineText.slice(quote.length).match(ITEM_PREFIX) : undefined
    const prefix = quote + (item?.[0] ?? "")
    const isAfterPrefix = caret - line.start >= prefix.length

    if (prefix && isAfterPrefix && !isCode && !lineText.slice(prefix.length).trim()) {
      return {changes: [{from: line.start, to: line.end, insert: ""}]}
    }

    if (prefix && isAfterPrefix) {
      let next = quote

      if (item) {
        const [, indent, bullet, number, delimiter, space, task = ""] = item
        const nextBullet = bullet ?? `${Number(number) + 1}${delimiter}`

        next += indent + nextBullet + space + task.replace(/\[[xX]\]/, "[ ]")
      }

      return {
        changes: [{from: caret, to: caret, insert: "\n" + next}],
        selection: {start: caret + 1 + next.length, end: caret + 1 + next.length},
      }
    }
  }
}

const FENCE = /^( {0,3})(`{3,}|~{3,})/

// Enter at the end of a fence that nothing after it closes puts the closing fence below, with the caret on an empty line between.
export const closeFence = ({text, entities, selection}: State): Patch | undefined => {
  const caret = selection.end
  const masked = mask(text, entities)
  const lines = tokenize(masked)
  const line = lines.find(({start, end}) => start <= caret && caret <= end)
  const fence = getFences(lines).find(([first]) => first === line)
  const opening = line && masked.slice(line.start, line.end).match(FENCE)

  if (
    line &&
    fence &&
    opening &&
    !isClosed(fence) &&
    selection.start === caret &&
    caret === line.end
  ) {
    const [, indent, ticks] = opening

    return {
      changes: [{from: caret, to: caret, insert: "\n\n" + indent + ticks}],
      selection: {start: caret + 1, end: caret + 1},
    }
  }
}

// What Enter does in markdown: closes a fence, or continues a list.
export const breakMarkdown = (state: State) => closeFence(state) ?? continueList(state)

// Wraps the selection in a marker, or takes away the marker around it. Spaces at the selection's ends stay outside, where emphasis needs them.
const toggleWrap =
  (marker: string): Format =>
  ({text, entities, selection}) => {
    const masked = mask(text, entities)
    const selected = masked.slice(selection.start, selection.end)
    const start = selection.start + selected.length - selected.trimStart().length
    const end = Math.max(start, selection.end - (selected.length - selected.trimEnd().length))
    const size = marker.length
    const isInside =
      masked.slice(start - size, start) === marker && masked.slice(end, end + size) === marker
    const isAround =
      end - start >= size * 2 && masked.startsWith(marker, start) && masked.endsWith(marker, end)

    if (isInside) {
      return {
        changes: [
          {from: start - size, to: start, insert: ""},
          {from: end, to: end + size, insert: ""},
        ],
        selection: {start: start - size, end: end - size},
      }
    }

    if (isAround) {
      return {
        changes: [
          {from: start, to: start + size, insert: ""},
          {from: end - size, to: end, insert: ""},
        ],
        selection: {start, end: end - size * 2},
      }
    }

    return {
      changes: [
        {from: start, to: start, insert: marker},
        {from: end, to: end, insert: marker},
      ],
      selection: {start: start + size, end: end + size},
    }
  }

export const toggleBold = toggleWrap("**")

export const toggleItalic = toggleWrap("_")

// Takes the fences away from the blocks the selection touches, or wraps a selection within a line in backticks and one across lines in a fence.
export const toggleCode: Format = state => {
  const {text, entities, selection} = state
  const masked = mask(text, entities)
  const lines = getLines(masked, selection)
  const lastLine = last(lines)
  const blocks = getFences(tokenize(masked)).filter(
    fence => fence[0].start <= lastLine.start && lines[0].start <= last(fence).start,
  )

  if (blocks.length > 0) {
    const changes: Change[] = []
    const fences = blocks.flatMap(fence => (isClosed(fence) ? [fence[0], last(fence)] : [fence[0]]))

    // A fence goes with the newline after it, or at the end of the text with the one before it unless the fence above took that.
    for (const {start, end} of fences) {
      if (end < masked.length) {
        changes.push({from: start, to: end + 1, insert: ""})
      } else {
        changes.push({from: Math.max(start - 1, last(changes)?.to ?? 0), to: end, insert: ""})
      }
    }

    return {changes}
  }

  if (lines.length > 1) {
    const start = lines[0].start
    const end = lastLine.start + lastLine.text.length

    return {
      changes: [
        {from: start, to: start, insert: "```\n"},
        {from: end, to: end, insert: "\n```"},
      ],
      selection: {start: selection.start + 4, end: selection.end + 4},
    }
  }

  return toggleWrap("`")(state)
}

// The lines the selection touches. A selection that ends after a newline doesn't touch the line after it.
const getLines = (masked: string, {start, end}: State["selection"]) => {
  const touchedEnd = end > start && masked[end - 1] === "\n" ? end - 1 : end
  const starts = [start > 0 ? masked.lastIndexOf("\n", start - 1) + 1 : 0]

  for (
    let i = masked.indexOf("\n", start);
    i !== -1 && i < touchedEnd;
    i = masked.indexOf("\n", i + 1)
  ) {
    starts.push(i + 1)
  }

  return starts.map(lineStart => {
    const newline = masked.indexOf("\n", lineStart)

    return {
      start: lineStart,
      text: masked.slice(lineStart, newline === -1 ? masked.length : newline),
    }
  })
}

// Gives each line the selection touches the prefix for its place, skipping blank ones when others aren't and the ones isSkipped picks out, or takes the prefixes away when every line has one. Adding one replaces whatever replaces matches, such as another kind of list marker.
const toggleLines =
  (
    pattern: RegExp,
    prefix: (index: number) => string,
    replaces = pattern,
    isSkipped: (line: Line) => boolean = () => false,
  ): Format =>
  ({text, entities, selection}) => {
    const masked = mask(text, entities)
    const skippedStarts = tokenize(masked)
      .filter(isSkipped)
      .map(line => line.start)
    const touched = getLines(masked, selection)
    const filled = touched.filter(line => line.text.trim())
    const lines =
      filled.length > 0
        ? filled.filter(line => !skippedStarts.includes(line.start))
        : touched.slice(0, 1)
    const isPrefixed = lines.every(line => pattern.test(line.text))

    return {
      changes: lines.map(({start, text}, i) => {
        if (isPrefixed) {
          return {from: start, to: start + (text.match(pattern)?.[0].length ?? 0), insert: ""}
        }

        return {from: start, to: start + (text.match(replaces)?.[0].length ?? 0), insert: prefix(i)}
      }),
    }
  }

const LIST = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/

export const toggleHeading = toggleLines(/^#{1,6}[ \t]+/, () => "## ")

export const toggleQuote = toggleLines(/^>[ \t]?/, () => "> ")

export const toggleBullets = toggleLines(/^[-*+][ \t]+/, () => "- ", LIST, isRule)

export const toggleNumbers = toggleLines(/^\d{1,9}[.)][ \t]+/, i => `${i + 1}. `, LIST, isRule)

// Puts the selection in a link with the caret where its URL goes, or makes an empty link with the caret where its text goes.
export const insertLink: Format = ({selection}) => {
  const {start, end} = selection

  if (start < end) {
    return {
      changes: [
        {from: start, to: start, insert: "["},
        {from: end, to: end, insert: "]()"},
      ],
      selection: {start: end + 3, end: end + 3},
    }
  }

  return {
    changes: [{from: start, to: start, insert: "[]()"}],
    selection: {start: start + 1, end: start + 1},
  }
}

const getShortcut = (event: KeyboardEvent) => {
  const isMod = isMac() ? event.metaKey : event.ctrlKey

  if (isMod && !event.shiftKey && !event.altKey) {
    switch (event.key.toLowerCase()) {
      case "b":
        return toggleBold
      case "i":
        return toggleItalic
      case "k":
        return insertLink
    }
  }
}

// Mod+B, Mod+I and Mod+K make the toolbar's bold, italic and link.
export const formatOnKeys =
  (composer: Pick<Composer, "patch">) => (textarea: HTMLTextAreaElement) => {
    const onKeyDown = (event: KeyboardEvent) => {
      const format = event.isComposing || event.keyCode === 229 ? undefined : getShortcut(event)

      if (format) {
        event.preventDefault()
        composer.patch(format)
      }
    }

    textarea.addEventListener("keydown", onKeyDown)

    return () => textarea.removeEventListener("keydown", onKeyDown)
  }

// An image goes in as markdown's image syntax, and any other file as its label.
export const embedImage = ({mime}: Attachment): [string, string] =>
  mime.startsWith("image/") ? ["![](", ")"] : ["", ""]

// The entity a link opens in the app, which its href names when it's a nostr: uri of exactly one.
export const getLinkEntity = (href: string) => {
  const [, entity] = href.match(/^nostr:(n(?:event|ote|pub|profile|addr)1[a-z\d]+)$/i) || []

  return entity
}

// The leaves of markdown as a renderer reads them, with the entity each link opens, so tags come from the same grammar. An image's alt text gives none, since a reader doesn't see mentions there.
export const readMarkdown = (content: string): Parsed[] => {
  const read = (node: MarkdownNode): Parsed[] =>
    node.children.flatMap(child => {
      if (isMarkdownLeaf(child)) {
        return [child]
      }

      if (isMarkdownNode(child) && child.type !== "image") {
        const isEntityLink =
          child.type === "anchor" && Boolean(child.href && getLinkEntity(child.href))

        return isEntityLink ? [...parse({content: child.href}), ...read(child)] : read(child)
      }

      return []
    })

  return read(parseMarkdown({content}))
}
