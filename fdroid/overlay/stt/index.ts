import {readable} from "svelte/store"
import type {SttProgress, SttRequest, SttResult, SttTranscript} from "@lib/stt/types"

const unavailable = () => new Error("This build has no on-device speech model.")

export const localSttStatus = readable<SttProgress>({message: ""})

export const hasLocalStt = async () => false

export const runLocalStt = async (
  request: SttRequest,
  signal?: AbortSignal,
): Promise<SttResult> => {
  throw unavailable()
}

export const removeLocalStt = async () => {}

export const transcribeLocally = async (
  samples: Float32Array,
  signal?: AbortSignal,
): Promise<SttTranscript> => {
  throw unavailable()
}
