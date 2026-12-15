<script lang="ts">
  import {uniq, without} from "@welshman/lib"
  import {getIdFilters, tagValues, topicTags} from "@welshman/util"
  import {Article} from "@welshman/domain"
  import {fromEvent, readMarkdown, toEvent} from "@lib/editor"
  import PageContent from "@lib/components/PageContent.svelte"
  import LoadingFallback from "@lib/components/LoadingFallback.svelte"
  import ArticleForm from "@app/components/ArticleForm.svelte"
  import {network} from "@app/core/plugins"
  import {reader} from "@app/core/domain"
  import {deriveEventFrom} from "@app/core/sources"

  type Props = {
    address: string
    relays: string[]
    url?: string
  }

  const {address, relays, url}: Props = $props()

  const event = deriveEventFrom(address, relays, url)

  const retry = () => void $network.load({filters: getIdFilters([address]), relays})
</script>

{#if $event}
  {@const article = reader(Article)($event)}
  {@const content = fromEvent($event)}
  {@const contentTopics = tagValues(topicTags("t"), toEvent(content, readMarkdown).tags)}
  <ArticleForm
    {url}
    h={article.room()}
    initialValues={{
      d: article.identifier() ?? "",
      title: article.title() ?? "",
      summary: article.summary() ?? "",
      image: article.image() ?? "",
      topics: without(contentTopics, uniq(article.topics())),
      content,
      publishedAt: article.publishedAt(),
    }}>
    {#snippet header()}
      <strong>Edit Article</strong>
    {/snippet}
  </ArticleForm>
{:else}
  <PageContent>
    <LoadingFallback
      class="grow"
      loadingMessage="Loading article..."
      failureMessage="Failed to load article."
      {retry} />
  </PageContent>
{/if}
