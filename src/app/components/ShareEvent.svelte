<script lang="ts">
  import type {TrustedEvent} from "@welshman/util"
  import {preventDefault} from "@lib/html"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import Copy from "@assets/icons/copy.svg?dataurl"
  import LinkRound from "@assets/icons/link-round.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Divider from "@lib/components/Divider.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import RoomNameWithImage from "@app/components/RoomNameWithImage.svelte"
  import * as pages from "@app/navigation/pages"
  import {makeEventPermalink} from "@app/navigation/locations"
  import {shareTo} from "@app/components/flows/compose"
  import {clip} from "@app/navigation/toast"
  import {rooms} from "@app/core/plugins"

  type Props = {
    url: string
    noun: string
    event: TrustedEvent
  }

  const {url, noun, event}: Props = $props()

  const spaceRooms = $rooms.forUrl(url).$

  const back = () => history.back()

  const onSubmit = () => {
    shareTo(pages.room.path({url, h: selection}), {type: "event", value: event})
  }

  const toggleRoom = (h: string) => () => {
    selection = h === selection ? "" : h
  }

  const permalink = makeEventPermalink({event, url})

  const copyPermalink = () => clip(permalink)

  let selection = $state("")
</script>

<Modal tag="form" onsubmit={preventDefault(onSubmit)}>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Share {noun}</ModalTitle>
      <ModalSubtitle>Which room would you like to share this event to?</ModalSubtitle>
    </ModalHeader>
    <div class="grid grid-cols-2 gap-2">
      {#each $spaceRooms as room (room.h)}
        <Button
          type="button"
          class="flex justify-center button {selection === room.h
            ? 'button-primary'
            : 'button-neutral'}"
          onclick={toggleRoom(room.h)}>
          <RoomNameWithImage {url} h={room.h} />
        </Button>
      {/each}
    </div>
    <Divider>Or copy a link</Divider>
    <label class="input flex min-w-0 items-center gap-2">
      <Icon icon={LinkRound} class="shrink-0" />
      <input value={permalink} class="min-w-0 flex-1 truncate" type="text" readonly />
      <Button class="shrink-0" aria-label="Copy link" onclick={copyPermalink}>
        <Icon icon={Copy} />
      </Button>
    </label>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button type="submit" class="button button-primary" disabled={!selection}>
      Share {noun}
      <Icon icon={AltArrowRight} />
    </Button>
  </ModalFooter>
</Modal>
