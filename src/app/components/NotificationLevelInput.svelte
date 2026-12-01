<script lang="ts">
  import SegmentedButtons from "@lib/components/SegmentedButtons.svelte"
  import type {SegmentedOption} from "@lib/components/SegmentedButtons.svelte"
  import type {NotificationLevel} from "@app/core/settings"

  type Props = {
    value: NotificationLevel
  }

  let {value = $bindable()}: Props = $props()

  const options: SegmentedOption<NotificationLevel>[] = [
    {value: "all", label: "All"},
    {value: "mentions", label: "Mentions"},
    {value: "badges", label: "Badges only"},
    {value: "off", label: "Off"},
  ]
</script>

<SegmentedButtons {options} bind:value joined class="w-full" />
