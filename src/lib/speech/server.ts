import {chunk} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {UserError} from "@lib/util"
import {toWav} from "@lib/audio/codec"
import {KeyRejected} from "@lib/speech/provider"
import type {SpeechProvider, SpeechTask} from "@lib/speech/provider"

// A server with OpenAI's audio endpoints. A blank model is a task it doesn't serve.
export type SpeechServer = {
  url: string
  key: string
  transcriptionModel: string
  speechModel: string
  speechVoice: string
}

export const hasModel = (
  {transcriptionModel, speechModel}: Pick<SpeechServer, "transcriptionModel" | "speechModel">,
  task: SpeechTask,
) => Boolean(task === "transcribe" ? transcriptionModel : speechModel)

// A successful response can be audio rather than json, so only a failure is read as json.
const post = async (
  {url, key}: SpeechServer,
  path: string,
  body: BodyInit,
  headers: Record<string, string>,
  signal?: AbortSignal,
) => {
  // Capacitor's fetch carries a POST's response over from native code as text, which corrupts the audio.
  const webFetch = window.CapacitorWebFetch ?? fetch
  const response = await webFetch(`${url}/${path}`, {
    method: "POST",
    headers: key ? {Authorization: `Bearer ${key}`, ...headers} : headers,
    body,
    signal,
  })

  if (!response.ok) {
    const payload: Maybe<{error?: {message?: string}}> = await response
      .json()
      .catch(() => undefined)

    const message = payload?.error?.message || `${new URL(url).host} returned a ${response.status}.`

    if (response.status === 401) {
      throw new KeyRejected(message)
    }

    throw new Error(message)
  }

  return response
}

// Sentences packed into as few pieces of at most `size` characters as fit, with longer sentences cut.
const splitText = (text: string, size: number) => {
  const segmenter = new Intl.Segmenter(undefined, {granularity: "sentence"})
  const parts = Array.from(segmenter.segment(text), ({segment}) => segment).flatMap(sentence =>
    chunk(size, sentence).map(characters => characters.join("")),
  )
  const pieces: string[] = []

  let current = ""

  for (const part of parts) {
    if (current.length + part.length > size) {
      pieces.push(current)
      current = ""
    }

    current += part
  }

  return [...pieces, current].map(piece => piece.trim()).filter(Boolean)
}

export const makeServerProvider = (getServer: () => Maybe<SpeechServer>): SpeechProvider => {
  const requireServer = () => {
    const server = getServer()

    if (server) {
      return server
    }

    throw new Error("No speech service is set up.")
  }

  return {
    isRemote: true,
    ready: async (task: SpeechTask) => {
      const server = getServer()

      return Boolean(server && hasModel(server, task))
    },
    speak: async (text: string, signal?: AbortSignal) => {
      const server = requireServer()
      const pieces = splitText(text, 1000)

      if (pieces.length === 0) {
        throw new UserError("There's no text to read.")
      }

      // An offline context never reaches for the speakers, and resamples to the rate given here.
      const context = new OfflineAudioContext(1, 1, 48000)
      const speak = async (input: string) => {
        const response = await post(
          server,
          "audio/speech",
          JSON.stringify({
            model: server.speechModel,
            voice: server.speechVoice || undefined,
            input,
            // Raw pcm carries no header, so decoding the mp3 is what reads its rate and format.
            response_format: "mp3",
          }),
          {"Content-Type": "application/json"},
          signal,
        )

        return context.decodeAudioData(await response.arrayBuffer())
      }
      const audio: AudioBuffer[] = []

      // Tinfoil's Voxtral takes 2,000 characters, the fewest of the presets' models, and a few pieces go at once.
      for (const batch of chunk(3, pieces)) {
        audio.push(...(await Promise.all(batch.map(speak))))
      }

      return new File([toWav(audio)], "speech.wav", {type: "audio/wav"})
    },
    transcribe: async (audio: File, signal?: AbortSignal) => {
      const server = requireServer()
      const body = new FormData()

      body.append("model", server.transcriptionModel)
      body.append("file", audio, audio.name)

      const response = await post(server, "audio/transcriptions", body, {}, signal)
      const {text}: {text?: string} = await response.json()

      return text?.trim() ?? ""
    },
  }
}
