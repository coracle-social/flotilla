import {derived, get, writable} from "svelte/store"
import type {Readable} from "svelte/store"
import {omit} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {record} from "@lib/audio/recorder"
import type {Recorder} from "@lib/audio/recorder"
import {RecordingDeclined} from "@lib/speech/provider"
import type {SpeechProvider, SpeechProviderFor} from "@lib/speech/provider"
import {UserError} from "@lib/util"

export type Dictation = {declinedBy: SpeechProvider[]} & (
  | {status: "recording"; recorder: Recorder}
  | {status: "recorded" | "transcribing"; audio: File}
  | {status: "transcribed"; audio: File; transcript: string}
  | {status: "failed"; audio: File; error: unknown}
)

// Held here rather than by the composer, so a transcription outlives the composer that started it.
const dictations = writable<Record<string, Dictation>>({})

const controllers = new Map<string, AbortController>()

const getDictation = (key: string): Maybe<Dictation> => get(dictations)[key]

const setDictation = (key: string, dictation: Dictation) =>
  dictations.update($dictations => ({...$dictations, [key]: dictation}))

export const deriveDictation = (key: string): Readable<Maybe<Dictation>> =>
  derived(dictations, $dictations => $dictations[key])

export const startDictation = async (key: string) => {
  const recorder = await record("dictation")

  setDictation(key, {status: "recording", recorder, declinedBy: []})
}

export const stopDictation = async (key: string): Promise<File> => {
  const dictation = getDictation(key)

  if (dictation?.status === "recording") {
    dictation.recorder.stop()

    const audio = await dictation.recorder.audio

    if (getDictation(key) === dictation) {
      setDictation(key, {status: "recorded", audio, declinedBy: dictation.declinedBy})
    }

    return audio
  }

  if (dictation) {
    return dictation.audio
  }

  throw new Error("The recording was discarded.")
}

// Each provider that declines or fails hands the recording to the next, and the last one's error stands.
const transcribe = async (
  audio: File,
  declinedBy: SpeechProvider[],
  providers: SpeechProviderFor<"transcribe">[],
  signal: AbortSignal,
): Promise<Dictation> => {
  let lastError: unknown

  for (const provider of providers) {
    try {
      const transcript = await provider.transcribe(audio, signal)

      if (transcript) {
        return {status: "transcribed", audio, transcript, declinedBy}
      }

      return {status: "failed", audio, error: new UserError("No speech was detected."), declinedBy}
    } catch (error) {
      lastError = error

      if (error instanceof RecordingDeclined) {
        declinedBy = [...declinedBy, provider]
      } else if (!(error instanceof UserError)) {
        console.error(error)
      }
    }
  }

  return {status: "failed", audio, error: lastError, declinedBy}
}

export const transcribeDictation = (key: string, providers: SpeechProviderFor<"transcribe">[]) => {
  const dictation = getDictation(key)

  if (dictation?.status === "recorded" || dictation?.status === "failed") {
    const {audio, declinedBy} = dictation
    const controller = new AbortController()

    controllers.set(key, controller)
    setDictation(key, {status: "transcribing", audio, declinedBy})

    transcribe(audio, declinedBy, providers, controller.signal).then(outcome => {
      if (controllers.get(key) === controller) {
        controllers.delete(key)
        setDictation(key, outcome)
      }
    })
  }
}

export const clearDictation = (key: string) => {
  const dictation = getDictation(key)

  controllers.get(key)?.abort()
  controllers.delete(key)
  dictations.update($dictations => omit([key], $dictations))

  if (dictation?.status === "recording") {
    dictation.recorder.stop()
  }
}
