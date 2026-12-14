<script lang="ts">
  import {onDestroy, onMount} from "svelte"
  import type {Snippet} from "svelte"
  import type {TrustedEvent} from "@welshman/util"
  import {decryptUrl} from "@lib/media"
  import ContentLinkFile from "@app/components/ContentLinkFile.svelte"

  type Props = {
    url: string
    event: TrustedEvent
    controls?: boolean
    autoplay?: boolean
    poster?: string
    class?: string
    children?: Snippet
  }

  const {
    url,
    event,
    controls = false,
    autoplay = false,
    poster,
    class: className = "",
    children,
  }: Props = $props()

  const controller = new AbortController()

  const onError = () => {
    hasError = true
  }

  let hasError = $state(false)
  let src = $state("")

  onMount(async () => {
    try {
      src = await decryptUrl(url, event, controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error(error)
        hasError = true
      }
    }
  })

  onDestroy(() => {
    controller.abort()

    if (src.startsWith("blob:")) {
      URL.revokeObjectURL(src)
    }
  })
</script>

{#if hasError}
  <ContentLinkFile {url} {event} />
{:else if src}
  <video
    {src}
    {controls}
    {autoplay}
    {poster}
    playsinline
    preload="metadata"
    class={className}
    onerror={onError}></video>
  {@render children?.()}
{/if}
