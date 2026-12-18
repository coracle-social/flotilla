<script lang="ts">
  import {parse, renderAsHtml} from "@welshman/content"
  import Button from "@lib/components/Button.svelte"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import {preventDefault} from "@lib/html"
  import {ucFirst} from "@lib/util"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import SpaceAccessRequest from "@app/components/SpaceAccessRequest.svelte"
  import RelayLabel from "@app/components/RelayLabel.svelte"
  import {deriveSpaceStep, leaveSpace} from "@app/tools/spaces"
  import {clearModals, pushModal} from "@app/navigation/dialogs"
  import {navigate} from "@app/navigation/navigate"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url: string
    error: string
  }

  const {url, error}: Props = $props()

  const step = deriveSpaceStep(url)

  const back = () => navigate("/home")

  const requestAccess = () => pushModal(SpaceAccessRequest, {url, callback: clearModals})

  const {loading, submit: leave} = trackSubmit(
    () => "Failed to leave the space.",
    async () => {
      await leaveSpace(url)
      await navigate("/home")
    },
  )

  $effect(() => {
    if ($step.step !== "refused") {
      clearModals()
    }
  })
</script>

<Modal tag="form" onsubmit={preventDefault(requestAccess)}>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Access Error</ModalTitle>
      <ModalSubtitle>We couldn't connect you to this space.</ModalSubtitle>
    </ModalHeader>
    <p>
      We received an error from the space indicating you don't have access to <RelayLabel {url} />:
    </p>
    <p class="card welshman-content">
      {@html renderAsHtml(parse({content: ucFirst(error)})).toString()}
    </p>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back}>
      <Icon icon={AltArrowLeft} />
      Go Home
    </Button>
    <div class="flex gap-2">
      <Button class="button button-error" onclick={leave} disabled={$loading}>Leave Space</Button>
      <Button type="submit" class="button button-primary" disabled={$loading}>
        Request Access
        <Icon icon={AltArrowRight} />
      </Button>
    </div>
  </ModalFooter>
</Modal>
