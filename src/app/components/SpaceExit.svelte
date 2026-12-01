<script lang="ts">
  import {navigate} from "@app/navigation/navigate"
  import {preventDefault} from "@lib/html"
  import Spinner from "@lib/components/Spinner.svelte"
  import Button from "@lib/components/Button.svelte"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import RelayLabel from "@app/components/RelayLabel.svelte"
  import {leaveSpace} from "@app/tools/spaces"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url: string
  }

  const {url}: Props = $props()

  const back = () => history.back()

  const {loading, submit: exit} = trackSubmit(
    () => "Failed to leave the space.",
    async () => {
      await leaveSpace(url)
      await navigate("/home")
    },
  )
</script>

<Modal tag="form" onsubmit={preventDefault(exit)}>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Leaving space</ModalTitle>
      <ModalSubtitle><RelayLabel {url} class="text-primary" /></ModalSubtitle>
    </ModalHeader>
    <p class="text-center">Are you sure you want to leave?</p>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button type="submit" class="button button-primary" disabled={$loading}>
      <Spinner loading={$loading}>Confirm</Spinner>
    </Button>
  </ModalFooter>
</Modal>
