import {chunk, last} from "@welshman/lib"
import type {Change, Patch} from "./change"
import type {Composer} from "./composer"
import type {Attachment} from "./draft"
import {mask} from "./entities"
import {isMac} from "./keys"
import {markEntities, type Renderer, type Run} from "./overlay"
import type {State} from "./state"

// A styled range of a line, in the line's offsets, with the ranges styled inside it.
export type Token = {style: string; start: number; end: number; tokens: Token[]}

// A line of a text: where it starts and ends, the style of the whole line, and its tokens.
export type Line = {start: number; end: number; style: string; tokens: Token[]}

// An edit the toolbar makes to the text at the selection.
export type Format = (state: State) => Patch

const token = (style: string, start: number, end: number, tokens: Token[] = []): Token => ({
  style,
  start,
  end,
  tokens,
})

const marker = (start: number, end: number) => token("md-mark", start, end)

// The prototype's inline syntax, from the most binding. Earlier alternatives win at the same offset.
const INLINE = new RegExp(
  [
    String.raw`(?<escape>\\[!-/:-@[-\x60{-~])`,
    String.raw`(?<code>(?<ticks>\x60+)[^\x60]+?\k<ticks>)`,
    String.raw`(?<image>!\[(?<alt>[^\]\n]*)\]\([^)\s]*\))`,
    String.raw`(?<link>\[(?<label>[^[\]\n]+)\]\((?:[^()\s]|\([^()\s]*\))*\))`,
    String.raw`(?<url>https?:\/\/[^\s<>()]*[^\s<>().,:;!?"'])`,
    String.raw`(?<topic>#[^\s!"#$%&'()*+,\-./:;<=>?@[\\\]^_\x60{|}~]+)`,
    String.raw`(?<strong>(?<strongMarker>\*\*|__)\S(?:.*?\S)??\k<strongMarker>)`,
    String.raw`(?<strike>~~\S(?:.*?\S)??~~)`,
    String.raw`(?<em>(?<emMarker>[*_])[^\s*_](?:.*?[^\s*_])??\k<emMarker>)`,
  ].join("|"),
  "g",
)

const isWordChar = (char = "") => /\w/.test(char)

// The tokens of text that starts at offset in its line.
const tokenizeInline = (text: string, offset: number): Token[] => {
  const pattern = new RegExp(INLINE)
  const tokens: Token[] = []

  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const {groups = {}, index} = match
    const raw = match[0]
    const start = offset + index
    const end = start + raw.length

    // snake_case_words aren't emphasis, and a number isn't a topic, as the content parser has it. Nor is a # after a word character, checked here because lookbehind needs iOS 16.4.
    if (
      (groups.emMarker === "_" &&
        (isWordChar(text[index - 1]) || isWordChar(text[index + raw.length]))) ||
      (groups.topic && (isWordChar(text[index - 1]) || /^#\d+$/.test(groups.topic)))
    ) {
      pattern.lastIndex = index + 1
    } else if (groups.escape) {
      tokens.push(marker(start, start + 1))
    } else if (groups.code) {
      const ticks = groups.ticks.length

      tokens.push(
        token("md-code", start, end, [marker(start, start + ticks), marker(end - ticks, end)]),
      )
    } else if (groups.image) {
      const altEnd = start + 2 + groups.alt.length

      tokens.push(
        token("md-image", start, end, [
          marker(start, start + 2),
          marker(altEnd, altEnd + 2),
          token("md-url", altEnd + 2, end - 1),
          marker(end - 1, end),
        ]),
      )
    } else if (groups.link) {
      const labelEnd = start + 1 + groups.label.length

      tokens.push(
        token("md-link", start, end, [
          marker(start, start + 1),
          ...tokenizeInline(groups.label, start + 1),
          marker(labelEnd, labelEnd + 2),
          token("md-url", labelEnd + 2, end - 1),
          marker(end - 1, end),
        ]),
      )
    } else if (groups.url) {
      tokens.push(token("md-url", start, end))
    } else if (groups.topic) {
      tokens.push(token("md-topic", start, end))
    } else {
      const size = groups.strong || groups.strike ? 2 : 1
      const style = groups.strong ? "md-strong" : groups.strike ? "md-strike" : "md-em"

      tokens.push(
        token(style, start, end, [
          marker(start, start + size),
          ...tokenizeInline(raw.slice(size, -size), start + size),
          marker(end - size, end),
        ]),
      )
    }
  }

  return tokens
}

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/
const HEADING = /^( {0,3}#{1,6})((?:[ \t].*)?)$/
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const QUOTE = /^((?: {0,3}>[ \t]?)+)(.*)$/
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t])?(.*)$/
const TABLE = /^[ \t]*\|.*\|[ \t]*$/

// The style and tokens of a line outside a code block, which starts at offset in its line. They don't depend on the lines around it.
const parseLine = (text: string, offset: number): Pick<Line, "style" | "tokens"> => {
  const quote = text.match(QUOTE)
  const heading = text.match(HEADING)
  const item = text.match(ITEM)

  if (quote) {
    const [, prefix, rest] = quote
    const inner = parseLine(rest, offset + prefix.length)

    return {
      style: `md-quote ${inner.style}`.trim(),
      tokens: [marker(offset, offset + prefix.length), ...inner.tokens],
    }
  }

  if (heading) {
    const [, hashes, rest] = heading

    return {
      style: "md-heading",
      tokens: [
        marker(offset, offset + hashes.length),
        ...tokenizeInline(rest, offset + hashes.length),
      ],
    }
  }

  if (RULE.test(text)) {
    return {style: "md-rule", tokens: [marker(offset, offset + text.length)]}
  }

  if (item) {
    const [, indent, bullet, space, task = "", rest] = item
    const bulletStart = offset + indent.length
    const taskStart = bulletStart + bullet.length + space.length
    const restStart = taskStart + task.length
    const tokens = [token("md-list-mark", bulletStart, bulletStart + bullet.length)]

    if (task) {
      tokens.push(token("md-task", taskStart, restStart))
    }

    return {style: "md-item", tokens: [...tokens, ...tokenizeInline(rest, restStart)]}
  }

  if (TABLE.test(text)) {
    const tokens: Token[] = []

    let start = offset

    for (const cell of text.split("|")) {
      tokens.push(...tokenizeInline(cell, start))
      start += cell.length

      if (start < offset + text.length) {
        tokens.push(marker(start, start + 1))
        start += 1
      }
    }

    return {style: "md-table", tokens}
  }

  return {style: "", tokens: tokenizeInline(text, offset)}
}

// Most lines don't change between keys, so each is parsed once.
const cache = new Map<string, Pick<Line, "style" | "tokens">>()

const getLine = (text: string) => {
  let line = cache.get(text)

  if (!line) {
    if (cache.size > 20000) {
      cache.clear()
    }

    line = parseLine(text, 0)
    cache.set(text, line)
  }

  return line
}

// The lines of a text, styled for what they are. A fence carries from line to line, and a paragraph line above === or --- is a heading.
export const tokenize = (text: string): Line[] => {
  const texts = text.split("\n")
  const lines: Line[] = []

  let start = 0
  let fence: string | undefined
  let isUnderline = false

  for (const [i, line] of texts.entries()) {
    const end = start + line.length
    const opening = line.match(FENCE)
    const push = ({style, tokens}: Pick<Line, "style" | "tokens">) =>
      lines.push({start, end, style, tokens})

    if (fence) {
      const trimmed = line.trim()
      const isClosing = trimmed.startsWith(fence) && /^[`~]+$/.test(trimmed)

      if (isClosing) {
        fence = undefined
        push({style: "md-fence", tokens: [marker(0, line.length)]})
      } else {
        push({style: "md-codeblock", tokens: []})
      }
    } else if (opening) {
      const [, indent, ticks, info] = opening
      const tokens = [marker(0, indent.length + ticks.length)]

      if (info) {
        tokens.push(token("md-info", indent.length + ticks.length, line.length))
      }

      fence = ticks
      push({style: "md-fence", tokens})
    } else if (isUnderline) {
      isUnderline = false
      push({style: "md-heading", tokens: [marker(0, line.length)]})
    } else {
      const parsed = getLine(line)

      if (!parsed.style && line.trim() && SETEXT.test(texts[i + 1] ?? "")) {
        isUnderline = true
        push({style: "md-heading", tokens: parsed.tokens})
      } else {
        push(parsed)
      }
    }

    start = end + 1
  }

  return lines
}

export const isFenced = ({style}: Line) => style === "md-codeblock" || style === "md-fence"

const isRule = ({style}: Line) => style.split(" ").includes("md-rule")

// Each line in a span styled for what it is, holding its newline, with the markers, emphasis, code and links in it styled too and each entity's label whole in its mark. A fenced block's lines are together in a span, which can be a block since it holds whole lines. Styles may change colour, opacity, background and decoration but nothing that moves a glyph.
export const highlightMarkdown: Renderer = ({text, entities}) => {
  const toRuns = (tokens: Token[], lineStart: number, from: number, to: number) => {
    const runs: Run[] = []

    let position = from

    for (const {style, start, end, tokens: inner} of tokens) {
      runs.push(...markEntities(text, entities, position, lineStart + start), {
        type: "span",
        style,
        runs: toRuns(inner, lineStart, lineStart + start, lineStart + end),
      })
      position = lineStart + end
    }

    runs.push(...markEntities(text, entities, position, to))

    return runs
  }

  const lines = tokenize(mask(text, entities))
  const runs: Run[] = []

  let block: Run[] = []

  for (const [i, line] of lines.entries()) {
    const {start, end, style, tokens} = line
    const lineRuns = toRuns(tokens, start, start, end)
    const isLast = i === lines.length - 1

    if (!isLast) {
      lineRuns.push({type: "text", text: "\n"})
    }

    if (isFenced(line)) {
      block.push({type: "span", style, runs: lineRuns})
    } else {
      runs.push({type: "span", style, runs: lineRuns})
    }

    // A block ends at its closing fence, or at the end of the text while it's open.
    if (block.length > 0 && (isLast || (style === "md-fence" && block.length > 1))) {
      runs.push({type: "span", style: "md-fenced", runs: block})
      block = []
    }
  }

  return runs
}

const QUOTE_PREFIX = /^(?: {0,3}>[ \t]?)*/
const ITEM_PREFIX = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]+)?/

// What Enter in a list item or a quote adds: a newline and the next item's marker at the same indent. Enter on an empty item takes its marker away instead, which ends the list.
export const continueList = ({text, entities, selection}: State): Patch | undefined => {
  const caret = selection.end
  const masked = mask(text, entities)
  const line = tokenize(masked).find(({start, end}) => start <= caret && caret <= end)

  if (line && selection.start === caret && !isFenced(line)) {
    const lineText = masked.slice(line.start, line.end)
    const quote = lineText.match(QUOTE_PREFIX)?.[0] ?? ""
    const isItem = line.style.split(" ").includes("md-item")
    const item = isItem ? lineText.slice(quote.length).match(ITEM_PREFIX) : undefined
    const prefix = quote + (item?.[0] ?? "")
    const isAfterPrefix = caret - line.start >= prefix.length

    if (prefix && isAfterPrefix && !lineText.slice(prefix.length).trim()) {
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

// Enter at the end of a fence that nothing after it closes puts the closing fence below, with the caret on an empty line between.
export const closeFence = ({text, entities, selection}: State): Patch | undefined => {
  const caret = selection.end
  const masked = mask(text, entities)
  const lines = tokenize(masked)
  const index = lines.findIndex(({start, end}) => start <= caret && caret <= end)
  const fences = lines.filter(line => line.style === "md-fence")
  const line = lines[index]
  const opening = masked.slice(line.start, line.end).match(FENCE)
  const isOpening = fences.indexOf(line) === fences.length - 1 && fences.length % 2 === 1

  if (opening && isOpening && selection.start === caret && caret === line.end) {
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
  const fences = tokenize(masked).filter(line => line.style === "md-fence")
  const blocks = chunk(2, fences).filter(
    ([opening, closing]) =>
      opening.start <= lastLine.start && lines[0].start <= (closing?.start ?? masked.length),
  )

  if (blocks.length > 0) {
    const changes: Change[] = []

    // A fence goes with the newline after it, or at the end of the text with the one before it unless the fence above took that.
    for (const {start, end} of blocks.flat()) {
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
