<script lang="ts">
  import cx from "classnames"
  import {onMount} from "svelte"
  import type {Snippet} from "svelte"
  import type {TrustedEvent} from "@welshman/util"
  import ReplyButton from "@lib/components/ReplyButton.svelte"
  import NoteContent from "@app/components/NoteContent.svelte"
  import EventMenuButton from "@app/components/EventMenuButton.svelte"
  import NoteCard from "@app/components/NoteCard.svelte"
  import NoteThreadLinks from "@app/components/NoteThreadLinks.svelte"
  import EventReactions from "@app/components/EventReactions.svelte"
  import Cv from "@lib/components/Cv.svelte"
  import {deriveEventsFrom} from "@app/core/sources"
  import type {Sourced} from "@app/core/sources"
  import {getRepliesFilters, loadReplies} from "@app/tools/interactions/interactions"
  import {isReplyTo} from "@app/tools/targets"
  import {openEventNote} from "@app/navigation/overlays"
  import {goToEvent} from "@app/navigation/locations"

  type Props = {
    event: TrustedEvent
    children?: Snippet
    url?: string
    customActions?: Snippet<[Sourced]>
    card?: boolean
    interactive?: boolean
    onOpen?: () => void
    showEntire?: boolean
    showReply?: boolean
    showThreadLinks?: boolean
  }

  const {
    url,
    event,
    children,
    customActions,
    card = true,
    interactive = card,
    onOpen,
    showEntire = false,
    showReply = false,
    showThreadLinks = false,
  }: Props = $props()

  const related = deriveEventsFrom(getRepliesFilters([event]), url)

  // A kind 1 reply e-tags every note above it, so only the ones answering this note count.
  const replyCount = $derived($related.filter(e => isReplyTo(e, event)).length)

  const openReplies = () => openEventNote({event, url}, {reply: true})

  // An event read from a space opens there, on its own page or over the page in its space.
  const open = $derived(url ? () => goToEvent({event, url}) : onOpen)

  onMount(() => loadReplies({event, url}))
</script>

{#snippet actions()}
  {@render customActions?.({event, url})}
{/snippet}

{#snippet body()}
  {#if showThreadLinks}
    <NoteThreadLinks {event} {url} />
  {/if}
  <NoteContent {event} {showEntire} expandMode="inline" />
  <div class="flex w-full justify-between gap-2">
    <EventReactions {event} {url} placement="right" />
    <div class="flex shrink-0 items-center gap-2">
      {#if showReply}
        <ReplyButton count={replyCount} onclick={openReplies} />
      {/if}
      {@render children?.()}
      <EventMenuButton {url} {event} noun="Note" customActions={actions} class="rounded-full" />
    </div>
  </div>
{/snippet}

{#if card}
  <Cv tag={NoteCard} {event} {url} {interactive} onOpen={open} class="card card-interactive">
    {@render body()}
  </Cv>
{:else}
  <NoteCard {event} {url} {interactive} onOpen={open} class={cx({"cursor-pointer": interactive})}>
    {@render body()}
  </NoteCard>
{/if}
