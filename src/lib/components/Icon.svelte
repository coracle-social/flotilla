<style>
  div {
    mask-image: var(--icon);
    mask-repeat: no-repeat;
    mask-size: 100% 100%;
  }
</style>

<script lang="ts">
  type Props = {
    icon: string
    size?: number
    class?: string
    style?: string
  }

  const {icon, size = 5, ...restProps}: Props = $props()

  const px = size * 4
</script>

<div
  class="inline-block {restProps.class}"
  style="--icon: url({icon}); width: {px}px; height: {px}px; min-width: {px}px; min-height: {px}px; background-color: currentcolor; {restProps.style ??
    ''}">
</div>
