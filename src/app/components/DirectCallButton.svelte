<script lang="ts">
  import PhoneCallingRounded from "@assets/icons/phone-calling-rounded.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import {trackSubmit} from "@app/components/flows/submit"
  import {startDirectCall} from "@app/tools/calls"

  type Props = {
    pubkeys: string[]
    disabled?: boolean
    class?: string
  }

  const {pubkeys, disabled = false, class: className}: Props = $props()

  const {loading, submit: start} = trackSubmit(
    () => "Failed to start the call.",
    () => startDirectCall(pubkeys, "voice"),
  )
</script>

<Button aria-label="Start a call" class={className} disabled={disabled || $loading} onclick={start}>
  {#if $loading}
    <Spinner size="xs" />
  {:else}
    <Icon icon={PhoneCallingRounded} size={4.5} />
  {/if}
</Button>
