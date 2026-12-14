import type {Readable} from "@welshman/store"
import type {State} from "./state"

// Sets a textarea's height to show all its text, read with the textarea collapsed, since scrollHeight never reports less than the box.
const fit = (textarea: HTMLTextAreaElement) => {
  // Collapsing a textarea to measure it can shrink a scrolled ancestor's content and clamp its scroll, so each scrolled ancestor's position is put back.
  const scrolled: [Element, number][] = []

  for (let parent = textarea.parentElement; parent; parent = parent.parentElement) {
    if (parent.scrollTop) {
      scrolled.push([parent, parent.scrollTop])
    }
  }

  const style = getComputedStyle(textarea)

  textarea.style.overflowY = "hidden"
  textarea.style.height = "0"

  const height =
    style.boxSizing === "border-box"
      ? textarea.scrollHeight +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth)
      : textarea.scrollHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)

  textarea.style.height = `${height}px`

  for (const [parent, scrollTop] of scrolled) {
    parent.scrollTop = scrollTop
  }

  // Overflow stays hidden unless the max-height cuts the text off, so a scrollbar can't narrow the text while it's measured or show for a rounded-off fraction of a pixel.
  if (textarea.scrollHeight > textarea.clientHeight) {
    textarea.style.overflowY = ""
  }
}

// Grows and shrinks a textarea with its text, between the min-height and max-height its CSS gives it, where field-sizing: content doesn't already.
export const fitHeight = (source: Readable<State>) => (textarea: HTMLTextAreaElement) => {
  if (getComputedStyle(textarea).getPropertyValue("field-sizing") !== "content") {
    let fittedValue: string | undefined
    let fittedWidth = 0
    let frame = 0

    const refit = () => {
      fit(textarea)
      fittedValue = textarea.value
      fittedWidth = textarea.offsetWidth
    }

    const onFrame = () => {
      frame = 0
      refit()
    }

    // A height written while observers deliver leaves the other observations of the page undelivered, so a new width refits in the next frame.
    const onResize = () => {
      if (!frame && textarea.offsetWidth !== fittedWidth) {
        frame = requestAnimationFrame(onFrame)
      }
    }

    const observer = new ResizeObserver(onResize)

    const unsubscribe = source.subscribe(() => {
      if (textarea.value !== fittedValue) {
        refit()
      }
    })

    observer.observe(textarea)

    return () => {
      unsubscribe()
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }
}
