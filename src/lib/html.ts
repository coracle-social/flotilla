import {readable} from "svelte/store"
import {sleep} from "@welshman/lib"
import {AppLauncher} from "@capacitor/app-launcher"
import {Capacitor} from "@capacitor/core"
import {Directory, Filesystem} from "@capacitor/filesystem"
import {Share} from "@capacitor/share"
export {preventDefault, stopPropagation} from "svelte/legacy"

// A native WebView follows a link out of the app itself, firing beforeunload before Capacitor hands the URL off.
export const handOffExternalNavigations = () => {
  const onNavigate = (event: NavigateEvent) => {
    const url = new URL(event.destination.url)
    const isExternal = url.origin !== location.origin && !["blob:", "data:"].includes(url.protocol)

    if (event.cancelable && isExternal) {
      event.preventDefault()
      AppLauncher.openUrl({url: url.href}).catch(console.error)
    }
  }

  if (
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable("AppLauncher") &&
    window.navigation
  ) {
    window.navigation.addEventListener("navigate", onNavigate)
  }

  return () => window.navigation?.removeEventListener("navigate", onNavigate)
}

/** Whether the tab is visible and focused, since `document.hidden` alone misses window blur. */
export const documentActive = readable(
  typeof document === "undefined" ? true : !document.hidden && document.hasFocus(),
  set => {
    if (typeof document === "undefined") {
      return
    }

    const update = () => set(!document.hidden && document.hasFocus())

    document.addEventListener("visibilitychange", update)
    window.addEventListener("blur", update)
    window.addEventListener("focus", update)

    return () => {
      document.removeEventListener("visibilitychange", update)
      window.removeEventListener("blur", update)
      window.removeEventListener("focus", update)
    }
  },
)

export const copyToClipboard = (text: string) => {
  const {activeElement} = document
  const input = document.createElement("textarea")
  const target = activeElement?.closest(".dialog-overlay") || document.body

  input.innerHTML = text
  target.appendChild(input)
  input.select()

  const result = document.execCommand("copy")

  target.removeChild(input)

  if (activeElement instanceof HTMLElement) {
    activeElement.focus()
  }

  return result
}

export type ScrollerOpts = {
  onScroll: () => any
  // Called when a check decides nothing more is wanted, rather than between requests.
  onSettle?: () => any
  element: Element
  threshold?: number
  reverse?: boolean
  delay?: number
}

export type Scroller = {
  check: () => Promise<void>
  stop: () => void
}

export const createScroller = ({
  onScroll,
  onSettle,
  element,
  delay = 1000,
  threshold = 2000,
  reverse = false,
}: ScrollerOpts) => {
  let done = false

  const container = element.classList.contains("scroll-container")
    ? element
    : element.closest(".scroll-container")

  const check = async () => {
    const isHidden = (el: Element) => !(el as HTMLElement).offsetParent || el.clientHeight === 0

    // A throw here skips the rAF below and ends scrolling for the life of the component.
    try {
      // A feed on a tab that isn't showing has nothing to fill, so it waits until it shows again.
      if (container && !isHidden(container) && element.getClientRects().length > 0) {
        // While we have empty space, fill it
        const {scrollY, innerHeight} = window
        const {scrollHeight, scrollTop, clientHeight} = container
        const viewHeight = clientHeight || innerHeight
        const offset = Math.abs(scrollTop || scrollY)
        const shouldLoad = reverse
          ? offset < threshold
          : offset + viewHeight + threshold > scrollHeight

        // Only trigger loading the first time we reach the threshold
        if (shouldLoad) {
          await onScroll()
        } else {
          await onSettle?.()
        }
      }
    } catch (error) {
      console.error(error)
    }

    // No need to check all that often
    await sleep(delay)

    if (!done) {
      requestAnimationFrame(check)
    }
  }

  requestAnimationFrame(check)

  return {
    check,
    stop: () => {
      done = true
    },
  }
}

export const isMobile = document.documentElement.ontouchstart !== undefined

const readBlobAsBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()

    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1]))
    reader.addEventListener("error", () => reject(reader.error))
    reader.readAsDataURL(blob)
  })

export const downloadBlob = async (filename: string, blob: Blob) => {
  // The <a download> blob trick is a no-op in native WebViews, so write the file and share it.
  if (["android", "ios"].includes(Capacitor.getPlatform())) {
    const {uri} = await Filesystem.writeFile({
      path: filename,
      data: await readBlobAsBase64(blob),
      directory: Directory.Cache,
    })

    await Share.share({title: filename, files: [uri]})

    return
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")

  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export const downloadText = (filename: string, text: string) =>
  downloadBlob(filename, new Blob([text], {type: "text/plain"}))

export const escapeHtml = (html: string) => {
  const element = document.createElement("div")

  element.innerText = html

  return element.innerHTML
}

export const showStream = (stream: MediaStream) => (video: HTMLVideoElement) => {
  video.srcObject = stream
}
