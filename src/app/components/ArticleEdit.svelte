<script lang="ts">
  import {uniq} from "@welshman/lib"
  import {getIdFilters} from "@welshman/util"
  import {Article} from "@welshman/domain"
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
  <ArticleForm
    {url}
    h={article.room()}
    initialValues={{
      d: article.identifier() ?? "",
      title: article.title() ?? "",
      summary: article.summary() ?? "",
      image: article.image() ?? "",
      topics: uniq(article.topics()),
      content: article.content(),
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
