<script lang="ts">
  import cx from "classnames"
  import {pluck} from "@welshman/lib"
  import MaximizeSquare from "@assets/icons/maximize-square-minimalistic.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Banner from "@app/components/Banner.svelte"
  import ConversationTitle from "@app/components/ConversationTitle.svelte"
  import DirectCallStatus from "@app/components/DirectCallStatus.svelte"
  import {directCallState} from "@app/tools/calls"

  type Props = {
    onOpen: () => void
  }

  const {onOpen}: Props = $props()

  const call = $derived($directCallState.status !== "idle" ? $directCallState : undefined)
  const pubkeys = $derived(call ? pluck("pubkey", call.peers) : [])
</script>

{#if call}
  <Banner>
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <span
        class={cx("h-2 w-2 shrink-0 rounded-full", {
          "animate-pulse bg-warning": call.status !== "connected" && call.status !== "ended",
          "bg-success": call.status === "connected",
          "bg-content-muted": call.status === "ended",
        })}
        aria-hidden="true"></span>
      <span class="min-w-0 truncate text-sm">
        <span class="font-semibold">
          <ConversationTitle {pubkeys} />
        </span>
        <span class="text-content-muted">
          · <DirectCallStatus {call} />
        </span>
      </span>
    </div>
    {#if call.status !== "ended"}
      <Button
        aria-label="Open the call"
        class="button button-ghost button-circle button-sm shrink-0"
        onclick={onOpen}>
        <Icon icon={MaximizeSquare} size={4} />
      </Button>
    {/if}
  </Banner>
{/if}
