<script lang="ts">
  import {spec} from "@welshman/lib"
  import {showStream} from "@lib/html"
  import ProfileCircle from "@app/components/ProfileCircle.svelte"
  import ProfileName from "@app/components/ProfileName.svelte"
  import {directCallRemoteStreams, directCallState} from "@app/tools/calls"

  type Props = {
    pubkey: string
  }

  const {pubkey}: Props = $props()

  const peer = $derived(
    $directCallState.status === "idle" ? undefined : $directCallState.peers.find(spec({pubkey})),
  )
  const stream = $derived($directCallRemoteStreams.get(pubkey))
</script>

<div
  class="relative isolate flex min-h-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-surface-more">
  {#if stream && peer?.hasVideo}
    <!-- Muted, since the call screen plays the audio on elements that stay mounted when this one doesn't. -->
    <video
      {@attach showStream(stream)}
      autoplay
      muted
      playsinline
      class="absolute inset-0 h-full w-full object-cover"></video>
  {:else}
    <ProfileCircle {pubkey} size={16} />
  {/if}
  <span
    class="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded bg-surface/80 px-1.5 py-0.5 text-xs">
    <ProfileName {pubkey} />
    {#if !peer?.isJoined}
      · Ringing…
    {:else if peer.connectionState === "disconnected"}
      · Reconnecting…
    {:else if peer.connectionState !== "connected"}
      · Connecting…
    {/if}
  </span>
</div>
