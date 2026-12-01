<script lang="ts">
  import NotificationLevelInput from "@app/components/NotificationLevelInput.svelte"
  import type {NotificationLevel} from "@app/core/settings"

  type Props = {
    level: NotificationLevel
  }

  let {level = $bindable()}: Props = $props()
</script>

<div class="card card-sm flex flex-col gap-3">
  <div class="flex flex-col gap-1">
    <strong>Notifications for this space</strong>
    <p class="text-xs opacity-75">You can change this later from the space's menu.</p>
  </div>
  <NotificationLevelInput bind:value={level} />
</div>
