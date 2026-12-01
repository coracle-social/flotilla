<script lang="ts">
  import type {NotificationSettings} from "@app/core/settings"
  import {getResolvedNotificationPreference} from "@app/tools/alerts/preferences"

  type Props = {
    settings: NotificationSettings
    url: string
    h?: string
  }

  const {settings, url, h}: Props = $props()

  const preference = $derived(getResolvedNotificationPreference(settings, url, h))
</script>

{#if preference.level === "all"}
  {preference.reminders ? "All notifications" : "All notifications except reminders"}
{:else if preference.level === "mentions"}
  {preference.reminders ? "Mentions and reminders" : "Mentions only"}
{:else if preference.level === "badges"}
  {preference.reminders ? "Badges and reminders" : "Badges only"}
{:else}
  {preference.reminders ? "Reminders only" : "Off"}
{/if}
