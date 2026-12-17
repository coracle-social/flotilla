<script module lang="ts">
  import {writable} from "svelte/store"

  // Set while the browser holds back a call's audio until the user clicks, so the call screen offers to play it.
  export const isCallAudioBlocked = writable(false)

  const audioElements = new Set<HTMLAudioElement>()

  const play = (audio: HTMLAudioElement) =>
    audio.play().then(
      () => isCallAudioBlocked.set(false),
      error => {
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          isCallAudioBlocked.set(true)
        } else {
          console.warn("Failed to play a call's audio", error)
        }
      },
    )

  export const playCallAudio = () => audioElements.forEach(play)
</script>

<script lang="ts">
  import {RINGING, playTone} from "@lib/audio/tones"
  import {directCallRemoteStreams, directCallState} from "@app/tools/calls"

  const isRinging = $derived(
    $directCallState.status === "offering" || $directCallState.status === "incoming",
  )

  const playStream = (stream: MediaStream) => (audio: HTMLAudioElement) => {
    audio.srcObject = stream
    audioElements.add(audio)
    play(audio)

    return () => {
      audioElements.delete(audio)

      if (audioElements.size === 0) {
        isCallAudioBlocked.set(false)
      }
    }
  }

  $effect(() => {
    if (isRinging) {
      return playTone(RINGING)
    }
  })
</script>

{#each Array.from($directCallRemoteStreams) as [pubkey, stream] (pubkey)}
  <audio {@attach playStream(stream)} autoplay></audio>
{/each}
