<script lang="ts">
  import Field from "@lib/components/Field.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import ToggleInput from "@lib/components/ToggleInput.svelte"
  import Link from "@app/components/Link.svelte"
  import NotificationLevelInput from "@app/components/NotificationLevelInput.svelte"
  import type {
    NotificationLevel,
    NotificationPreference,
    NotificationSettings,
  } from "@app/core/settings"
  import {isAlerting, showsDots} from "@app/tools/alerts/levels"
  import {getResolvedNotificationPreference} from "@app/tools/alerts/preferences"
  import {alertSettings} from "@app/tools/alerts/settings"

  type Props = {
    settings: NotificationSettings
    url: string
    h?: string
    draft: NotificationPreference
  }

  let {settings, url, h, draft = $bindable()}: Props = $props()

  const preference = $derived(getResolvedNotificationPreference(settings, url, h))

  const getLevel = () => preference.level

  const setLevel = (level: NotificationLevel) => {
    draft = {...draft, level}
  }

  const setReminders = (reminders: boolean) => {
    draft = {...draft, reminders}
  }
</script>

<Field>
  {#snippet label()}
    Messages
  {/snippet}
  {#snippet input()}
    <NotificationLevelInput bind:value={getLevel, setLevel} />
  {/snippet}
  {#snippet info()}
    {#if preference.level === "all"}
      Every message notifies you.
    {:else if preference.level === "mentions"}
      Only messages that mention you notify you.
    {:else if showsDots(preference.level)}
      Nothing notifies you, but unread messages still show a dot.
    {:else}
      Nothing notifies you, and unread messages show no dot.
    {/if}
  {/snippet}
</Field>
<FieldInline>
  {#snippet label()}
    <p>Event reminders</p>
  {/snippet}
  {#snippet input()}
    <ToggleInput checked={preference.reminders} onchange={setReminders} />
  {/snippet}
  {#snippet info()}
    Reminds you before events you're going to start.
  {/snippet}
</FieldInline>
{#if !$alertSettings.push && isAlerting(preference.level)}
  <p class="text-sm text-content-muted">
    Push notifications are off on this device, so these only reach you while the app is open.
    <Link href="/settings/alerts" class="link">Turn them on</Link>
  </p>
{/if}
