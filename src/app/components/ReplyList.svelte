<script lang="ts">
  import type {Snippet} from "svelte"
  import {sortBy, take} from "@welshman/lib"
  import type {TrustedEvent} from "@welshman/util"
  import Button from "@lib/components/Button.svelte"
  import NoteItem from "@app/components/NoteItem.svelte"
  import type {Sourced} from "@app/core/sources"
  import {openEventNote} from "@app/navigation/overlays"

  type Props = {
    replies: Sourced[]
    quoteNote: Snippet<[TrustedEvent]>
  }

  const {replies, quoteNote}: Props = $props()

  let showEvery = $state(false)

  const sorted = $derived(sortBy(reply => -reply.event.created_at, replies))

  const shown = $derived(showEvery ? sorted : take(3, sorted))

  const openReply = (reply: Sourced) => () => openEventNote(reply)

  const showAll = () => {
    showEvery = true
  }
</script>

{#if shown.length > 0}
  <div class="ml-4 flex flex-col gap-3 border-l border-line-less pt-3 pl-4">
    {#each shown as reply (reply.event.id)}
      <NoteItem
        event={reply.event}
        url={reply.url}
        customActions={quoteNote}
        card={false}
        interactive
        showReply
        onOpen={openReply(reply)} />
    {/each}
    {#if shown.length < sorted.length}
      <Button class="link self-start text-sm" onclick={showAll}>
        Show {sorted.length - shown.length} more
      </Button>
    {/if}
  </div>
{/if}
