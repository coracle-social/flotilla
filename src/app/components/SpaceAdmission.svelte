<script lang="ts">
  import {ENABLE_PAID_SPACES} from "@app/core/env"
  import {userSpaceUrls} from "@app/core/user"
  import {deriveSpacePolicy, displayRelayFee, getSpaceAdmission} from "@app/tools/spaces"

  type Props = {
    url: string
  }

  const {url}: Props = $props()

  const policy = deriveSpacePolicy(url)

  const admission = $derived(getSpaceAdmission($policy))
  const fee = $derived($policy.document.state === "served" ? $policy.document.fee : undefined)
</script>

{#if admission && !$userSpaceUrls.includes(url)}
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
    {#if admission === "paid"}
      <span class="badge badge-sm badge-neutral">Paid</span>
      <span class="text-xs text-content-subtle">
        {#if ENABLE_PAID_SPACES && fee}
          {displayRelayFee(fee)}
        {:else}
          Needs a paid membership
        {/if}
      </span>
    {:else if admission === "invite"}
      <span class="badge badge-sm badge-neutral">Invite only</span>
      <span class="text-xs text-content-subtle">Needs an invite code</span>
    {:else if admission === "open"}
      <span class="badge badge-sm badge-neutral">Open</span>
      <span class="text-xs text-content-subtle">Anyone can join</span>
    {:else if admission === "public"}
      <span class="badge badge-sm badge-neutral">Public</span>
      <span class="text-xs text-content-subtle">Anyone can post</span>
    {:else if admission === "restricted"}
      <span class="badge badge-sm badge-neutral">Restricted</span>
      <span class="text-xs text-content-subtle">Only members can post</span>
    {/if}
  </div>
{/if}
