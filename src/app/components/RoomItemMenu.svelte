<script lang="ts">
  import * as nip19 from "nostr-tools/nip19"
  import type {TrustedEvent} from "@welshman/util"
  import {tagSpec, tagValue, toNostrURI} from "@welshman/util"
  import Code2 from "@assets/icons/code-2.svg?dataurl"
  import GalleryWide from "@assets/icons/gallery-wide.svg?dataurl"
  import ShareCircle from "@assets/icons/share-circle.svg?dataurl"
  import TrashBin2 from "@assets/icons/trash-bin-2.svg?dataurl"
  import Danger from "@assets/icons/danger.svg?dataurl"
  import Pin from "@assets/icons/pin.svg?dataurl"
  import NotesMinimalistic from "@assets/icons/notes-minimalistic.svg?dataurl"
  import VolumeLoud from "@assets/icons/volume-loud.svg?dataurl"
  import Button from "@lib/components/Button.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import BookmarkButton from "@app/components/BookmarkButton.svelte"
  import EventInfo from "@app/components/EventInfo.svelte"
  import Report from "@app/components/Report.svelte"
  import PinboardSelect from "@app/components/PinboardSelect.svelte"
  import EventAdminDeleteConfirm from "@app/components/EventAdminDeleteConfirm.svelte"
  import EventDeleteConfirm from "@app/components/EventDeleteConfirm.svelte"
  import ThreadCreate from "@app/components/ThreadCreate.svelte"
  import {user} from "@app/core/user"
  import {roomPinLists} from "@app/core/plugins"
  import {HIDE_NOSTR} from "@app/core/env"
  import {deriveRoomPermissions, deriveUserAdminDelete} from "@app/areas/spaces/rooms"
  import {pushModal} from "@app/navigation/dialogs"
  import {hasReadableText} from "@app/tools/render"
  import {shareEvent} from "@app/components/flows/share"
  import {readOutLoud} from "@app/components/flows/speech"
  import {toggleMessagePin} from "@app/components/flows/pins"

  type Props = {
    url: string
    event: TrustedEvent
    quoted?: TrustedEvent
    onClick: () => void
  }

  const {url, event, quoted, onClick}: Props = $props()

  const h = tagValue(tagSpec("h"), event.tags) ?? ""
  const pinIds = $roomPinLists.pins(url, h).$
  const permissions = deriveRoomPermissions(url, h)
  const adminDelete = deriveUserAdminDelete(url, event)
  const isPinned = $derived($pinIds.includes(event.id))
  const canReadOutLoud = hasReadableText(quoted ?? event)

  const share = () => {
    onClick()
    shareEvent(url, "Message", event)
  }

  const addToLibrary = () => {
    onClick()
    pushModal(PinboardSelect, {url, event})
  }

  const read = () => {
    onClick()
    readOutLoud(quoted ?? event)
  }

  const createThread = () => {
    onClick()
    pushModal(ThreadCreate, {
      url,
      h,
      initialValues: {content: toNostrURI(nip19.neventEncode({...event, relays: [url]}))},
    })
  }

  const report = () => {
    onClick()
    pushModal(Report, {url, event})
  }

  const showInfo = () => {
    onClick()
    pushModal(EventInfo, {url, event})
  }

  const showDelete = () => {
    onClick()
    pushModal(EventDeleteConfirm, {url, event})
  }

  const showAdminDelete = () => {
    onClick()
    pushModal(EventAdminDeleteConfirm, {url, noun: "Message", event})
  }

  const togglePin = () => {
    onClick()
    toggleMessagePin(url, h, event)
  }
</script>

<ul class="menu bg-surface whitespace-nowrap rounded-2xl p-2">
  {#if !HIDE_NOSTR}
    <li>
      <Button onclick={showInfo}>
        <Icon size={4} icon={Code2} />
        Message Details
      </Button>
    </li>
  {/if}
  <li>
    <Button onclick={share}>
      <Icon size={4} icon={ShareCircle} />
      Share Message
    </Button>
  </li>
  <li>
    <Button onclick={addToLibrary}>
      <Icon size={4} icon={GalleryWide} />
      Add to Library
    </Button>
  </li>
  <li>
    <BookmarkButton {url} {event} {onClick} />
  </li>
  {#if canReadOutLoud}
    <li>
      <Button onclick={read}>
        <Icon size={4} icon={VolumeLoud} />
        Read Out Loud
      </Button>
    </li>
  {/if}
  {#if h}
    <li>
      <Button onclick={createThread}>
        <Icon size={4} icon={NotesMinimalistic} />
        Create a Thread
      </Button>
    </li>
  {/if}
  {#if h && $permissions.updatePins}
    <li>
      <Button onclick={togglePin}>
        <Icon size={4} icon={Pin} />
        {isPinned ? "Unpin Message" : "Pin Message"}
      </Button>
    </li>
  {/if}
  {#if event.pubkey === $user.pubkey}
    <li>
      <Button onclick={showDelete} class="text-error">
        <Icon size={4} icon={TrashBin2} />
        Delete Message
      </Button>
    </li>
  {:else}
    <li>
      <Button class="text-error" onclick={report}>
        <Icon size={4} icon={Danger} />
        Report Content
      </Button>
    </li>
    {#if $adminDelete}
      <li>
        <Button class="text-error" onclick={showAdminDelete}>
          <Icon size={4} icon={TrashBin2} />
          Delete Message
        </Button>
      </li>
    {/if}
  {/if}
</ul>
