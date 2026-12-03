<script lang="ts">
  import MenuDots from "@assets/icons/menu-dots.svg?dataurl"
  import Button from "@lib/components/Button.svelte"
  import EmojiPicker from "@lib/components/EmojiPicker.svelte"
  import Icon from "@lib/components/Icon.svelte"

  type Props = {
    onPick: (emoji: string) => void
  }

  const {onPick}: Props = $props()

  const quickEmojis = ["👍", "❤️", "😂", "🎉", "👏", "😮"]

  const pickerFor = (emoji: string) => () => onPick(emoji)

  const showAll = () => {
    showingAll = true
  }

  let showingAll = $state(false)
</script>

{#if showingAll}
  <EmojiPicker onClick={onPick} />
{:else}
  <div class="flex items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-xl">
    {#each quickEmojis as emoji (emoji)}
      <Button
        aria-label={`React with ${emoji}`}
        class="button button-ghost button-circle button-sm text-xl"
        onclick={pickerFor(emoji)}>
        {emoji}
      </Button>
    {/each}
    <Button
      aria-label="More reactions"
      class="button button-ghost button-circle button-sm"
      onclick={showAll}>
      <Icon icon={MenuDots} size={4} />
    </Button>
  </div>
{/if}
