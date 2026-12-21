import type {Maybe} from "@welshman/lib"
import {toWav} from "@lib/audio/codec"
import type {VoiceProvider, VoiceTask} from "@lib/audio/voice"

// A server with OpenAI's audio endpoints. A blank model is a task it doesn't serve.
export type VoiceApi = {
  url: string
  key: string
  transcriptionModel: string
  speechModel: string
  speechVoice: string
}

export type VoiceModels = Pick<VoiceApi, "transcriptionModel" | "speechModel">

export const hasVoiceModel = ({transcriptionModel, speechModel}: VoiceModels, task: VoiceTask) =>
  Boolean(task === "stt" ? transcriptionModel : speechModel)

// A successful response can be audio rather than json, so only a failure is read as json.
const post = async (
  {url, key}: VoiceApi,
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

    throw new Error(
      payload?.error?.message || `${new URL(url).host} returned a ${response.status}.`,
    )
  }

  return response
}

export const makeApiProvider = ({getApi}: {getApi: () => Maybe<VoiceApi>}): VoiceProvider => {
  const requireApi = () => {
    const api = getApi()

    if (api) {
      return api
    }

    throw new Error("No speech service is set up.")
  }

  return {
    name: "api",
    isRemote: true,
    ready: async (task: VoiceTask) => {
      const api = getApi()

      return Boolean(api && hasVoiceModel(api, task))
    },
    tts: async (text: string, signal?: AbortSignal) => {
      const api = requireApi()
      const response = await post(
        api,
        "audio/speech",
        JSON.stringify({
          model: api.speechModel,
          voice: api.speechVoice || undefined,
          input: text,
          // Raw pcm carries no header, so decoding the mp3 is what reads its rate and format.
          response_format: "mp3",
        }),
        {"Content-Type": "application/json"},
        signal,
      )
      // An offline context never reaches for the speakers, and resamples to the rate given here.
      const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(
        await response.arrayBuffer(),
      )

      return new File([toWav(audio)], "speech.wav", {type: "audio/wav"})
    },
    stt: async (audio: File, signal?: AbortSignal) => {
      const api = requireApi()
      const body = new FormData()

      body.append("model", api.transcriptionModel)
      body.append("file", audio, audio.name)

      const response = await post(api, "audio/transcriptions", body, {}, signal)
      const {text}: {text?: string} = await response.json()

      return text?.trim() ?? ""
    },
  }
}
