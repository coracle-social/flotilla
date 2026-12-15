<script lang="ts">
  import theme from "tailwindcss/defaultTheme"
  import SecondaryNav from "@lib/components/SecondaryNav.svelte"
  import * as pages from "@app/navigation/pages"
  import {goToSpace} from "@app/navigation/navigate"
  import SpaceMenu from "@app/components/SpaceMenu.svelte"
  import SpaceNotify from "@app/components/SpaceNotify.svelte"
  import type {PageProps} from "./$types"

  const {params}: PageProps = $props()

  const {url} = pages.space.decode(params)
  const md = parseFloat(theme.screens.md) * 16

  let width = $state(window.innerWidth)

  // The load sends a wide screen on before this renders, so this covers a window widened on the menu.
  $effect(() => {
    if (width > md) {
      goToSpace(url, {replaceState: true})
    }
  })
</script>

<svelte:window bind:innerWidth={width} />

{#if width <= md}
  <SpaceNotify {url} />
  <SecondaryNav visible class="secondary-nav--mobile-space w-auto grow">
    <SpaceMenu {url} mobile />
  </SecondaryNav>
{/if}
