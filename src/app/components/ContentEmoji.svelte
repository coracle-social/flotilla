<script lang="ts">
  import type {ParsedEmojiValue} from "@welshman/content"
  import {sanitizeSrc} from "@welshman/content"

  export let value: ParsedEmojiValue

  const alt = `:${value.name}:`
  const src = value.url ? sanitizeSrc(value.url) : undefined
</script>

{#if src}
  <img {alt} {src} class="-mt-0.5 inline h-[1em] min-w-[1em] align-middle" />
{:else}
  {alt}
{/if}
