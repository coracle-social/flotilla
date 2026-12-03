<script lang="ts">
  import HomeCallsItem from "@app/components/HomeCallsItem.svelte"
  import {ongoingCallRooms} from "@app/areas/spaces/calls"
</script>

{#if $ongoingCallRooms.length > 0}
  <section
    aria-label="Ongoing calls"
    class="flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 py-3 md:scroll-px-0 md:p-0">
    {#each $ongoingCallRooms as room (room.id)}
      <HomeCallsItem url={room.url} h={room.h} />
    {/each}
  </section>
{/if}
