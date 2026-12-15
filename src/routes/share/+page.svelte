<script lang="ts">
  import {onMount} from "svelte"
  import {page} from "$app/stores"
  import {goToHome} from "@app/navigation/navigate"
  import {shareFromNative} from "@app/components/flows/share"

  const params = Object.fromEntries($page.url.searchParams)

  onMount(async () => {
    await goToHome()

    shareFromNative(params)
  })
</script>
