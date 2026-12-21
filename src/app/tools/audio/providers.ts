import {sttModel} from "@lib/stt/models"
import type {VoiceProviders} from "@lib/audio/voice"
import {makeApiProvider} from "@lib/audio/providers/api"
import {makeLocalProvider} from "@lib/audio/providers/local"
import {ENABLE_LOCAL_STT} from "@app/core/env"
import {getVoiceApi, userVoiceService} from "@app/tools/audio/service"

const local = makeLocalProvider({
  declinedMessage: `This device reads ${sttModel.languages}. Set up a speech service in Content Settings to transcribe anything else.`,
})

const api = makeApiProvider({getApi: () => getVoiceApi(userVoiceService.get())})

export const voiceProviders: VoiceProviders = ENABLE_LOCAL_STT
  ? {runOrder: [local, api], setupOrder: [local, api]}
  : {runOrder: [api], setupOrder: [api]}
