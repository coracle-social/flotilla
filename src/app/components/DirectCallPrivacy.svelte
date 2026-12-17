<script lang="ts">
  import LockKeyhole from "@assets/icons/lock-keyhole-minimalistic.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Tooltip from "@lib/components/Tooltip.svelte"

  type Props = {
    class?: string
  }

  const {class: className}: Props = $props()

  const content = "End-to-end encrypted. The others in the call can see your IP address."
</script>

<Tooltip {content} class={className}>
  <button
    type="button"
    aria-label={content}
    class="flex h-6 w-6 items-center justify-center rounded-full bg-surface/50 opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100">
    <Icon icon={LockKeyhole} size={3} />
  </button>
</Tooltip>
