<script lang="ts">
  import {onMount} from "svelte"
  import {hasLocalStt, removeLocalStt} from "@lib/stt"
  import {errorMessage} from "@lib/util"
  import Field from "@lib/components/Field.svelte"
  import Button from "@lib/components/Button.svelte"
  import LocalSttEnable from "@app/components/LocalSttEnable.svelte"
  import {pushModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  const refresh = async () => {
    try {
      ready = await hasLocalStt()
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Speech model storage is unavailable on this device."})
    }
  }
  const download = () => pushModal(LocalSttEnable, {onReady: refresh})
  const {loading, submit: remove} = trackSubmit(
    error => `Failed to remove the model: ${errorMessage(error)}`,
    async () => {
      await removeLocalStt()
      ready = false
    },
  )

  let ready = $state(false)
  onMount(refresh)
</script>

<Field>
  {#snippet label()}
    <p>Dictation</p>
  {/snippet}
  {#snippet input()}
    <div class="flex">
      {#if ready}
        <Button class="button button-neutral" onclick={remove} disabled={$loading}>
          Remove model
        </Button>
      {:else}
        <Button class="button button-primary" onclick={download} disabled={$loading}>
          Download model
        </Button>
      {/if}
    </div>
  {/snippet}
  {#snippet info()}
    <p>
      {#if ready}
        Recordings the model is confident in are transcribed on this device. Any it isn't confident
        in go to OpenRouter when a key is saved.
      {:else}
        Download a model to transcribe recordings on this device. Any it isn't confident in go to
        OpenRouter when a key is saved.
      {/if}
    </p>
  {/snippet}
</Field>
