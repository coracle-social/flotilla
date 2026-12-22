<script lang="ts">
  import {displayRelayUrl} from "@welshman/util"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import LinkRound from "@assets/icons/link-round.svg?dataurl"
  import EyeClosed from "@assets/icons/eye-closed.svg?dataurl"
  import Eye from "@assets/icons/eye.svg?dataurl"
  import MinusCircle from "@assets/icons/minus-circle.svg?dataurl"
  import Lock from "@assets/icons/lock.svg?dataurl"
  import Microphone from "@assets/icons/microphone.svg?dataurl"
  import Bookmark from "@assets/icons/bookmark.svg?dataurl"
  import Bell from "@assets/icons/bell.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import MenuButton from "@lib/components/MenuButton.svelte"
  import Tooltip from "@lib/components/Tooltip.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import RoomMembers from "@app/components/RoomMembers.svelte"
  import RoomDetailMenu from "@app/components/RoomDetailMenu.svelte"
  import RoomInvite from "@app/components/RoomInvite.svelte"
  import RoomName from "@app/components/RoomName.svelte"
  import RoomImage from "@app/components/RoomImage.svelte"
  import NotificationsDialog from "@app/components/NotificationsDialog.svelte"
  import NotificationSummary from "@app/components/NotificationSummary.svelte"
  import {roomLists, rooms} from "@app/core/plugins"
  import {HIDE_NOSTR} from "@app/core/env"
  import {deriveRoomMembers, deriveRoomPermissions, deriveUserRooms} from "@app/areas/spaces/rooms"
  import {publishRoomList} from "@app/tools/publish"
  import {userNotificationSettings} from "@app/tools/alerts/preferences"
  import {pushModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url: string
    h: string
  }

  const {url, h}: Props = $props()

  const room = $rooms.forRoom(url, h)
  const members = deriveRoomMembers(url, h)
  const userRooms = deriveUserRooms(url)
  const permissions = deriveRoomPermissions(url, h)

  const meta = $derived($room?.meta)
  const isFavorite = $derived($userRooms.includes(h))

  const back = () => history.back()

  const showMembers = () => pushModal(RoomMembers, {url, h})

  const createInvite = () => pushModal(RoomInvite, {url, h})

  const showNotifications = () => pushModal(NotificationsDialog, {url, h})

  const {loading: savingFavorite, submit: toggleFavorite} = trackSubmit(
    () => "Failed to update your favorite rooms.",
    async () => {
      wantsFavorite = !isFavorite

      try {
        const command = wantsFavorite
          ? await $roomLists.addRoom(h, url)
          : await $roomLists.removeRoom(h, url)
        const publication = publishRoomList(command)

        // The room moves in the nav once the repository holds the new list, which publishing doesn't wait for.
        await publication.written()

        publication.getFatalError().then(error => {
          if (error) {
            pushToast({theme: "error", message: error})
          }
        })
      } finally {
        wantsFavorite = undefined
      }
    },
  )

  let wantsFavorite = $state<boolean>()
</script>

<Modal label="Room details">
  <ModalBody>
    <div class="flex min-w-0 justify-between gap-3">
      <div class="flex min-w-0 gap-3">
        <div class="shrink-0 pt-0.5">
          <RoomImage {url} {h} size={8} />
        </div>
        <div class="flex min-w-0 flex-col">
          <RoomName {url} {h} class="block text-2xl" />
          {#if !HIDE_NOSTR}
            <span class="truncate text-primary">{displayRelayUrl(url)}</span>
          {/if}
        </div>
      </div>
      <MenuButton
        class="shrink-0"
        aria-label="Room options"
        component={RoomDetailMenu}
        componentProps={{url, h}} />
    </div>
    {#if meta?.about()}
      <p>{meta.about()}</p>
    {/if}
    <div class="flex flex-col gap-2 card card-sm">
      <strong class="text-lg">Room Permissions</strong>
      <div class="flex gap-2 flex-wrap">
        {#if meta?.isRestricted()}
          <Tooltip content="Only members can send messages.">
            <Button class="button button-neutral button-xs button-pill flex gap-2 items-center">
              <Icon size={4} icon={Microphone} /> Restricted
            </Button>
          </Tooltip>
        {/if}
        {#if meta?.isPrivate()}
          <Tooltip content="Only members can view messages.">
            <Button class="button button-neutral button-xs button-pill flex gap-2 items-center">
              <Icon size={4} icon={Lock} /> Private
            </Button>
          </Tooltip>
        {/if}
        {#if meta?.isHidden()}
          <Tooltip content="This room is not visible to non-members.">
            <Button class="button button-neutral button-xs button-pill flex gap-2 items-center">
              <Icon size={4} icon={EyeClosed} /> Hidden
            </Button>
          </Tooltip>
        {/if}
        {#if meta?.isClosed()}
          <Tooltip content="Requests to join this room will be ignored.">
            <Button class="button button-neutral button-xs button-pill flex gap-2 items-center">
              <Icon size={4} icon={MinusCircle} /> Closed
            </Button>
          </Tooltip>
        {/if}
        {#if !meta?.isRestricted() && !meta?.isPrivate() && !meta?.isHidden() && !meta?.isClosed()}
          <Tooltip content="This room has no additional access controls.">
            <Button class="button button-neutral button-xs button-pill flex gap-2 items-center">
              <Icon size={4} icon={Eye} /> Public
            </Button>
          </Tooltip>
        {/if}
      </div>
    </div>
    <div class="card card-sm flex flex-col gap-3">
      {#if $members.length > 0}
        <div class="flex items-center justify-between gap-4">
          <div class="flex min-w-0 items-center gap-4">
            <span class="shrink-0">Members:</span>
            <ProfileCircles pubkeys={$members} class="min-w-0 overflow-hidden" />
          </div>
          <Button class="button button-neutral button-sm shrink-0" onclick={showMembers}
            >View All</Button>
        </div>
      {:else}
        <span class="opacity-75">No member list is available for this room.</span>
      {/if}
      {#if $permissions.createInvite}
        <Button class="button button-neutral" onclick={createInvite}>
          <Icon icon={LinkRound} />
          Invite members
        </Button>
      {/if}
    </div>
    <div class="card card-sm flex flex-col gap-4">
      <strong class="text-lg">Room Settings</strong>
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          {#if $savingFavorite}
            <Spinner size="xs" />
          {:else}
            <Icon icon={Bookmark} />
          {/if}
          <span>Favorite</span>
        </div>
        <input
          type="checkbox"
          class="toggle"
          checked={wantsFavorite ?? isFavorite}
          disabled={$savingFavorite}
          onchange={toggleFavorite} />
      </div>
      <Button class="flex items-center justify-between gap-4 text-left" onclick={showNotifications}>
        <div class="flex min-w-0 items-center gap-2">
          <Icon icon={Bell} />
          <div class="flex min-w-0 flex-col">
            <span>Notifications</span>
            <span class="text-sm opacity-75">
              <NotificationSummary settings={$userNotificationSettings} {url} {h} />
            </span>
          </div>
        </div>
        <Icon icon={AltArrowRight} />
      </Button>
    </div>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
  </ModalFooter>
</Modal>
