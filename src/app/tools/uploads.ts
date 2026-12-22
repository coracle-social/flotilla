import type {Maybe} from "@welshman/lib"
import {first, ms, normalizeUrl, parseJson, sha256, simpleCache, uniq} from "@welshman/lib"
import {canUploadBlob, encryptFile, makeBlossomAuthEvent, uploadBlob} from "@welshman/util"
import {Nip01Signer} from "@welshman/signer"
import {app} from "@app/core/app"
import {blossomServerLists, relays} from "@app/core/plugins"
import {DEFAULT_BLOSSOM_SERVERS} from "@app/core/env"

export const normalizeBlossomUrl = (url: string) => normalizeUrl(url.replace(/^ws/, "http"))

// 20 seconds plus the file's own time at 50 KB/s, a rate slower than any connection that could finish it.
const uploadDeadline = (file: File) => ms(20) + ms(file.size / 50_000)

export const fetchHasBlossomSupport = async (url: string) => {
  if (relays.get().get(url)?.hasNip("BUD-02")) {
    return true
  }

  const server = normalizeBlossomUrl(url)
  const $signer = app.get().user?.signer || Nip01Signer.ephemeral()
  const signal = AbortSignal.timeout(ms(10))
  const headers: Record<string, string> = {
    "X-Content-Type": "text/plain",
    "X-Content-Length": "1",
    "X-SHA-256": "73cb3858a687a8494ca3323053016282f3dad39d42cf62ca4e79dda2aac7d9ac",
  }

  try {
    const authEvent = await $signer.sign(makeBlossomAuthEvent({action: "upload", server}))
    const res = await canUploadBlob(server, {authEvent, headers, signal})

    return res.status === 200
  } catch (e) {
    if (!signal.aborted && !String(e).match(/Failed to fetch|NetworkError/)) {
      console.error(e)
    }
  }

  return false
}

export const hasBlossomSupport = simpleCache(([url]: [string]) => fetchHasBlossomSupport(url))

export type GetBlossomServerOptions = {
  url?: string
}

const getUserBlossomServer = () => {
  const $pubkey = app.get().user?.pubkey

  if ($pubkey) {
    const userUrl = first(blossomServerLists.get().urls($pubkey).get())

    if (userUrl) {
      return normalizeBlossomUrl(userUrl)
    }
  }

  return first(DEFAULT_BLOSSOM_SERVERS)!
}

// The servers to try in turn: a space's own media server, then the user's, which takes what a space keeps for its members.
export const getBlossomServers = async (options: GetBlossomServerOptions = {}) => {
  const userServer = getUserBlossomServer()

  if (options.url && (await hasBlossomSupport(options.url))) {
    return uniq([normalizeBlossomUrl(options.url), userServer])
  }

  return [userServer]
}

export type CompressFileOptions = {
  maxWidth?: number
  maxHeight?: number
  quality?: number
  mimeType?: string
}

const compressFile = async (file: File, options: CompressFileOptions) => {
  const {default: Compressor} = await import("compressorjs-next")

  return new Promise<File>(resolve => {
    new Compressor(file, {
      maxWidth: 2048,
      maxHeight: 2048,
      convertTypes: ["image/png"],
      ...options,
      success: result => {
        // Capacitor's fetch interceptor checks instanceof File, and canvas.toBlob returns a Blob.
        if (result instanceof File) {
          resolve(result)
        } else {
          resolve(new File([result], file.name || "upload", {type: result.type}))
        }
      },
      // Compressor fails on anything the browser can't decode, heic included.
      error: () => resolve(file),
    })
  })
}

// Webp/gif/svg either break the compressor or lose animation, pass them through untouched
export const compressFileForUpload = async (file: File, options: CompressFileOptions = {}) =>
  file.type.match("image/(webp|gif|svg)") ? file : compressFile(file, options)

export type UploadFileOptions = {
  url?: string
  encrypt?: boolean
}

export type UploadResult = {
  url: string
  sha256: string
  tags: string[][]
}

export type UploadFileResult = {
  error?: string
  result?: UploadResult
}

// Mirrors the imeta the editor builds for media nodes, plus the `name` a download is saved under.
export const makeImetaTag = (file: File, result: UploadResult) => {
  const meta: Record<string, string> = {
    url: result.url,
    x: result.sha256,
    ox: result.sha256,
    m: file.type,
    size: String(file.size),
  }

  if (file.name) {
    meta.name = file.name
  }

  for (const [k, v] of result.tags) {
    meta[k] = v
  }

  return [
    "imeta",
    ...Object.entries(meta)
      .map(entry => entry.join(" "))
      .sort(),
  ]
}

type ServerUpload = {
  status: number
  error?: string
  task?: {url: string; sha256: string}
}

const uploadToServer = async (
  server: string,
  file: File,
  hash: string,
  signal: AbortSignal,
): Promise<ServerUpload> => {
  const $signer = app.get().user?.signer || Nip01Signer.ephemeral()
  const authEvent = await $signer.sign(
    makeBlossomAuthEvent({action: "upload", server, hashes: [hash]}),
  )

  // A 404 or a 405 is a server that doesn't implement BUD-06 rather than one saying no.
  const check = await canUploadBlob(server, {
    authEvent,
    signal,
    headers: {
      "X-Content-Type": file.type,
      "X-Content-Length": String(file.size),
      "X-SHA-256": hash,
    },
  })

  if (![200, 404, 405].includes(check.status)) {
    return {
      status: check.status,
      error: check.headers.get("X-Reason") || `${file.name} was refused (HTTP ${check.status})`,
    }
  }

  const res = await uploadBlob(server, file, {authEvent, signal})
  const text = await res.text()
  const task = parseJson(text)

  if (task?.uploaded) {
    return {status: res.status, task}
  }

  return {status: res.status, error: text || `Failed to upload file (HTTP ${res.status})`}
}

const attemptUpload = async (
  file: File,
  options: UploadFileOptions,
  signal: AbortSignal,
): Promise<UploadFileResult> => {
  try {
    const {name, type} = file

    const tags: string[][] = []

    if (options.encrypt) {
      const originalHash = await sha256(await file.arrayBuffer())
      const {ciphertext, key, nonce, algorithm} = await encryptFile(file)

      // NIP-17 describes an encrypted file by its ciphertext, except ox, the hash before encryption.
      tags.push(
        ["decryption-key", key],
        ["decryption-nonce", nonce],
        ["encryption-algorithm", algorithm],
        ["ox", originalHash],
        ["size", String(ciphertext.byteLength)],
      )

      file = new File([new Uint8Array(ciphertext)], name, {
        type: "application/octet-stream",
      })
    }

    // A subtype worth putting on a url is a plain word.
    const [, subtype = ""] = type.split("/")
    const ext = /^[a-z0-9]+$/.test(subtype) ? "." + subtype : ""
    const hash = await sha256(await file.arrayBuffer())

    let upload: ServerUpload = {status: 0}

    for (const server of await getBlossomServers(options)) {
      upload = await uploadToServer(server, file, hash, signal)

      if (upload.status !== 401 && upload.status !== 403) {
        break
      }
    }

    const {task, error} = upload

    if (!task) {
      return {error}
    }

    // Always append correct file extension if we encrypted the file, or if it's missing
    let url = task.url
    if (options.encrypt) {
      url = url.replace(/\.\w+$/, "") + ext
    } else if (new URL(url).pathname.split(".").length === 1) {
      url += ext
    }

    const result = {...task, tags, url}

    return {result}
  } catch (e) {
    if (signal.aborted) {
      return {error: `${file.name} took too long to upload`}
    }

    console.error("Error caught when uploading file:", e)

    return {error: String(e)}
  }
}

export const uploadFile = (file: File, options: UploadFileOptions = {}) =>
  attemptUpload(file, options, AbortSignal.timeout(uploadDeadline(file)))

const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()

    reader.addEventListener("load", () => resolve(reader.result as string))
    reader.addEventListener("error", () => reject(reader.error))
    reader.readAsDataURL(file)
  })

export const uploadFileOrFallback = async (
  file: File,
  options: UploadFileOptions = {},
): Promise<{url: string; tags: string[][]}> => {
  const {result} = await uploadFile(file, options)

  if (result?.url) {
    return result
  }

  return {url: await readFileAsDataUrl(file), tags: []}
}

export type ResolveImageInputOptions = CompressFileOptions & Pick<UploadFileOptions, "url">

export const resolveImageInput = async (
  file: Maybe<File>,
  url: Maybe<string>,
  options: ResolveImageInputOptions = {},
) => {
  if (!file) {
    return url
  }

  const {maxWidth, maxHeight, quality, mimeType, ...uploadOptions} = options
  const compressedFile = await compressFileForUpload(file, {maxWidth, maxHeight, quality, mimeType})
  const result = await uploadFileOrFallback(compressedFile, uploadOptions)

  return result.url
}
