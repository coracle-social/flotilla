<script lang="ts">
  import {onDestroy} from "svelte"
  import {localSttStatus, runLocalStt} from "@lib/stt"
  import {sttModel, sttModelBytes} from "@lib/stt/models"
  import {errorMessage} from "@lib/util"
  import Button from "@lib/components/Button.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import {popModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"
  import {getSpeechServiceName, isServiceReady, userSpeechService} from "@app/tools/speech/service"

  type Props = {onReady?: () => void; onCancel?: () => void; onUseService?: () => void}
  const {onReady, onCancel, onUseService}: Props = $props()
  const controller = new AbortController()

  const megabytes = Math.round(sttModelBytes / 1024 / 1024)

  const download = async () => {
    loading = true
    try {
      await runLocalStt({}, controller.signal)
      if (!controller.signal.aborted) {
        pending = false
        popModal()
        onReady?.()
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error(error)
        pushToast({theme: "error", message: `Failed to load the model: ${errorMessage(error)}`})
      }
    } finally {
      loading = false
    }
  }

  const useService = () => {
    pending = false
    popModal()
    onUseService?.()
  }

  let pending = true
  let loading = $state(false)
  const status = $derived($localSttStatus)

  // Leaving without the model hands the decision back to whoever asked for it.
  onDestroy(() => {
    controller.abort()

    if (pending) {
      onCancel?.()
    }
  })
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Download the dictation model?</ModalTitle>
    </ModalHeader>
    <p>
      Dictation can run on this device using Whistle (about {megabytes} MB), which reads {sttModel.languages}.
      Recordings it can read are transcribed without leaving this device. Any it can't read, such as
      one in another language or over five minutes long,
      {#if isServiceReady($userSpeechService, "transcribe")}
        go to {getSpeechServiceName($userSpeechService)}.
      {:else}
        only go anywhere if you set up a speech service.
      {/if}
    </p>
    <p>
      The model downloads once and is cached on this device. Downloads can be large; use Wi-Fi if
      needed.
    </p>
    <p>You can remove it again in Content Settings.</p>
    {#if onUseService && !loading}
      <p>
        Rather not download it? <Button class="link" onclick={useService}
          >Use an online service instead</Button
        >.
      </p>
    {/if}
    {#if loading}
      <div class="flex flex-col gap-2">
        <progress class="progress" value={status.percent ?? 0} max="100"></progress>
        <p role="status" class="text-center text-sm text-content-muted">
          {status.message || "Waiting for another recording…"}
        </p>
      </div>
    {/if}
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={popModal}>Cancel</Button>
    {#if !loading}
      <Button class="button button-primary" onclick={download}>Download model</Button>
    {/if}
  </ModalFooter>
</Modal>
