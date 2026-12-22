import {writable} from "svelte/store"
import type {Maybe} from "@welshman/lib"
import type {SpeechProviderFor} from "@lib/speech/provider"

// A message being read out loud, which has no audio until the provider has spoken it.
export type Reading = {
  id: string
  title: string
  audio?: File
}

export const reading = writable<Maybe<Reading>>(undefined)

let controller: Maybe<AbortController>

export const stopReading = () => {
  controller?.abort()
  controller = undefined
  reading.set(undefined)
}

export const startReading = async (
  {id, title}: Pick<Reading, "id" | "title">,
  text: string,
  provider: SpeechProviderFor<"speak">,
) => {
  stopReading()

  const pending = new AbortController()

  controller = pending
  reading.set({id, title})

  try {
    const audio = await provider.speak(text, pending.signal)

    if (controller === pending) {
      reading.set({id, title, audio})
    }
  } catch (error) {
    // A reading that was stopped or replaced meanwhile has nothing left to report.
    if (controller === pending) {
      stopReading()
      throw error
    }
  }
}
