<script lang="ts">
  import ArticleEdit from "@app/components/ArticleEdit.svelte"
  import * as pages from "@app/navigation/pages"
  import type {PageProps} from "./$types"

  const {params}: PageProps = $props()

  const {url, address} = pages.articleEdit.decode(params)
</script>

<ArticleEdit {url} {address} relays={[url]} />
