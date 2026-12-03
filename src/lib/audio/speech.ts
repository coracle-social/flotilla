import {equals, noop} from "@welshman/lib"
import {rootMeanSquare} from "@lib/audio/devices"

export type SpeechDetectorOptions = {
  onChange: (keys: string[]) => void
  // The level, from 0 to 1, above which a track counts as speech.
  threshold?: number
  // How long a track keeps counting as speech once it goes quiet, in milliseconds, so the pauses between words don't flicker.
  hold?: number
}

type WatchedTrack = {
  source: MediaStreamAudioSourceNode
  analyser: AnalyserNode
  samples: Uint8Array<ArrayBuffer>
  loudAt: number
}

// Tells which of several audio tracks carry speech from their levels, measured on one AudioContext between them.
export const makeSpeechDetector = ({
  onChange,
  threshold = 0.02,
  hold = 300,
}: SpeechDetectorOptions) => {
  const tracks = new Map<string, WatchedTrack>()
  let context: AudioContext | undefined
  let interval: ReturnType<typeof setInterval> | undefined
  let speaking: string[] = []

  const measure = () => {
    const now = Date.now()

    for (const track of tracks.values()) {
      track.analyser.getByteTimeDomainData(track.samples)

      if (rootMeanSquare(track.samples) > threshold) {
        track.loudAt = now
      }
    }

    const next = Array.from(tracks.keys()).filter(key => now - tracks.get(key)!.loudAt < hold)

    if (!equals(next, speaking)) {
      speaking = next
      onChange(next)
    }
  }

  const unwatch = (key: string) => {
    tracks.get(key)?.source.disconnect()
    tracks.delete(key)
    measure()

    if (tracks.size === 0) {
      clearInterval(interval)
      interval = undefined
    }
  }

  const watch = (key: string, track: MediaStreamTrack) => {
    tracks.get(key)?.source.disconnect()

    context ??= new AudioContext()
    context.resume().catch(noop)

    const source = context.createMediaStreamSource(new MediaStream([track]))
    const analyser = context.createAnalyser()

    analyser.fftSize = 512
    source.connect(analyser)
    tracks.set(key, {source, analyser, samples: new Uint8Array(analyser.fftSize), loudAt: 0})
    interval ??= setInterval(measure, 50)
  }

  const clear = () => Array.from(tracks.keys()).forEach(unwatch)

  // A context the browser hasn't let start measures only silence.
  const isRunning = () => context?.state === "running"

  return {watch, unwatch, clear, isRunning}
}
