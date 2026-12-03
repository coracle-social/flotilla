<script lang="ts">
  import Link from "@app/components/Link.svelte"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import RelayName from "@app/components/RelayName.svelte"
  import RoomImage from "@app/components/RoomImage.svelte"
  import RoomName from "@app/components/RoomName.svelte"
  import {CallState, deriveCallParticipants, deriveRoomCallState} from "@app/areas/spaces/calls"
  import * as pages from "@app/navigation/pages"

  type Props = {
    url: string
    h: string
  }

  const {url, h}: Props = $props()

  const participants = deriveCallParticipants(url, h)
  const participantPubkeys = $derived($participants.flatMap(p => (p.pubkey ? [p.pubkey] : [])))
  const roomCallState = deriveRoomCallState(url, h)
</script>

<Link
  href={pages.room.path({url, h})}
  class="card card-sm card-flat card-interactive flex w-60 shrink-0 snap-start flex-col gap-3">
  <div class="flex min-w-0 items-center gap-2">
    <RoomImage {url} {h} size={4} />
    <RoomName {url} {h} class="font-bold" />
    <span class="text-content-muted">/</span>
    <RelayName {url} class="min-w-0 truncate text-sm text-content-muted" />
  </div>
  <div class="flex items-center justify-between gap-2">
    <span class="flex shrink-0 items-center gap-1.5 text-xs text-content-muted">
      <span class="h-2 w-2 rounded-full bg-success" aria-hidden="true"></span>
      {#if $roomCallState === CallState.Connected}
        You're in this call
      {:else}
        {$participants.length} in call
      {/if}
    </span>
    <ProfileCircles pubkeys={participantPubkeys} size={6} limit={4} />
  </div>
</Link>
