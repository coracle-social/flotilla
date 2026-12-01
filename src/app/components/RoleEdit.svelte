<script lang="ts">
  import type {RelayRoleReader} from "@welshman/domain"
  import {makeRelayRoleKey} from "@welshman/app"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import RelayLabel from "@app/components/RelayLabel.svelte"
  import RoleForm, {type Values} from "@app/components/RoleForm.svelte"
  import {relayManagement, relayRoles} from "@app/core/plugins"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url: string
    role: RelayRoleReader
  }

  const {url, role}: Props = $props()

  const id = role.identifier() ?? ""

  const initialValues = {
    label: role.label() ?? "",
    description: role.description() ?? "",
    color: role.color(),
  }

  const back = () => history.back()

  const {loading, submit: onSubmit} = trackSubmit(
    () => "Failed to update role.",
    async ({label, description, color}: Values) => {
      const {error} = await $relayManagement
        .forUrl(url)
        .editRole(id, label, description, color, role.order())

      if (error) {
        pushToast({theme: "error", message: error})
      } else {
        // Pull the relay's freshly-signed role event rather than waiting for the subscription.
        await $relayRoles.forceLoad(makeRelayRoleKey(url, id))

        pushToast({message: "Role updated!"})
        back()
      }
    },
  )
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Edit Role</ModalTitle>
      <ModalSubtitle>in <RelayLabel {url} class="text-primary" /></ModalSubtitle>
    </ModalHeader>
    <RoleForm loading={$loading} {onSubmit} {initialValues} />
  </ModalBody>
</Modal>
