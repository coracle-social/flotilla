<script lang="ts">
  import cx from "classnames"
  import {locate, type Suggestions} from "@lib/editor"
  import ProfileSuggestion from "@app/components/editor/ProfileSuggestion.svelte"
  import RoomSuggestion from "@app/components/editor/RoomSuggestion.svelte"
  import CommandSuggestion from "@app/components/editor/CommandSuggestion.svelte"
  import TopicSuggestion from "@app/components/TopicSuggestion.svelte"
  import type {Suggestion} from "@app/components/editor/search"

  type Props = {
    suggestions: Suggestions<Suggestion>
    overlay?: HTMLElement
    url?: string
    onPick: (index: number) => void
  }

  const {suggestions, overlay, url = "", onPick}: Props = $props()

  // A chat composer sits low on the screen, so the popup opens above the trigger there and below it elsewhere.
  const style = $derived.by(() => {
    const {query} = suggestions
    const rect = query && overlay ? locate(overlay, query.start) : undefined

    if (rect) {
      const size = `left: clamp(0.5rem, ${rect.left}px, calc(100vw - 20.5rem)); width: min(20rem, calc(100vw - 1rem))`

      if (rect.top > window.innerHeight / 2) {
        return `${size}; bottom: ${window.innerHeight - rect.top + 4}px`
      }

      return `${size}; top: ${rect.bottom}px`
    }
  })

  // The textarea keeps focus, since losing it closes the popup before the click lands.
  const onMouseDown = (event: MouseEvent) => event.preventDefault()

  const pick = (index: number) => () => onPick(index)
</script>

{#if style && suggestions.items.length > 0}
  <div class="suggestions z-popover fixed" {style}>
    <div class="suggestions__content max-h-[40vh]">
      {#each suggestions.items as item, i (item.value)}
        <button
          type="button"
          class={cx("suggestions__item", {suggestions__selected: i === suggestions.index})}
          onmousedown={onMouseDown}
          onclick={pick(i)}>
          {#if item.entity?.type === "profile"}
            <ProfileSuggestion value={item.value} />
          {:else if item.entity?.type === "room"}
            <RoomSuggestion value={item.value} />
          {:else if item.entity?.type === "command"}
            <CommandSuggestion value={item.value} {url} />
          {:else}
            <TopicSuggestion value={item.value} />
          {/if}
        </button>
      {/each}
    </div>
  </div>
{/if}
