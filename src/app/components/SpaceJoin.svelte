<script lang="ts">
  import {preventDefault} from "@lib/html"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import AltArrowRight from "@assets/icons/alt-arrow-right.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import RelaySummary from "@app/components/RelaySummary.svelte"
  import SpaceAccessRequest from "@app/components/SpaceAccessRequest.svelte"
  import SpaceJoinNotifications from "@app/components/SpaceJoinNotifications.svelte"
  import SpaceJoinStatus from "@app/components/SpaceJoinStatus.svelte"
  import {
    addSpace,
    deriveSpaceStep,
    displayRefusal,
    isInviteRefusal,
    joinRefusals,
    joinSpace,
  } from "@app/tools/spaces"
  import {userNotificationSettings} from "@app/tools/alerts/preferences"
  import {clearModals, pushModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"
  import {saveSpaceNotifications} from "@app/components/flows/notifications"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url: string
  }

  const {url}: Props = $props()

  const step = deriveSpaceStep(url)

  const back = () => history.back()

  const welcome = () => pushToast({message: "Welcome to the space!"})

  const {loading, submit: join} = trackSubmit(
    () => "Failed to join space. Please try again.",
    async () => {
      if (needsInvite) {
        pushModal(SpaceAccessRequest, {url, callback: back})
      } else if (add) {
        await addSpace(url)
        await saveSpaceNotifications(url, level)
        welcome()
      } else {
        const joinRefusal = await joinSpace(url)

        if (!joinRefusal) {
          await saveSpaceNotifications(url, level)
          welcome()
        }
      }
    },
  )

  let level = $state(userNotificationSettings.get().spaces.level)

  const add = $derived($step.step === "add")
  const refusal = $derived($joinRefusals[url])
  const needsInvite = $derived(isInviteRefusal(refusal))

  // Once the join has settled, whatever the space asks for next is the layout's to prompt.
  $effect(() => {
    if (
      !$loading &&
      ["open", "moved", "refused", "unreachable", "untrusted", "pay", "waiting"].includes(
        $step.step,
      )
    ) {
      clearModals()
    }
  })
</script>

<Modal label="Join space" tag="form" onsubmit={preventDefault(join)}>
  <ModalBody>
    <RelaySummary {url} />
    <SpaceJoinNotifications bind:level />
    {#if refusal}
      <SpaceJoinStatus error={displayRefusal(refusal)} />
    {/if}
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back} disabled={$loading}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button type="submit" class="button button-primary" disabled={$loading}>
      <Spinner loading={$loading}>
        {needsInvite ? "Request Access" : "Join Space"}
      </Spinner>
      <Icon icon={AltArrowRight} />
    </Button>
  </ModalFooter>
</Modal>
