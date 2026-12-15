import {noop} from "@welshman/lib"
import {Capacitor, registerPlugin} from "@capacitor/core"
import type {PluginListenerHandle} from "@capacitor/core"
import {downloadBlob} from "@lib/html"

type NativeDownload = {url: string; name: string}

type WebViewDownloadPlugin = {
  addListener(
    eventName: "downloadRequested",
    listener: (download: NativeDownload) => void,
  ): Promise<PluginListenerHandle>
}

const WebViewDownload = registerPlugin<WebViewDownloadPlugin>("WebViewDownload")

const downloadFromWebView = async ({url, name}: NativeDownload) => {
  // Decrypted media is a blob url, which only this web view can read
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Download failed (HTTP ${response.status})`)
  }

  await downloadBlob(name, await response.blob())
}

export const setupWebViewDownloads = (onFailed: (name: string) => void) => {
  if (Capacitor.getPlatform() === "android") {
    const listener = WebViewDownload.addListener("downloadRequested", async download => {
      try {
        await downloadFromWebView(download)
      } catch (error) {
        console.error(error)
        onFailed(download.name)
      }
    })

    return () => {
      listener.then(handle => handle.remove())
    }
  }

  return noop
}
