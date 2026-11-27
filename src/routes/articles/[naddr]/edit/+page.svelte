<script lang="ts">
  import Page from "@lib/components/Page.svelte"
  import ArticleEdit from "@app/components/ArticleEdit.svelte"
  import * as pages from "@app/navigation/pages"
  import type {PageProps} from "./$types"

  const {params}: PageProps = $props()

  const {address, relays} = pages.networkArticleEdit.decode(params)
</script>

<Page>
  <ArticleEdit {address} {relays} />
</Page>
