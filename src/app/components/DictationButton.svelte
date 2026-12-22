<script lang="ts">
  import type {MaybeAsync} from "@welshman/lib"
  import Microphone from "@assets/icons/microphone.svg?dataurl"
  import {localSttStatus} from "@lib/stt"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import DictationRecorder from "@app/components/DictationRecorder.svelte"
  import {pushModal} from "@app/navigation/dialogs"
  import {clearDictation, deriveDictation, startDictation} from "@app/tools/speech/dictation"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    key: string
    onTranscript: (transcript: string) => MaybeAsync<void>
    onVoiceNote: (audio: File) => MaybeAsync<void>
  }

  const {key, onTranscript, onVoiceNote}: Props = $props()

  const dictation = deriveDictation(key)

  const openRecorder = () => pushModal(DictationRecorder, {key, onVoiceNote})

  const {loading, submit: record} = trackSubmit(
    () => "Failed to access your microphone.",
    async () => {
      await startDictation(key)
      openRecorder()
    },
  )

  $effect(() => {
    if ($dictation?.status === "transcribed") {
      const {transcript} = $dictation

      clearDictation(key)
      onTranscript(transcript)
    }
  })
</script>

{#if $dictation?.status === "transcribing"}
  <Button
    class="button button-ghost button-circle tip tip-left"
    data-tip={$localSttStatus.message || "Transcribing…"}
    aria-label="Start dictation"
    disabled>
    <Spinner size="xs" />
  </Button>
{:else if $dictation?.status === "failed"}
  <Button
    class="button button-ghost button-circle tip tip-left"
    data-tip="Open recording"
    aria-label="Open recording"
    onclick={openRecorder}>
    <Icon icon={Microphone} class="text-warning" />
  </Button>
{:else}
  <Button
    class="button button-ghost button-circle tip tip-left"
    data-tip="Record a message"
    aria-label="Start dictation"
    disabled={$loading}
    onclick={record}>
    {#if $loading}
      <Spinner size="xs" />
    {:else}
      <Icon icon={Microphone} />
    {/if}
  </Button>
{/if}
