import {without} from "@welshman/lib"
import {getReadyProviders, serves} from "@lib/speech/provider"
import type {SpeechProvider, SpeechTask} from "@lib/speech/provider"
import {makeServerProvider} from "@lib/speech/server"
import {localProvider} from "@lib/speech/local"
import {ENABLE_LOCAL_STT} from "@app/core/env"
import {getSpeechServer, userSpeechService} from "@app/tools/speech/service"

const server = makeServerProvider(() => getSpeechServer(userSpeechService.get()))

// The order the app tries them in, and sets them up in.
export const speechProviders: SpeechProvider[] = ENABLE_LOCAL_STT
  ? [localProvider, server]
  : [server]

export const isSpeechReady = async (task: SpeechTask, exclude: SpeechProvider[] = []) => {
  const providers = await getReadyProviders(
    task,
    without(exclude, speechProviders).filter(serves(task)),
  )

  return providers.length > 0
}
