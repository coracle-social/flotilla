<script lang="ts">
  import {onMount} from "svelte"
  import {fly} from "svelte/transition"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import {
    mergeCallReaction,
    onCallEvent,
    type CallEvent,
    type CallReaction,
  } from "@app/areas/spaces/calls"

  // The first is on screen for 3 seconds, and the rest wait their turn.
  const expire = () => {
    reactions = reactions.slice(1)
    expiry = undefined

    if (reactions.length > 0) {
      expiry = setTimeout(expire, 3000)
    }
  }

  const onEvent = (event: CallEvent) => {
    if (event.type === "reaction") {
      const reaction = {id: nextId++, emoji: event.emoji, pubkeys: [event.pubkey]}

      reactions = mergeCallReaction(reactions, reaction)
      expiry ??= setTimeout(expire, 3000)
    }
  }

  let reactions = $state.raw<CallReaction[]>([])
  let nextId = 0
  let expiry: ReturnType<typeof setTimeout> | undefined

  onMount(() => {
    const unsubscribe = onCallEvent(onEvent)

    return () => {
      unsubscribe()
      clearTimeout(expiry)
    }
  })
</script>

<!-- The pills share one grid cell, so the next flies in where the last left, and the cell straddles the bar's bottom edge -->
<div
  class="pointer-events-none absolute inset-x-0 top-0 z-popover grid -translate-y-1/2 justify-center">
  {#each reactions.slice(0, 1) as reaction (reaction.id)}
    <div
      in:fly={{y: -24, duration: 200}}
      out:fly={{y: -24, duration: 200}}
      class="col-start-1 row-start-1 flex items-center gap-2 rounded-full border border-line bg-surface/95 px-3 py-1.5 shadow-xl backdrop-blur-md">
      <span class="text-xl leading-none">{reaction.emoji}</span>
      <ProfileCircles pubkeys={reaction.pubkeys} size={5} limit={5} />
    </div>
  {/each}
</div>
