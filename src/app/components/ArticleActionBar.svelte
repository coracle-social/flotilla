<script lang="ts">
  import {uniq} from "@welshman/lib"
  import type {TrustedEvent} from "@welshman/util"
  import {Article} from "@welshman/domain"
  import ShareCircle from "@assets/icons/share-circle.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import EventReactions from "@app/components/EventReactions.svelte"
  import PublicationStatusOrDeleted from "@app/components/PublicationStatusOrDeleted.svelte"
  import {events} from "@app/core/plugins"
  import {reader} from "@app/core/domain"
  import {shareEvent} from "@app/components/flows/share"

  type Props = {
    event: TrustedEvent
    url?: string
  }

  const {event, url}: Props = $props()

  const deleted = $derived($events.isDeleted(event).$)
  const topics = $derived(uniq(reader(Article)(event).topics()))

  const share = () => shareEvent(url, "Article", event)
</script>

<div
  data-component="ArticleActionBar"
  class="flex w-full min-w-0 items-center justify-between gap-4">
  <div class="flex min-w-0 flex-wrap items-center gap-2">
    <PublicationStatusOrDeleted {event}>
      <EventReactions {url} {event} placement="top" emojiMenu />
    </PublicationStatusOrDeleted>
    {#each topics as topic (topic)}
      <span class="button button-neutral button-xs rounded-full font-normal">#{topic}</span>
    {/each}
  </div>
  {#if !$deleted}
    <Button
      aria-label="Share to Chat"
      class="button button-neutral button-sm shrink-0 rounded-full"
      onclick={share}>
      <Icon icon={ShareCircle} size={4} />
      Share
    </Button>
  {/if}
</div>
