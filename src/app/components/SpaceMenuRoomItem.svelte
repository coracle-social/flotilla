<script lang="ts">
  import BellOff from "@assets/icons/bell-off.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import SecondaryNavItem from "@lib/components/SecondaryNavItem.svelte"
  import RoomNameWithImage from "@app/components/RoomNameWithImage.svelte"
  import VoiceRoomItem from "@app/components/VoiceRoomItem.svelte"
  import {rooms} from "@app/core/plugins"
  import {RoomType, getRoomType} from "@app/areas/spaces/rooms"
  import {unreadDots} from "@app/tools/activity"
  import {isAlerting} from "@app/tools/alerts/levels"
  import {getNotificationOverride, userNotificationSettings} from "@app/tools/alerts/preferences"
  import * as pages from "@app/navigation/pages"

  type Props = {
    url: string
    h: string
    tooltip?: boolean
  }

  const {url, h, tooltip = true}: Props = $props()

  const room = $rooms.forRoom(url, h)
  const roomType = $derived(getRoomType($room))
  const path = pages.room.path({url, h})
  const notification = $derived($unreadDots.has(path))
  const roomName = $derived($room?.meta?.name() || h)
  // Only a room quieter by its own setting is marked, since a quiet space is marked on its header.
  const level = $derived(getNotificationOverride($userNotificationSettings, url, h).level)
</script>

{#if roomType === RoomType.Voice}
  <VoiceRoomItem {url} {h} {notification} />
{:else}
  <SecondaryNavItem href={path} title={tooltip ? roomName : ""} {notification}>
    <RoomNameWithImage {url} {h} />
    {#if level && !isAlerting(level)}
      <Icon icon={BellOff} size={4} class="ml-auto opacity-50" />
    {/if}
  </SecondaryNavItem>
{/if}
