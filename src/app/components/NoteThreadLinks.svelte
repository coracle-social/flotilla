<script lang="ts">
  import {EventRef} from "@welshman/util"
  import type {TrustedEvent} from "@welshman/util"
  import AltArrowUp from "@assets/icons/alt-arrow-up.svg?dataurl"
  import NotesMinimalistic from "@assets/icons/notes-minimalistic.svg?dataurl"
  import Button from "@lib/components/Button.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import NoteDetail from "@app/components/NoteDetail.svelte"
  import {app} from "@app/core/app"
  import {getThreadRefs} from "@app/tools/targets"
  import {pushModal} from "@app/navigation/dialogs"
  import {openNote} from "@app/navigation/overlays"

  type Props = {
    event: TrustedEvent
    url?: string
  }

  const {event, url}: Props = $props()

  const refs = $derived(getThreadRefs(event))

  const parent = $derived(refs.parent ?? refs.root)

  const hasThread = $derived(refs.root?.getAddressOrId() !== parent?.getAddressOrId())

  // A thread in a space stays in it, and elsewhere the relays the note was seen on stand in as hints.
  const relays = url ? [url] : Array.from($app.repository.tracker.getRelays(event.id))

  const open = (target: EventRef) => () => {
    openNote(EventRef.merge(target, {relays}), {url})
  }

  const openThread = () => {
    pushModal(
      NoteDetail,
      {ref: EventRef.fromEvent(event, relays), url, thread: true},
      {size: "large"},
    )
  }
</script>

{#if parent}
  <div class="flex flex-wrap items-center gap-3 text-sm">
    <Button class="link flex items-center gap-1" onclick={open(parent)}>
      <Icon icon={AltArrowUp} size={4} />
      View parent
    </Button>
    {#if hasThread}
      <Button class="link flex items-center gap-1" onclick={openThread}>
        <Icon icon={NotesMinimalistic} size={4} />
        View thread
      </Button>
    {/if}
  </div>
{/if}
