import {omit, spec} from "@welshman/lib"
import {synced, withGetter} from "@welshman/store"
import type {SpeechProvider, SpeechTask} from "@lib/speech/provider"
import {kv} from "@app/core/storage"
import {userSpeechService} from "@app/tools/speech/service"

// The service url this device's user agreed each task's words may go to.
const consent = withGetter(
  synced<Partial<Record<SpeechTask, string>>>({
    key: "speechConsent",
    defaultValue: {},
    storage: kv,
  }),
)

export const needsConsent = async (task: SpeechTask, providers: SpeechProvider[]) => {
  await consent.ready

  return (
    providers.some(spec({isRemote: true})) && consent.get()[task] !== userSpeechService.get().url
  )
}

export const grantConsent = (task: SpeechTask, url: string) =>
  consent.update($consent => ({...$consent, [task]: url}))

export const revokeConsent = (task: SpeechTask) =>
  consent.update($consent => omit([task], $consent))
