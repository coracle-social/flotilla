<script lang="ts">
  import {onDestroy} from "svelte"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import type {SpeechTask} from "@lib/speech/provider"
  import {preventDefault} from "@lib/html"
  import {errorMessage} from "@lib/util"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import SpeechServiceFields from "@app/components/SpeechServiceFields.svelte"
  import {PLATFORM_NAME} from "@app/core/env"
  import {updateSettings} from "@app/core/settings"
  import {popModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"
  import {grantConsent} from "@app/tools/speech/consent"
  import {
    getSpeechPreset,
    getSpeechServer,
    getSpeechServiceName,
    isServiceReady,
    parseSpeechService,
    setSpeechService,
    userSpeechService,
  } from "@app/tools/speech/service"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    task: SpeechTask
    notice?: string
    onReady: () => void
    onCancel: () => void
  }

  const {task, notice, onReady, onCancel}: Props = $props()

  const current = userSpeechService.get()

  const {loading, submit: save} = trackSubmit(
    error => `Failed to save your speech service: ${errorMessage(error)}`,
    async () => {
      const saved = parseSpeechService(service)
      const publication = await updateSettings(setSpeechService(saved))
      const error = await publication?.getFatalError()

      if (error) {
        pushToast({theme: "error", message: `Your speech service wasn't saved: ${error}`})
      } else {
        grantConsent(task, saved.url)
        pending = false
        popModal()
        onReady()
      }
    },
  )

  let pending = true
  let service = $state({...current})

  const serviceName = $derived(getSpeechPreset(service.preset)?.name ?? "the service you choose")

  onDestroy(() => {
    if (pending) {
      onCancel()
    }
  })
</script>

<Modal tag="form" onsubmit={preventDefault(save)}>
  <ModalBody>
    <ModalHeader>
      {#if task === "speak"}
        <ModalTitle>Enable read out loud?</ModalTitle>
        <ModalSubtitle>Have a message read to you instead of reading it yourself.</ModalSubtitle>
      {:else}
        <ModalTitle>Enable dictation?</ModalTitle>
        <ModalSubtitle>Say what you want to write and have it typed for you.</ModalSubtitle>
      {/if}
    </ModalHeader>
    {#if notice}
      <p class="text-error">{notice}</p>
    {/if}
    {#if task === "speak"}
      <p>
        {PLATFORM_NAME} sends the text of each message you have read out loud to {serviceName},
        including the names of anyone it mentions and the sites it links to.
      </p>
      <p>In a direct message, that's text only you and the people in it could read.</p>
    {:else}
      <p>{PLATFORM_NAME} sends each recording you transcribe to {serviceName}.</p>
      <p>
        In a direct message, that means what you say leaves your device before the message is
        encrypted. Sending a recording as a voice note doesn't transcribe it.
      </p>
    {/if}
    <SpeechServiceFields bind:service {task} />
    {#if getSpeechServer(current) && service.preset !== current.preset}
      <p>This replaces {getSpeechServiceName(current)} for both Read Out Loud and dictation.</p>
    {/if}
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={popModal}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button
      type="submit"
      class="button button-primary"
      disabled={!isServiceReady(service, task) || $loading}>
      <Spinner loading={$loading}>
        {#if task === "speak"}
          Enable read out loud
        {:else}
          Enable dictation
        {/if}
      </Spinner>
      <Icon icon={AltArrowRight} />
    </Button>
  </ModalFooter>
</Modal>
