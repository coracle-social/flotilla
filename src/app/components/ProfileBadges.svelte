<script lang="ts">
  import {onMount} from "svelte"
  import {derived} from "svelte/store"
  import {first, formatTimestampRelative} from "@welshman/lib"
  import {NOTE, COMMENT, MESSAGE} from "@welshman/util"
  import Button from "@lib/components/Button.svelte"
  import ProfileSpaces from "@app/components/ProfileSpaces.svelte"
  import {events, network, roomLists} from "@app/core/plugins"
  import {sourceEvent} from "@app/core/sources"
  import {goToEvent} from "@app/navigation/locations"
  import {pushModal} from "@app/navigation/dialogs"

  type Props = {
    pubkey: string
    url?: string
  }

  const {pubkey, url}: Props = $props()

  const latest = derived($events.desc([{authors: [pubkey]}]).$, first)

  const spaceUrls = $roomLists.urls(pubkey).$

  const viewEvent = () => goToEvent(sourceEvent($latest!))

  const openSpaces = () => pushModal(ProfileSpaces, {pubkey, url}, {label: "Profile spaces"})

  onMount(() => {
    $network.loadUsingOutbox(pubkey, {limit: 1, kinds: [NOTE, COMMENT, MESSAGE]})
  })
</script>

<div class="flex flex-wrap gap-2">
  {#if $latest}
    <Button onclick={viewEvent} class="badge badge-neutral">
      Last active {formatTimestampRelative($latest.created_at)}
    </Button>
  {/if}
  {#if $spaceUrls.length > 0}
    <Button onclick={openSpaces} class="badge badge-neutral">
      {$spaceUrls.length}
      {$spaceUrls.length === 1 ? "space" : "spaces"}
    </Button>
  {/if}
</div>
