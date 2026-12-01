<script lang="ts">
  import Button from "@lib/components/Button.svelte"
  import Divider from "@lib/components/Divider.svelte"
  import RelayIcon from "@app/components/RelayIcon.svelte"
  import RelayName from "@app/components/RelayName.svelte"
  import RoomNameWithImage from "@app/components/RoomNameWithImage.svelte"
  import NotificationSummary from "@app/components/NotificationSummary.svelte"
  import NotificationsDialog from "@app/components/NotificationsDialog.svelte"
  import type {NotificationSettings} from "@app/core/settings"
  import {pushModal} from "@app/navigation/dialogs"

  type Props = {
    settings: NotificationSettings
  }

  const {settings}: Props = $props()

  const change = (url: string, h?: string) => () => pushModal(NotificationsDialog, {url, h})

  // Each space with settings of its own or rooms that have some, and those rooms.
  const groups = $derived(
    Object.entries(settings.spaces.overrides).map(([url, {rooms = {}}]) => ({
      url,
      rooms: Object.keys(rooms),
    })),
  )
</script>

<div class="card flex flex-col gap-1">
  <div class="mb-2 flex flex-col gap-1">
    <strong class="text-lg">Space and room overrides</strong>
    <p class="text-sm text-content-muted">
      Set your notification preferences for specific spaces and rooms.
    </p>
  </div>
  {#each groups as { url, rooms }, i (url)}
    {#if i > 0}
      <Divider class="px-0" />
    {/if}
    <div class="flex items-center gap-3 py-2">
      <RelayIcon {url} size={10} />
      <div class="flex min-w-0 grow flex-col">
        <RelayName {url} class="truncate font-bold" />
        <span class="text-sm text-content-muted"><NotificationSummary {settings} {url} /></span>
      </div>
      <Button class="button button-neutral button-sm shrink-0" onclick={change(url)}>Change</Button>
    </div>
    {#each rooms as h (h)}
      <div class="flex items-center gap-3 py-2 pl-13">
        <div class="flex min-w-0 grow flex-col">
          <RoomNameWithImage {url} {h} class="font-bold" />
          <span class="text-sm text-content-muted">
            <NotificationSummary {settings} {url} {h} />
          </span>
        </div>
        <Button class="button button-neutral button-sm shrink-0" onclick={change(url, h)}>
          Change
        </Button>
      </div>
    {/each}
  {:else}
    <p class="text-sm text-content-muted">
      None yet. Open Notifications from a space's menu or a room's details to set one.
    </p>
  {/each}
</div>
