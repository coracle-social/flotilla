import {decryptFile, matchTags, tagSpec, tagValue} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"

export const IMAGE_CONTENT_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"]

export const VIDEO_CONTENT_TYPES = ["video/quicktime", "video/webm", "video/mp4"]

export const getUrlTags = (url: string, event: TrustedEvent) => {
  // An imeta entry is "key value" and the value may contain spaces, so split at the first one only.
  const imetas = matchTags(tagSpec("imeta"), event.tags).map(([, ...values]: string[]) =>
    values.map(value => value.split(/ (.*)/s, 2)),
  )
  const imeta = imetas.find(meta => tagValue(tagSpec("url"), meta) === url)

  if (imeta) {
    return imeta
  }

  // An event carrying imeta has said all it has to say about each url.
  return imetas.length > 0 ? [] : event.tags
}

export const getUrlContentType = (url: string, event: TrustedEvent) => {
  const tags = getUrlTags(url, event)

  return (tagValue(tagSpec("m"), tags) || tagValue(tagSpec("file-type"), tags) || "")
    .split(";")[0]
    .trim()
    .toLowerCase()
}

export const getUrlFileName = (url: string, event: TrustedEvent) => {
  const tags = getUrlTags(url, event)
  const name =
    tagValue(tagSpec("name"), tags) ||
    decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).at(-1) || "")

  // The name is someone else's to choose, and native downloads write it to disk as a path.
  return name.replace(/[\p{Cc}/\\]/gu, "_").replace(/^\.+/, "") || "file"
}

// Read from the path, so a query string or a fragment after the extension doesn't hide it.
const getUrlExtension = (url: string) => {
  try {
    return new URL(url).pathname.toLowerCase().match(/\.([^./]+)$/)?.[1] || ""
  } catch {
    return ""
  }
}

export const isImageUrl = (url: string, event: TrustedEvent) =>
  ["gif", "jpeg", "jpg", "png", "webp"].includes(getUrlExtension(url)) ||
  IMAGE_CONTENT_TYPES.includes(getUrlContentType(url, event))

export const isVideoUrl = (url: string, event: TrustedEvent) =>
  ["mov", "mp4", "webm"].includes(getUrlExtension(url)) ||
  VIDEO_CONTENT_TYPES.includes(getUrlContentType(url, event))

export const isAudioUrl = (url: string, event: TrustedEvent) =>
  ["aac", "flac", "m4a", "mp3", "oga", "ogg", "opus", "wav", "weba"].includes(
    getUrlExtension(url),
  ) || getUrlContentType(url, event).startsWith("audio/")

const getUrlDecryption = (url: string, event: TrustedEvent) => {
  const tags = getUrlTags(url, event)
  const algorithm = tagValue(tagSpec("encryption-algorithm"), tags)
  const key = tagValue(tagSpec("decryption-key"), tags)
  const nonce = tagValue(tagSpec("decryption-nonce"), tags)

  if (algorithm === "aes-gcm" && key && nonce) {
    return {algorithm, key, nonce}
  }
}

export const decryptUrlBlob = async (url: string, event: TrustedEvent, blob: Blob) => {
  const decryption = getUrlDecryption(url, event)

  if (decryption) {
    const ciphertext = new Uint8Array(await blob.arrayBuffer())
    const data = await decryptFile({ciphertext, ...decryption})

    return new Blob([new Uint8Array(data)], {type: getUrlContentType(url, event)})
  }

  return blob
}

export const fetchUrlBlob = async (url: string, event: TrustedEvent, signal?: AbortSignal) => {
  const response = await fetch(url, {signal})

  if (!response.ok) {
    throw new Error(`Attachment download failed (HTTP ${response.status}).`)
  }

  const blob = await decryptUrlBlob(url, event, await response.blob())
  signal?.throwIfAborted()
  return blob
}

export const decryptUrl = async (url: string, event: TrustedEvent, signal?: AbortSignal) => {
  if (getUrlDecryption(url, event)) {
    return URL.createObjectURL(await fetchUrlBlob(url, event, signal))
  }

  return url
}
