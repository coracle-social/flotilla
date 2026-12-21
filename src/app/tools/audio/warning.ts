import {spec} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {synced, withGetter} from "@welshman/store"
import {resolveVoiceProvider} from "@lib/audio/voice"
import type {VoiceProvider, VoiceTask} from "@lib/audio/voice"
import {kv} from "@app/core/storage"
import {voiceProviders} from "@app/tools/audio/providers"
import {userVoiceService} from "@app/tools/audio/service"

// The url of the service the user was last warned about for each task.
const warnedVoiceUrls = withGetter(
  synced<Partial<Record<VoiceTask, string>>>({
    key: "warnedVoiceUrls",
    defaultValue: {},
    storage: kv,
  }),
)

// The providers a request would reach, when any is remote and the user hasn't been warned about its service.
export const getVoiceWarning = async (task: VoiceTask): Promise<Maybe<VoiceProvider[]>> => {
  await warnedVoiceUrls.ready

  const {providers} = await resolveVoiceProvider(task, voiceProviders)

  if (
    providers.some(spec({isRemote: true})) &&
    warnedVoiceUrls.get()[task] !== userVoiceService.get().url
  ) {
    return providers
  }
}

export const setVoiceWarned = (task: VoiceTask, url: string) =>
  warnedVoiceUrls.update($urls => ({...$urls, [task]: url}))
