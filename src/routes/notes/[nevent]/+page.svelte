<script lang="ts">
  import {onMount} from "svelte"
  import {page} from "$app/state"
  import Spinner from "@lib/components/Spinner.svelte"
  import {goToHome} from "@app/navigation/navigate"
  import {goToNote} from "@app/navigation/overlays"
  import * as pages from "@app/navigation/pages"
  import type {PageProps} from "./$types"

  const {params}: PageProps = $props()

  const {ref, url} = pages.note.decode(params, page.url.searchParams)

  onMount(() => {
    if (ref) {
      goToNote(ref, url)
    } else {
      goToHome()
    }
  })
</script>

<Spinner />
