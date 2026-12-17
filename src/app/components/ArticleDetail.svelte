<script lang="ts">
  import cx from "classnames"
  import {derived} from "svelte/store"
  import {formatTimestamp} from "@welshman/lib"
  import {Article} from "@welshman/domain"
  import {getIdFilters} from "@welshman/util"
  import ArrowLeft from "@assets/icons/arrow-left.svg?dataurl"
  import Pen2 from "@assets/icons/pen-2.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import PageContent from "@lib/components/PageContent.svelte"
  import LoadingFallback from "@lib/components/LoadingFallback.svelte"
  import MenuButton from "@lib/components/MenuButton.svelte"
  import ContentMarkdown from "@app/components/ContentMarkdown.svelte"
  import Profile from "@app/components/Profile.svelte"
  import ArticleActionBar from "@app/components/ArticleActionBar.svelte"
  import ArticleAuthorSidebar from "@app/components/ArticleAuthorSidebar.svelte"
  import EventComments from "@app/components/EventComments.svelte"
  import EventMenu from "@app/components/EventMenu.svelte"
  import ReadingProgress from "@app/components/ReadingProgress.svelte"
  import Link from "@app/components/Link.svelte"
  import {network} from "@app/core/plugins"
  import {reader} from "@app/core/domain"
  import {deriveEventFrom} from "@app/core/sources"
  import {user} from "@app/core/user"
  import {displayReadingTime} from "@app/areas/spaces/articles"
  import * as pages from "@app/navigation/pages"

  type Props = {
    address: string
    relays: string[]
    url?: string
  }

  const {address, relays, url}: Props = $props()

  const event = deriveEventFrom(address, relays, url)
  const article = derived(event, $event => ($event ? reader(Article)($event) : undefined))
  const editPath = $derived(
    url ? pages.articleEdit.path({url, address}) : pages.networkArticleEdit.path({address, relays}),
  )

  const back = () => history.back()

  let contentElement = $state<Element>()
</script>

{#snippet editAction()}
  {#if $event?.pubkey === $user.pubkey}
    <li>
      <Link href={editPath}>
        <Icon size={4} icon={Pen2} />
        Edit Article
      </Link>
    </li>
  {/if}
{/snippet}

<ReadingProgress element={contentElement} />

<PageContent noPad bind:element={contentElement} class="@container bg-surface flex flex-col !gap-0">
  <Button onclick={back} aria-label="Go back" class="self-start px-3 pt-3 md:hidden">
    <Icon icon={ArrowLeft} size={7} />
  </Button>
  {#if $event && $article}
    <!-- PageContent is the scroll container and has a definite height, so a flex row placed
         directly in it would size its columns to one viewport. This wrapper is sized by its
         content instead, which lets the column/sidebar divider run the whole way down. -->
    <div class="flex min-h-full shrink-0 flex-col @2xl:flex-row">
      <div class={cx("flex min-w-0 grow flex-col border-line", url && "@2xl:border-r")}>
        <article class="flex flex-col">
          <div class="flex flex-col px-5 sm:px-8">
            <header class="mx-auto flex w-full max-w-[68ch] flex-col gap-4 pt-4 md:pt-12">
              <div class="flex items-start justify-between gap-4">
                <h1 class="text-3xl leading-[1.15] font-bold text-balance sm:text-5xl">
                  {$article.title() || "Untitled"}
                </h1>
                <MenuButton
                  component={EventMenu}
                  componentProps={{url, noun: "Article", event: $event, customActions: editAction}}
                  aria-label="Article options" />
              </div>
              {#if $article.summary()}
                <p class="text-content-muted text-lg leading-snug text-pretty sm:text-xl">
                  {$article.summary()}
                </p>
              {/if}
              <div class="flex items-center justify-between gap-4 pt-2">
                <Profile pubkey={$event.pubkey} {url} />
                <div class="text-content-subtle flex flex-col items-end text-right text-sm">
                  <span>{displayReadingTime($event.content)} to read</span>
                  <span>{formatTimestamp($article.publishedAt())}</span>
                </div>
              </div>
            </header>
            {#if $article.image()}
              <img
                src={$article.image()}
                alt=""
                class="mx-auto mt-8 max-h-[24rem] w-full max-w-[76ch] rounded-2xl object-cover" />
            {/if}
            <div class="mx-auto flex w-full max-w-[68ch] flex-col gap-6 py-8">
              <ContentMarkdown
                event={$event}
                {url}
                class="content-markdown--article {$article.summary()
                  ? ''
                  : 'content-markdown--lead'}" />
            </div>
          </div>
        </article>
        <div class="px-5 pb-8 sm:px-8">
          <div class="mx-auto flex w-full max-w-[68ch]">
            <ArticleActionBar event={$event} {url} />
          </div>
        </div>
        <div class="border-t border-line">
          <EventComments event={$event} {url} {relays} columnClass="mx-auto max-w-[68ch]" />
        </div>
      </div>
      {#if url}
        <ArticleAuthorSidebar {url} event={$event} />
      {/if}
    </div>
  {:else}
    <LoadingFallback
      class="grow"
      loadingMessage="Loading article..."
      failureMessage="Failed to load article."
      retry={() => void $network.load({filters: getIdFilters([address]), relays})} />
  {/if}
</PageContent>
