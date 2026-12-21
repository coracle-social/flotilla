<script lang="ts">
  import {onDestroy} from "svelte"
  import {preventDefault} from "@lib/html"
  import {hasVoiceModel} from "@lib/audio/providers/api"
  import type {VoiceTask} from "@lib/audio/voice"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import {errorMessage} from "@lib/util"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import VoiceServiceFields from "@app/components/VoiceServiceFields.svelte"
  import {PLATFORM_NAME} from "@app/core/env"
  import {popModal} from "@app/navigation/dialogs"
  import {updateSettings} from "@app/core/settings"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"
  import {
    CUSTOM_VOICE_SERVICE,
    NO_VOICE_SERVICE,
    canServeVoice,
    getVoiceApi,
    getVoiceServiceName,
    makeVoiceService,
    parseVoiceService,
    setVoiceService,
    userVoiceService,
  } from "@app/tools/audio/service"

  type Props = {
    task: VoiceTask
    feature: string
    subtitle: string
    onReady?: () => void
    onCancel?: () => void
  }

  const {task, feature, subtitle, onReady, onCancel}: Props = $props()

  const action = `Enable ${feature.toLowerCase()}`
  const current = userVoiceService.get()

  const {loading, submit: save} = trackSubmit(
    error => `Failed to save your speech service: ${errorMessage(error)}`,
    async () => {
      const publication = await updateSettings(setVoiceService(parseVoiceService(service)))
      const error = await publication?.getFatalError()

      if (error) {
        pushToast({theme: "error", message: `Your speech service wasn't saved: ${error}`})
      } else {
        pushToast({message: `${feature} is ready to use!`})

        pending = false
        popModal()
        onReady?.()
      }
    },
  )

  let pending = true
  let service = $state(
    current.preset === CUSTOM_VOICE_SERVICE || hasVoiceModel(current, task)
      ? {...current}
      : makeVoiceService(NO_VOICE_SERVICE),
  )

  // Leaving without a service hands the decision back to whoever asked for it.
  onDestroy(() => {
    if (pending) {
      onCancel?.()
    }
  })
</script>

<Modal tag="form" onsubmit={preventDefault(save)}>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>{action}?</ModalTitle>
      <ModalSubtitle>{subtitle}</ModalSubtitle>
    </ModalHeader>
    {#if task === "tts"}
      <p>{PLATFORM_NAME} sends the message's text to an online service, which you choose here.</p>
    {:else}
      <p>{PLATFORM_NAME} sends your recording to an online service, which you choose here.</p>
    {/if}
    <VoiceServiceFields bind:service {task} />
    {#if getVoiceApi(current) && service.preset !== current.preset}
      <p>This replaces {getVoiceServiceName(current)} for both read out loud and dictation.</p>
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
      disabled={!canServeVoice(service, task) || $loading}>
      <Spinner loading={$loading}>{action}</Spinner>
      <Icon icon={AltArrowRight} />
    </Button>
  </ModalFooter>
</Modal>
