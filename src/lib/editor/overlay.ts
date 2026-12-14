import {equals} from "@welshman/lib"
import type {Readable} from "@welshman/store"
import type {Entity} from "./entities"
import type {State} from "./state"

// A piece of the overlay: text, an entity's label in a mark, or runs in a styled span.
export type Run =
  | {type: "text"; text: string}
  | {type: "mark"; mark: Entity["type"]; text: string}
  | {type: "span"; style: string; runs: Run[]}

// Draws a text as runs. The overlay lays out like the textarea only while the runs hold every character of the text, in order, and change nothing but colour, opacity, background and decoration. A span that holds whole lines, with the newline after them, may also be a block.
export type Renderer = (state: Pick<State, "text" | "entities">) => Run[]

// The text between two offsets, with each entity inside them in a mark.
export const markEntities = (
  text: string,
  entities: Entity[],
  from = 0,
  to = text.length,
): Run[] => {
  const runs: Run[] = []

  let position = from

  for (const entity of entities) {
    if (entity.start >= from && entity.end <= to) {
      if (entity.start > position) {
        runs.push({type: "text", text: text.slice(position, entity.start)})
      }

      runs.push({type: "mark", mark: entity.type, text: text.slice(entity.start, entity.end)})
      position = entity.end
    }
  }

  if (to > position) {
    runs.push({type: "text", text: text.slice(position, to)})
  }

  return runs
}

const renderEntities: Renderer = ({text, entities}) => markEntities(text, entities)

const toNode = (run: Run): Node => {
  switch (run.type) {
    case "span": {
      const span = document.createElement("span")

      span.className = run.style
      span.append(...run.runs.map(toNode))

      return span
    }
    case "mark": {
      const mark = document.createElement("mark")

      mark.dataset.type = run.mark
      mark.textContent = run.text

      return mark
    }
    case "text":
      return document.createTextNode(run.text)
  }
}

// Replaces the nodes of the runs that changed, which while typing in a long article is one line's rather than all of them. The last node is the trailing space, which never changes.
const redraw = (element: HTMLElement, before: Run[], after: Run[]) => {
  const nodes = [...element.childNodes]

  let start = 0
  let end = 0

  while (start < before.length && start < after.length && equals(before[start], after[start])) {
    start++
  }

  while (
    end < before.length - start &&
    end < after.length - start &&
    equals(before[before.length - 1 - end], after[after.length - 1 - end])
  ) {
    end++
  }

  for (const node of nodes.slice(start, before.length - end)) {
    node.remove()
  }

  nodes[before.length - end].before(...after.slice(start, after.length - end).map(toNode))
}

// The element covers the textarea's content box, which a scrollbar narrows on whichever side it's on.
const align = (element: HTMLElement, textarea: HTMLTextAreaElement) => {
  const style = getComputedStyle(textarea)
  const borderLeft = parseFloat(style.borderLeftWidth)
  const borderRight = parseFloat(style.borderRightWidth)

  element.style.left = `${textarea.offsetLeft + textarea.clientLeft - borderLeft}px`
  element.style.top = `${textarea.offsetTop}px`
  element.style.width = `${textarea.clientWidth + borderLeft + borderRight}px`
  element.style.height = `${textarea.offsetHeight}px`
  element.style.direction = style.direction
  element.scrollTop = textarea.scrollTop
  element.scrollLeft = textarea.scrollLeft
}

// Draws the text again in an element behind the textarea, by default with each entity in a mark. The app styles the element like the textarea, with transparent text when only the marks' backgrounds should show.
export const drawOverlay =
  (element: HTMLElement, source: Readable<State>, render = renderEntities) =>
  (textarea: HTMLTextAreaElement) => {
    const onAlign = () => align(element, textarea)
    const observer = new ResizeObserver(onAlign)

    let drawn: State | undefined
    let runs: Run[] = []

    // A trailing newline gets a line box only when something follows it, as it does in the textarea.
    element.replaceChildren(" ")

    const unsubscribe = source.subscribe(state => {
      if (state.text !== drawn?.text || state.entities !== drawn?.entities) {
        const next = render(state)

        redraw(element, runs, next)
        onAlign()
        runs = next
        drawn = state
      }
    })

    textarea.addEventListener("scroll", onAlign)
    observer.observe(textarea)

    return () => {
      unsubscribe()
      textarea.removeEventListener("scroll", onAlign)
      observer.disconnect()
    }
  }

// Where the character at an offset of the text is on screen, read from the overlay, which lays the text out as the textarea does.
export const locate = (element: HTMLElement, offset: number) => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)

  let position = 0

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0

    if (offset < position + length) {
      const range = document.createRange()

      range.setStart(node, offset - position)
      range.setEnd(node, offset - position + 1)

      return range.getBoundingClientRect()
    }

    position += length
  }
}
