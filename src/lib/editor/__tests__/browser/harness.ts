import {chromium, type Browser, type CDPSession, type JSHandle, type Page} from "@playwright/test"
import {sleep} from "@welshman/lib"
import {inject} from "vitest"
import type * as Entry from "./page"

// The bundle defines this in the page, where the functions passed to evaluate run.
declare const editorTest: typeof Entry

const HTML = "<!doctype html><html><head><meta charset='utf-8'></head><body></body></html>"

// Chrome at EDITOR_TEST_CDP serves one connection at a time, so this waits while the last test file lets go of it.
const connectOverCDP = async (url: string, tries = 40): Promise<Browser> => {
  try {
    return await chromium.connectOverCDP(url)
  } catch (error) {
    if (tries > 0) {
      await sleep(500)

      return connectOverCDP(url, tries - 1)
    }

    throw error
  }
}

const makeEditor = (page: Page, api: JSHandle<Entry.Api>, cdp: CDPSession) => {
  const settle = async () => {
    await page.evaluate(
      () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await sleep(10)
  }

  const read = () =>
    api.evaluate(({textarea, popup, log, getSnapshot}) => ({
      value: textarea.value,
      selection: [textarea.selectionStart, textarea.selectionEnd],
      entities: getSnapshot()?.entities.map(entity => [entity.start, entity.end, entity.type]),
      chips: [...document.querySelectorAll(".overlay mark")].map(mark => mark.textContent),
      popup: popup.hidden ? undefined : [...popup.children].map(item => item.textContent),
      cards: [...document.querySelectorAll(".card")].map(card => card.textContent),
      sent: log.sent.length,
    }))

  const press = async (key: string) => {
    await page.keyboard.press(key)
    await settle()
  }

  const type = (text: string) => page.keyboard.type(text)

  const undo = () => press("ControlOrMeta+KeyZ")

  const redo = () => press("ControlOrMeta+Shift+KeyZ")

  // Waits until the popup lists results for a term, rather than for one typed before it.
  const waitForPopup = (term: string) =>
    page.waitForFunction(
      term => {
        const items = [...document.querySelectorAll(".popup li")]

        return (
          items.length > 0 &&
          items.every(item => item.textContent?.toLowerCase().includes(term.toLowerCase()))
        )
      },
      term,
      {timeout: 3000},
    )

  const mention = async (term: string, downs = 0) => {
    await type("@" + term)
    await waitForPopup(term)

    for (let i = 0; i < downs; i++) {
      await press("ArrowDown")
    }

    await press("Enter")
  }

  const caret = async (start: number, end = start) => {
    await api.evaluate(
      ({textarea}, [start, end]) => textarea.setSelectionRange(start, end),
      [start, end],
    )
    await settle()
  }

  const paste = (text: string) =>
    api.evaluate(({textarea}, text) => {
      const clipboardData = new DataTransfer()

      clipboardData.setData("text/plain", text)
      textarea.dispatchEvent(
        new ClipboardEvent("paste", {clipboardData, bubbles: true, cancelable: true}),
      )
    }, text)

  const pasteFiles = (names: string[]) =>
    api.evaluate(({textarea}, names) => {
      const clipboardData = new DataTransfer()

      for (const name of names) {
        clipboardData.items.add(new File([name], name, {type: "image/png"}))
      }

      textarea.dispatchEvent(
        new ClipboardEvent("paste", {clipboardData, bubbles: true, cancelable: true}),
      )
    }, names)

  const dropFiles = (names: string[]) =>
    api.evaluate(({textarea}, names) => {
      const dataTransfer = new DataTransfer()

      for (const name of names) {
        dataTransfer.items.add(new File([name], name, {type: "image/png"}))
      }

      textarea.dispatchEvent(new DragEvent("drop", {dataTransfer, bubbles: true, cancelable: true}))
    }, names)

  // Copies or cuts the selection, and returns what went to the clipboard.
  const clip = (type: "copy" | "cut") =>
    api.evaluate(({textarea}, type) => {
      const clipboardData = new DataTransfer()

      textarea.dispatchEvent(
        new ClipboardEvent(type, {clipboardData, bubbles: true, cancelable: true}),
      )

      return clipboardData.getData("text/plain")
    }, type)

  const compose = (
    text: string,
    replacement: {replacementStart?: number; replacementEnd?: number} = {},
  ) =>
    cdp.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
      ...replacement,
    })

  const insertText = async (text: string) => {
    await cdp.send("Input.insertText", {text})
    await settle()
  }

  // An Android keyboard sends keyCode 229 and no key for most of what it does. A command makes the edit a key would.
  const key229 = (type: "rawKeyDown" | "keyUp", commands: string[] = []) =>
    cdp.send("Input.dispatchKeyEvent", {
      type,
      windowsVirtualKeyCode: 229,
      key: "Unidentified",
      code: "",
      commands,
    })

  // A touch pan, which Chrome ends with pointercancel rather than pointerup.
  const pan = async () => {
    const {x, y} = await api.evaluate(({textarea}) => {
      const rect = textarea.getBoundingClientRect()

      return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2}
    })

    await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x, y}]})
    await cdp.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x, y: y - 40}]})
    await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []})
    await settle()
  }

  // An editing command on a key the composer ignores, as the Edit menu sends one.
  const command = async (name: string) => {
    const key = {key: "F2", code: "F2", windowsVirtualKeyCode: 113}

    await cdp.send("Input.dispatchKeyEvent", {type: "rawKeyDown", ...key, commands: [name]})
    await cdp.send("Input.dispatchKeyEvent", {type: "keyUp", ...key})
    await settle()
  }

  const getEvent = () => api.evaluate(({composer}) => composer.getEvent())

  const finishUploads = () => api.evaluate(({finishUploads}) => finishUploads())

  return {
    page,
    api,
    settle,
    read,
    press,
    type,
    undo,
    redo,
    waitForPopup,
    mention,
    caret,
    paste,
    pasteFiles,
    dropFiles,
    clip,
    compose,
    insertText,
    key229,
    pan,
    command,
    getEvent,
    finishUploads,
  }
}

export type Editor = ReturnType<typeof makeEditor>

// Opens Chrome for one test file, headless or at EDITOR_TEST_CDP. Each open gives a fresh page with a composer on it.
export const launch = async () => {
  const url = process.env.EDITOR_TEST_CDP
  // Playwright hides scrollbars in headless Chrome, and the overlay has to line up beside one.
  const browser = url
    ? await connectOverCDP(url)
    : await chromium.launch({ignoreDefaultArgs: ["--hide-scrollbars"]})
  const context = browser.contexts()[0] ?? (await browser.newContext())

  let page: Page | undefined

  const open = async (options: Entry.MountOptions = {}) => {
    await page?.close()
    page = await context.newPage()
    await page.setViewportSize({width: 800, height: 600})
    await page.setContent(HTML)
    await page.addScriptTag({content: inject("bundle")})

    const api = await page.evaluateHandle(options => editorTest.mount(options), options)
    const cdp = await context.newCDPSession(page)

    page.on("pageerror", error => console.error(error))
    await page.click("textarea")

    return makeEditor(page, api, cdp)
  }

  const close = () => browser.close()

  return {open, close}
}
