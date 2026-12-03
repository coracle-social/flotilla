<script lang="ts">
  import {fly} from "svelte/transition"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import {callReactions} from "@app/areas/spaces/calls"
</script>

<!-- The pills share one grid cell, so the next flies in where the last left, and the cell straddles the bar's bottom edge -->
<div
  class="pointer-events-none absolute inset-x-0 top-0 z-popover grid -translate-y-1/2 justify-center">
  {#each $callReactions.slice(0, 1) as reaction (reaction.id)}
    <div
      in:fly={{y: -24, duration: 200}}
      out:fly={{y: -24, duration: 200}}
      class="col-start-1 row-start-1 flex items-center gap-2 rounded-full border border-line bg-surface/95 px-3 py-1.5 shadow-xl backdrop-blur-md">
      <span class="text-xl leading-none">{reaction.emoji}</span>
      {#if reaction.pubkeys.length > 0}
        <ProfileCircles pubkeys={reaction.pubkeys} size={5} limit={5} />
      {/if}
    </div>
  {/each}
</div>
