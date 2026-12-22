import {derived} from "svelte/store"
import {equals, spec, tryCatch} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {withGetter} from "@welshman/store"
import type {SpeechTask} from "@lib/speech/provider"
import {hasModel} from "@lib/speech/server"
import type {SpeechServer} from "@lib/speech/server"
import {UserError} from "@lib/util"
import {userSettingsValues} from "@app/core/settings"
import type {SettingsChange, SettingsValues, SpeechService} from "@app/core/settings"

// A hosted service the user can pick by name, which needs a key.
export type SpeechPreset = {
  id: string
  name: string
  keyUrl: string
  server: Omit<SpeechServer, "key">
}

export const NO_SPEECH_SERVICE = "none"

export const CUSTOM_SPEECH_SERVICE = "custom"

export const speechPresets: SpeechPreset[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    keyUrl: "https://openrouter.ai/settings/keys",
    server: {
      url: "https://openrouter.ai/api/v1",
      transcriptionModel: "openai/whisper-large-v3-turbo",
      speechModel: "hexgrad/kokoro-82m",
      speechVoice: "am_michael",
    },
  },
  {
    id: "ppq",
    name: "PPQ",
    keyUrl: "https://ppq.ai/api-keys",
    server: {
      url: "https://api.ppq.ai/v1",
      transcriptionModel: "nova-3",
      speechModel: "tinfoil-voxtral-tts",
      speechVoice: "neutral_male",
    },
  },
  {
    id: "together",
    name: "Together AI",
    keyUrl: "https://api.together.ai/settings/projects/~current/api-keys",
    server: {
      url: "https://api.together.ai/v1",
      transcriptionModel: "openai/whisper-large-v3",
      speechModel: "hexgrad/Kokoro-82M",
      speechVoice: "am_michael",
    },
  },
  {
    id: "venice",
    name: "Venice",
    keyUrl: "https://venice.ai/settings/api",
    server: {
      url: "https://api.venice.ai/api/v1",
      transcriptionModel: "openai/whisper-large-v3",
      speechModel: "tts-kokoro",
      speechVoice: "am_michael",
    },
  },
]

export const getSpeechPreset = (id: string) => speechPresets.find(spec({id}))

// Copies the preset's values, so a later change to its defaults doesn't change where a user's words go.
export const makeSpeechService = (preset: string): SpeechService => ({
  preset,
  key: "",
  url: "",
  transcriptionModel: "",
  speechModel: "",
  speechVoice: "",
  ...getSpeechPreset(preset)?.server,
})

// Until the settings event has `voice_service`, it comes from the OpenRouter key saved before it.
export const readSpeechService = ({
  voice_service,
  openrouter_key,
}: Pick<SettingsValues, "voice_service" | "openrouter_key">): SpeechService => {
  if (voice_service) {
    return voice_service
  }

  if (openrouter_key) {
    return {...makeSpeechService("openrouter"), key: openrouter_key}
  }

  return makeSpeechService(NO_SPEECH_SERVICE)
}

export const userSpeechService = withGetter(derived(userSettingsValues, readSpeechService))

// Older app versions send `openrouter_key` to OpenRouter, so it never holds another service's key.
export const setSpeechService =
  (service: SpeechService): SettingsChange =>
  values => {
    if (equals(service, readSpeechService(values))) {
      return {}
    }

    return {
      voice_service: service,
      openrouter_key: service.preset === "openrouter" ? service.key : "",
    }
  }

// The server to send requests to. Only a custom server can do without a key.
export const getSpeechServer = (service: SpeechService): Maybe<SpeechServer> => {
  if (service.url && (service.key || service.preset === CUSTOM_SPEECH_SERVICE)) {
    return service
  }
}

export const isServiceReady = (service: SpeechService, task: SpeechTask) =>
  Boolean(getSpeechServer(service)) && hasModel(service, task)

export const getSpeechServiceName = ({preset, url}: SpeechService) =>
  getSpeechPreset(preset)?.name ?? new URL(url).host

const cleanUrl = (value: string) => {
  const url = tryCatch(() => new URL(value))

  if (!url || !["http:", "https:"].includes(url.protocol)) {
    throw new UserError("Enter the server's full URL, starting with https or http.")
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new UserError("Enter the server URL without a login, a query or a fragment.")
  }

  return (url.origin + url.pathname).replace(/\/+$/, "")
}

// The service a form's values describe, or a UserError saying what to fix.
export const parseSpeechService = (values: SpeechService): SpeechService => {
  const service: SpeechService = {
    preset: values.preset,
    key: values.key.trim(),
    url: values.url.trim(),
    transcriptionModel: values.transcriptionModel.trim(),
    speechModel: values.speechModel.trim(),
    speechVoice: values.speechVoice.trim(),
  }

  if (service.preset === CUSTOM_SPEECH_SERVICE) {
    service.url = cleanUrl(service.url)

    if (!service.transcriptionModel && !service.speechModel) {
      throw new UserError("Enter a transcription model, a speech model, or both.")
    }
  }

  const preset = getSpeechPreset(service.preset)

  if (preset && !service.key) {
    throw new UserError(`Enter your ${preset.name} API key, or choose None.`)
  }

  return service
}
