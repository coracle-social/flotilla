<script lang="ts">
  import {removeUndefined} from "@welshman/lib"
  import Pulse from "@assets/icons/pulse.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Link from "@app/components/Link.svelte"
  import {statuses} from "@app/core/plugins"

  type Props = {
    pubkey: string
    url?: string
  }

  const {pubkey, url}: Props = $props()

  const status = $statuses.one(pubkey, removeUndefined([url]))

  const link = $derived($status?.url())
</script>

{#if $status?.isActive()}
  <div class="text-content-muted flex items-center gap-2 text-sm">
    <Icon icon={Pulse} size={4} class="shrink-0" />
    {#if link}
      <Link external href={link} class="link line-clamp-2 wrap-break-word"
        >{$status.content()}</Link>
    {:else}
      <span class="line-clamp-2 wrap-break-word">{$status.content()}</span>
    {/if}
  </div>
{/if}
