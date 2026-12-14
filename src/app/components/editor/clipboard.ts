import {spec} from "@welshman/lib"
import {Clipboard} from "@capacitor/clipboard"
import {Capacitor} from "@capacitor/core"

const nativeClipboardAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Clipboard")

const hasStandardPastePayload = (event: ClipboardEvent) => {
  const clipboardData = event.clipboardData

  if (!clipboardData) {
    return false
  }

  if (Array.from(clipboardData.items).some(spec({kind: "file"}))) {
    return true
  }

  if (clipboardData.types.includes("text/html")) {
    return true
  }

  return clipboardData.getData("text/plain") !== ""
}

const getNativeClipboardImage = async () => {
  try {
    const {type, value} = await Clipboard.read()

    if (!type.startsWith("image/") || value === "") {
      return undefined
    }

    const imageData = value.startsWith("data:") ? value : `data:${type};base64,${value}`
    const blob = await fetch(imageData).then(res => res.blob())

    if (!blob.type.startsWith("image/")) {
      return undefined
    }

    const extension = type.split("/")[1]?.split("+")[0] || "png"

    return new File([blob], `clipboard-image.${extension}`, {type: blob.type || type})
  } catch {
    return undefined
  }
}

// A phone's clipboard can hold an image the web clipboard doesn't show, so a paste with nothing in it reads the native one.
export const pasteNativeImage = (onFiles: (files: File[]) => void) => (element: HTMLElement) => {
  const onPaste = (event: ClipboardEvent) => {
    if (nativeClipboardAvailable() && !hasStandardPastePayload(event)) {
      event.preventDefault()

      getNativeClipboardImage().then(file => {
        if (file) {
          onFiles([file])
        }
      })
    }
  }

  element.addEventListener("paste", onPaste)

  return () => element.removeEventListener("paste", onPaste)
}
