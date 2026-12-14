// Apple's platforms take Cmd where others take Ctrl.
export const isMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform)

// A key a suggestion list took, or one that belongs to an IME, submits nothing.
const isTaken = (event: KeyboardEvent) =>
  event.defaultPrevented || event.isComposing || event.keyCode === 229

const bind = (
  element: HTMLElement,
  isSubmit: (event: KeyboardEvent) => boolean,
  submit: () => void,
) => {
  const onKeyDown = (event: KeyboardEvent) => {
    if (isSubmit(event) && !isTaken(event)) {
      event.preventDefault()
      submit()
    }
  }

  element.addEventListener("keydown", onKeyDown)

  return () => element.removeEventListener("keydown", onKeyDown)
}

// Enter submits and Shift+Enter is a newline, as in chat on a computer.
export const submitOnEnter = (submit: () => void) => (element: HTMLElement) =>
  bind(element, event => event.key === "Enter" && !event.shiftKey, submit)

// Cmd+Enter or Ctrl+Enter submits a form.
export const submitOnModEnter = (submit: () => void) => (element: HTMLElement) =>
  bind(element, event => event.key === "Enter" && (event.metaKey || event.ctrlKey), submit)

// Enter, without Shift or a modifier, asks take first, and does nothing more when take says it took the key. A phone's keyboard sends Enter as beforeinput with no key to read, so this listens there too.
export const takeEnter = (take: () => boolean) => (element: HTMLElement) => {
  let isShiftEnter = false

  const onKeyDown = (event: KeyboardEvent) => {
    const isModified = event.shiftKey || event.metaKey || event.ctrlKey || event.altKey

    isShiftEnter = event.key === "Enter" && event.shiftKey

    if (event.key === "Enter" && !isModified && !isTaken(event) && take()) {
      event.preventDefault()
    }
  }

  const onBeforeInput = (event: InputEvent) => {
    const isEnter =
      event.inputType === "insertLineBreak" ||
      event.inputType === "insertParagraph" ||
      (event.inputType === "insertText" && event.data === "\n")

    if (isEnter && !event.isComposing && !isShiftEnter && take()) {
      event.preventDefault()
    }
  }

  element.addEventListener("keydown", onKeyDown)
  element.addEventListener("beforeinput", onBeforeInput)

  return () => {
    element.removeEventListener("keydown", onKeyDown)
    element.removeEventListener("beforeinput", onBeforeInput)
  }
}
