import {UserError} from "@lib/util"

export type SpeechTask = "transcribe" | "speak"

// A provider declares a method for each task it serves, and nothing else.
export type SpeechProvider = {
  isRemote: boolean
  ready: (task: SpeechTask) => Promise<boolean>
  transcribe?: (audio: File, signal?: AbortSignal) => Promise<string>
  speak?: (text: string, signal?: AbortSignal) => Promise<File>
}

export type SpeechProviderFor<T extends SpeechTask> = SpeechProvider &
  Required<Pick<SpeechProvider, T>>

// A provider that can't read one recording, which the next provider can still try.
export class RecordingDeclined extends UserError {}

export class KeyRejected extends UserError {}

export const serves =
  <T extends SpeechTask>(task: T) =>
  (provider: SpeechProvider): provider is SpeechProviderFor<T> =>
    Boolean(provider[task])

export const getReadyProviders = async <T extends SpeechTask>(
  task: T,
  providers: SpeechProvider[],
): Promise<SpeechProviderFor<T>[]> => {
  const candidates = providers.filter(serves(task))
  const ready = await Promise.all(candidates.map(provider => provider.ready(task)))

  return candidates.filter((_, i) => ready[i])
}
