<script lang="ts">
  import {onDestroy, onMount} from "svelte"
  import {get} from "svelte/store"
  import type {MaybeAsync} from "@welshman/lib"
  import TrashBin from "@assets/icons/trash-bin-minimalistic.svg?dataurl"
  import {KeyRejected, RecordingDeclined} from "@lib/speech/provider"
  import {UserError, errorMessage, formatDuration} from "@lib/util"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import MicLevelMeter from "@app/components/MicLevelMeter.svelte"
  import {popModal} from "@app/navigation/dialogs"
  import {
    clearDictation,
    deriveDictation,
    stopDictation,
    transcribeDictation,
  } from "@app/tools/speech/dictation"
  import {isSpeechReady} from "@app/tools/speech/providers"
  import {getSpeechServiceName, userSpeechService} from "@app/tools/speech/service"
  import {trackSubmit} from "@app/components/flows/submit"
  import {prepareSpeech} from "@app/components/flows/speech"

  type Props = {
    key: string
    onVoiceNote: (audio: File) => MaybeAsync<void>
  }

  const {key, onVoiceNote}: Props = $props()

  const dictation = deriveDictation(key)
  const initial = get(dictation)
  // Kept once recording stops, so the recorder stays as it was while it closes.
  const track = initial?.status === "recording" ? initial.recorder.track : undefined

  const error = $derived($dictation?.status === "failed" ? $dictation.error : undefined)
  const audio = $derived($dictation?.status === "failed" ? $dictation.audio : undefined)
  const source = $derived(audio ? URL.createObjectURL(audio) : undefined)
  const isTranscribing = $derived($dictation?.status === "transcribing")

  const {loading: preparing, submit: transcribe} = trackSubmit(
    reason => `Failed to transcribe: ${errorMessage(reason)}`,
    async () => {
      const notice =
        error instanceof KeyRejected
          ? `${getSpeechServiceName($userSpeechService)} turned down your key: ${error.message}`
          : undefined

      const exclude = $dictation?.declinedBy
      const recorder = $dictation?.status === "recording" ? $dictation.recorder : undefined
      const isReady = await isSpeechReady("transcribe", exclude)

      // Setting up takes long enough that the user comes back to finish the recording, not to a transcript of it.
      recorder?.pause()

      const providers = await prepareSpeech({task: "transcribe", exclude, notice, nested: true})

      if (providers && (isReady || !recorder)) {
        await stopDictation(key)
        transcribeDictation(key, providers)
      } else {
        recorder?.resume()
      }
    },
  )

  const {loading: sending, submit: send} = trackSubmit(
    reason => `Failed to attach the recording: ${errorMessage(reason)}`,
    async () => {
      const voiceNote = await stopDictation(key)

      clearDictation(key)
      await onVoiceNote(voiceNote)
    },
  )

  const discard = () => clearDictation(key)

  const busy = $derived(isTranscribing || $preparing || $sending)

  let elapsed = $state(0)

  $effect(() => {
    if (!$dictation) {
      popModal()
    }
  })

  $effect(() => {
    const url = source

    return () => {
      if (url) {
        URL.revokeObjectURL(url)
      }
    }
  })

  onMount(() => {
    const timer = setInterval(() => {
      if ($dictation?.status === "recording" && !$preparing) {
        elapsed += 0.25
      }
    }, 250)

    return () => clearInterval(timer)
  })

  // A transcription that's out keeps going once the recorder is dismissed, and the composer's button shows it.
  onDestroy(() => {
    const status = get(dictation)?.status

    if (status !== "transcribing" && status !== "transcribed") {
      clearDictation(key)
    }
  })
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Record a message</ModalTitle>
    </ModalHeader>
    {#if source}
      <audio controls src={source} preload="metadata" class="w-full"></audio>
    {:else}
      <div class="py-2">
        <MicLevelMeter {track} hint={formatDuration(elapsed)} />
      </div>
    {/if}
    {#if error instanceof KeyRejected}
      <p class="text-error">
        {getSpeechServiceName($userSpeechService)} turned down your key: {error.message}
      </p>
    {:else if error instanceof UserError}
      <p>{error.message}</p>
    {:else if error}
      <p class="text-error">Failed to transcribe: {errorMessage(error)}</p>
    {/if}
  </ModalBody>
  <ModalFooter>
    <Button
      class="button button-link button-circle tip tip-right h-10 w-10 min-w-10"
      data-tip="Discard"
      aria-label="Discard"
      disabled={busy}
      onclick={discard}>
      <Icon icon={TrashBin} />
    </Button>
    <div class="flex gap-2">
      <Button class="button button-neutral" disabled={busy} onclick={transcribe}>
        <Spinner loading={isTranscribing || $preparing}>
          {#if error instanceof RecordingDeclined}
            Use a speech service
          {:else if error instanceof KeyRejected}
            Update key
          {:else if $dictation?.status === "failed"}
            Try again
          {:else}
            Transcribe
          {/if}
        </Spinner>
      </Button>
      <Button class="button button-primary" disabled={busy} onclick={send}>
        <Spinner loading={$sending}>Send voice note</Spinner>
      </Button>
    </div>
  </ModalFooter>
</Modal>
