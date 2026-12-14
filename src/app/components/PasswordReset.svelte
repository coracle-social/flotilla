<script lang="ts">
  import {Client} from "@pomade/core"
  import {preventDefault} from "@lib/html"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import StringMultiInput from "@lib/components/StringMultiInput.svelte"
  import PasswordResetConfirm from "@app/components/PasswordResetConfirm.svelte"
  import {session} from "@app/core/session"
  import {pushToast} from "@app/navigation/toast"
  import {pushModal} from "@app/navigation/dialogs"
  import {countCodeSigners, getPomadeClient, requirePomadeSession} from "@app/core/pomade"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    peersByPrefix: Map<string, string>
  }

  const {peersByPrefix}: Props = $props()

  const {
    email,
    clientOptions: {group},
  } = requirePomadeSession($session).data

  const confirmRecovery = async () => {
    const request = await Client.recoverWithChallenge(email, peersByPrefix, otps)

    if (!request.ok) {
      console.error(request.messages)

      return pushToast({
        theme: "error",
        message: `Failed to validate email ownership: ${request.messages[0]?.res?.message.toLowerCase()}`,
      })
    }

    const client = await getPomadeClient()

    if (!client) {
      throw new Error("Unable to get client during password reset flow")
    }

    const result = await Client.selectRecovery(
      request.clientSecret,
      await client.getPubkey(),
      client.peers,
    )

    if (!result.ok) {
      console.error(result.messages)

      return pushToast({
        theme: "error",
        message: `Failed to validate email ownership: ${result.messages[0]?.res?.message.toLowerCase()}`,
      })
    }

    pushModal(PasswordResetConfirm, {userSecret: result.userSecret})
  }

  const {loading, submit} = trackSubmit(
    () => "Failed to validate email ownership.",
    async () => {
      await confirmRecovery()
    },
  )

  const back = () => history.back()

  let otps = $state<string[]>([])
</script>

<Modal tag="form" onsubmit={preventDefault(submit)}>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Update your Password</ModalTitle>
      <ModalSubtitle>Confirm your Email</ModalSubtitle>
    </ModalHeader>
    <p>Let's start by confirming your email.</p>
    <p>
      For security reasons, you may receive three or more emails with confirmation codes in them.
      Please paste <strong>all</strong> confirmation codes into the text box below.
    </p>
    <StringMultiInput bind:value={otps} placeholder="Enter your confirmation codes..." />
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button
      type="submit"
      class="button button-primary"
      disabled={$loading || countCodeSigners(otps, peersByPrefix) < group.threshold}>
      <Spinner loading={$loading}>Continue</Spinner>
      <Icon icon={AltArrowRight} />
    </Button>
  </ModalFooter>
</Modal>
