import {append, spec, uniq} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {synced, withGetter} from "@welshman/store"
import {resolveVoiceProvider} from "@lib/audio/voice"
import type {VoiceProvider, VoiceTask} from "@lib/audio/voice"
import {kv} from "@app/core/storage"
import {voiceProviders} from "@app/tools/audio/providers"

const warnedVoiceTasks = withGetter(
  synced<VoiceTask[]>({
    key: "warnedVoiceTasks",
    defaultValue: [],
    storage: kv,
  }),
)

// The providers a request would reach, when the user hasn't been warned and any of them is remote.
export const getVoiceWarning = async (task: VoiceTask): Promise<Maybe<VoiceProvider[]>> => {
  await warnedVoiceTasks.ready

  if (!warnedVoiceTasks.get().includes(task)) {
    const {providers, setup} = await resolveVoiceProvider(task, voiceProviders)
    const reached = providers.length > 0 ? providers : [setup]

    if (reached.some(spec({isRemote: true}))) {
      return reached
    }
  }
}

export const setVoiceWarned = (task: VoiceTask) =>
  warnedVoiceTasks.update($tasks => uniq(append(task, $tasks)))
