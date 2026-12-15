<script lang="ts">
  import {equals} from "@welshman/lib"
  import {preventDefault} from "@lib/html"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import RelayLabel from "@app/components/RelayLabel.svelte"
  import RoomName from "@app/components/RoomName.svelte"
  import NotificationControls from "@app/components/NotificationControls.svelte"
  import {updateSettings} from "@app/core/settings"
  import {
    getNotificationOverride,
    setNotificationOverride,
    userNotificationSettings,
    withNotificationOverride,
  } from "@app/tools/alerts/preferences"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url: string
    h?: string
  }

  const {url, h}: Props = $props()

  const back = () => history.back()

  const {loading, submit: save} = trackSubmit(
    () => "Failed to save your notifications.",
    async () => {
      if (isDirty) {
        const publication = await updateSettings(
          setNotificationOverride(url, h, $state.snapshot(draft)),
        )
        const error = await publication?.getFatalError()

        if (error) {
          return pushToast({theme: "error", message: `Your changes weren't saved: ${error}`})
        }
      }

      back()
    },
  )

  let draft = $state(getNotificationOverride(userNotificationSettings.get(), url, h))

  const settings = $derived(withNotificationOverride($userNotificationSettings, url, h, draft))
  const isDirty = $derived(!equals(settings, $userNotificationSettings))
</script>

<Modal tag="form" onsubmit={preventDefault(save)}>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Notifications</ModalTitle>
      <ModalSubtitle>
        {#if h}
          For <RoomName {url} {h} class="text-primary" /> on <RelayLabel
            {url}
            class="text-primary" />
        {:else}
          For <RelayLabel {url} class="text-primary" />
        {/if}
      </ModalSubtitle>
    </ModalHeader>
    <NotificationControls {settings} {url} {h} bind:draft />
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button type="submit" class="button button-primary" disabled={$loading}>
      <Spinner loading={$loading}>Save</Spinner>
    </Button>
  </ModalFooter>
</Modal>
