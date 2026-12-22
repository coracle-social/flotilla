import {int, MINUTE} from "@welshman/lib"
import {hasLocalStt, transcribeLocally} from "@lib/stt"
import {sttModel} from "@lib/stt/models"
import {decodeMono} from "@lib/audio/codec"
import {RecordingDeclined} from "@lib/speech/provider"
import type {SpeechProvider} from "@lib/speech/provider"

/**
 * The model answers a language it does not read as fluent nonsense in one it does, and the mean
 * word probability separates the two: measured over 78 clips of read and spontaneous speech,
 * in-language transcripts have a median of 0.91 and out-of-language ones 0.63. This cut keeps 34
 * of the 36 in-language transcripts and refuses 40 of the 42 out-of-language ones.
 */
const minimumConfidence = 0.76

// Generating speech on a phone is slower than playing it, so this provider only transcribes.
export const localProvider: SpeechProvider = {
  isRemote: false,
  ready: () => hasLocalStt(),
  transcribe: async (audio: File, signal?: AbortSignal) => {
    const samples = await decodeMono(audio, sttModel.sampleRate)

    if (samples.length > sttModel.sampleRate * int(5, MINUTE)) {
      throw new RecordingDeclined(
        "This device transcribes recordings up to five minutes long. A speech service can transcribe longer ones.",
      )
    }

    const {text, confidence} = await transcribeLocally(samples, signal)

    if (text && confidence < minimumConfidence) {
      throw new RecordingDeclined(
        `This device reads ${sttModel.languages}. A speech service can transcribe anything else.`,
      )
    }

    return text
  },
}
