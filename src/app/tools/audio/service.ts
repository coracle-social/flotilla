import {derived} from "svelte/store"
import {equals, spec, tryCatch} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {withGetter} from "@welshman/store"
import {hasVoiceModel} from "@lib/audio/providers/api"
import type {VoiceApi} from "@lib/audio/providers/api"
import type {VoiceTask} from "@lib/audio/voice"
import {UserError} from "@lib/util"
import {userSettingsValues} from "@app/core/settings"
import type {SettingsChange, SettingsValues, VoiceService} from "@app/core/settings"

// A hosted service the user can pick by name, which needs a key.
export type VoicePreset = {
  id: string
  name: string
  keyUrl: string
  api: Omit<VoiceApi, "key">
}

export const NO_VOICE_SERVICE = "none"

export const CUSTOM_VOICE_SERVICE = "custom"

export const voicePresets: VoicePreset[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    keyUrl: "https://openrouter.ai/settings/keys",
    api: {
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
    api: {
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
    api: {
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
    api: {
      url: "https://api.venice.ai/api/v1",
      transcriptionModel: "openai/whisper-large-v3",
      speechModel: "tts-kokoro",
      speechVoice: "am_michael",
    },
  },
]

export const getVoicePreset = (id: string) => voicePresets.find(spec({id}))

// Copies the preset's values, so a later change to its defaults doesn't change where a user's words go.
export const makeVoiceService = (preset: string): VoiceService => ({
  preset,
  key: "",
  url: "",
  transcriptionModel: "",
  speechModel: "",
  speechVoice: "",
  ...getVoicePreset(preset)?.api,
})

// Until the settings event has `voice_service`, it comes from the OpenRouter key saved before it.
export const readVoiceService = ({
  voice_service,
  openrouter_key,
}: Pick<SettingsValues, "voice_service" | "openrouter_key">): VoiceService => {
  if (voice_service) {
    return voice_service
  }

  if (openrouter_key) {
    return {...makeVoiceService("openrouter"), key: openrouter_key}
  }

  return makeVoiceService(NO_VOICE_SERVICE)
}

export const userVoiceService = withGetter(derived(userSettingsValues, readVoiceService))

// Older app versions send `openrouter_key` to OpenRouter, so it never holds another service's key.
export const setVoiceService =
  (service: VoiceService): SettingsChange =>
  values => {
    if (equals(service, readVoiceService(values))) {
      return {}
    }

    return {
      voice_service: service,
      openrouter_key: service.preset === "openrouter" ? service.key : "",
    }
  }

// The api to send requests to. Only a custom server can do without a key.
export const getVoiceApi = (service: VoiceService): Maybe<VoiceApi> => {
  if (service.url && (service.key || service.preset === CUSTOM_VOICE_SERVICE)) {
    return service
  }
}

export const canServeVoice = (service: VoiceService, task: VoiceTask) =>
  Boolean(getVoiceApi(service)) && hasVoiceModel(service, task)

export const getVoiceServiceName = ({preset, url}: VoiceService) =>
  getVoicePreset(preset)?.name ?? new URL(url).host

const cleanUrl = (value: string) => {
  const url = tryCatch(() => new URL(value))

  if (!url || !["http:", "https:"].includes(url.protocol)) {
    throw new UserError("Enter a server URL that starts with https:// or http://.")
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new UserError("Enter the server URL without a login, a query or a fragment.")
  }

  return (url.origin + url.pathname).replace(/\/+$/, "")
}

// The service a form's values describe, or a UserError saying what to fix.
export const parseVoiceService = (values: VoiceService): VoiceService => {
  const service: VoiceService = {
    preset: values.preset,
    key: values.key.trim(),
    url: values.url.trim(),
    transcriptionModel: values.transcriptionModel.trim(),
    speechModel: values.speechModel.trim(),
    speechVoice: values.speechVoice.trim(),
  }

  if (service.preset === CUSTOM_VOICE_SERVICE) {
    service.url = cleanUrl(service.url)

    if (!service.transcriptionModel && !service.speechModel) {
      throw new UserError("Enter a transcription model, a speech model, or both.")
    }
  }

  return service
}
