<script lang="ts">
  import {onDestroy} from "svelte"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import type {SpeechProvider, SpeechTask} from "@lib/speech/provider"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import {ENABLE_LOCAL_STT, PLATFORM_NAME} from "@app/core/env"
  import {popModal} from "@app/navigation/dialogs"
  import {grantConsent} from "@app/tools/speech/consent"
  import {getSpeechServiceName, userSpeechService} from "@app/tools/speech/service"

  type Props = {
    task: SpeechTask
    providers: SpeechProvider[]
    onContinue: () => void
    onCancel: () => void
  }

  const {task, providers, onContinue, onCancel}: Props = $props()

  const service = userSpeechService.get()
  const serviceName = getSpeechServiceName(service)

  const proceed = () => {
    grantConsent(task, service.url)
    pending = false
    popModal()
    onContinue()
  }

  let pending = true

  onDestroy(() => {
    if (pending) {
      onCancel()
    }
  })
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>
        {#if task === "speak"}
          Send messages to {serviceName}?
        {:else}
          Send recordings to {serviceName}?
        {/if}
      </ModalTitle>
    </ModalHeader>
    {#if task === "speak"}
      <p>
        {PLATFORM_NAME} can't make speech on this device, so Read Out Loud sends the message's text to
        {serviceName} to be read out loud, including the names of anyone it mentions and the sites it
        links to. This is the same on the web and in every app.
      </p>
      <p>In a direct message, that's text only you and the people in it could read.</p>
    {:else}
      {#if providers[0].isRemote}
        <p>Transcribing sends your recording to {serviceName} to be turned into text.</p>
        {#if ENABLE_LOCAL_STT}
          <p>
            To keep recordings on this device, download the dictation model in Content Settings.
            Recordings it can read then stay here, and any it can't still go to {serviceName} while it's
            set up.
          </p>
        {:else}
          <p>
            This version of {PLATFORM_NAME} has no dictation model of its own, so every recording you
            transcribe goes to {serviceName}.
          </p>
        {/if}
      {:else}
        <p>
          The dictation model on this device transcribes your recording first. A recording it can't
          read, such as one in another language, one over five minutes long or one it fails on, goes
          to
          {serviceName} instead, because you set it up as your speech service.
        </p>
      {/if}
      <p>
        In a direct message, that means what you say leaves your device before the message is
        encrypted. Sending a recording as a voice note doesn't transcribe it.
      </p>
    {/if}
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={popModal}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button class="button button-primary" onclick={proceed}>
      Continue
      <Icon icon={AltArrowRight} />
    </Button>
  </ModalFooter>
</Modal>
