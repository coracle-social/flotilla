<script lang="ts">
  import {ms, now} from "@welshman/lib"
  import type {Call} from "@lib/calls"
  import {formatDuration} from "@lib/util"

  type Props = {
    call: Call
  }

  const {call}: Props = $props()

  let currentTime = $state(now())

  const isConnected = $derived(call.status === "connected")
  const elapsed = $derived(call.startedAt ? currentTime - call.startedAt : 0)

  const tick = () => {
    currentTime = now()
  }

  $effect(() => {
    if (isConnected) {
      tick()

      const timer = setInterval(tick, ms(1))

      return () => clearInterval(timer)
    }
  })
</script>

{#if call.status === "incoming"}
  Incoming {call.type} call
{:else if call.status === "offering"}
  Ringing…
{:else if call.status === "connecting"}
  Connecting…
{:else if call.status === "connected"}
  {formatDuration(elapsed)}
{:else if call.reason === "hangup" || call.reason === "peer-hangup"}
  Call ended
{:else if call.reason === "rejected" || call.reason === "peer-rejected"}
  Call declined
{:else if call.reason === "busy"}
  They're on another call
{:else if call.reason === "timeout"}
  No answer
{:else if call.reason === "answered-elsewhere"}
  Answered on another device
{:else}
  The call couldn't connect
{/if}
