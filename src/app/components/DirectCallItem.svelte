<script lang="ts">
  import {formatTimestampAsTime} from "@welshman/lib"
  import CallCancelRounded from "@assets/icons/call-cancel-rounded.svg?dataurl"
  import IncomingCallRounded from "@assets/icons/incoming-call-rounded.svg?dataurl"
  import OutgoingCallRounded from "@assets/icons/outgoing-call-rounded.svg?dataurl"
  import {ucFirst} from "@lib/util"
  import Icon from "@lib/components/Icon.svelte"
  import {isLiveCall} from "@lib/calls"
  import type {CallHistoryEntry} from "@lib/calls"
  import {user} from "@app/core/user"
  import {directCallState} from "@app/tools/calls"

  type Props = {
    entry: CallHistoryEntry
  }

  const {entry}: Props = $props()

  const isOutgoing = $derived(entry.caller === $user.pubkey)
  // Until the call ends its outcome is still open, so a ringing call doesn't read as missed.
  const isOngoing = $derived(isLiveCall($directCallState) && $directCallState.id === entry.id)

  const describeDuration = (seconds: number) => {
    const minutes = Math.round(seconds / 60)

    if (seconds < 60) {
      return `${seconds} sec`
    } else if (minutes < 60) {
      return `${minutes} min`
    } else {
      return `${Math.floor(minutes / 60)} hr ${minutes % 60} min`
    }
  }
</script>

<div class="flex justify-center px-2">
  <div
    class="flex items-center gap-3 rounded-2xl border border-line bg-surface-more px-4 py-1.5 text-sm">
    {#if !isOngoing && ["missed", "declined", "failed"].includes(entry.outcome)}
      <Icon icon={CallCancelRounded} size={4} class="text-error" />
    {:else if isOutgoing}
      <Icon icon={OutgoingCallRounded} size={4} />
    {:else}
      <Icon icon={IncomingCallRounded} size={4} />
    {/if}
    <div class="flex flex-col">
      <span class="font-semibold">
        {#if isOngoing && $directCallState.status === "incoming"}
          Incoming {entry.type} call
        {:else if isOngoing}
          {ucFirst(entry.type)} call in progress
        {:else if entry.outcome === "missed"}
          Missed {entry.type} call
        {:else if entry.outcome === "declined" && isOutgoing}
          {ucFirst(entry.type)} call declined
        {:else if entry.outcome === "declined"}
          Declined {entry.type} call
        {:else if entry.outcome === "unanswered"}
          {ucFirst(entry.type)} call, no answer
        {:else if entry.outcome === "busy"}
          {ucFirst(entry.type)} call, busy
        {:else if entry.outcome === "failed"}
          {ucFirst(entry.type)} call failed to connect
        {:else if entry.duration}
          {ucFirst(entry.type)} call, {describeDuration(entry.duration)}
        {:else}
          {ucFirst(entry.type)} call
        {/if}
      </span>
      <span class="text-xs text-content-muted">{formatTimestampAsTime(entry.startedAt)}</span>
    </div>
  </div>
</div>
