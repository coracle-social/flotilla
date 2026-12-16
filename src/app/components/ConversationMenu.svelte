<script lang="ts">
  import Bell from "@assets/icons/bell.svg?dataurl"
  import BellOff from "@assets/icons/bell-off.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import {updateSettings} from "@app/core/settings"
  import {
    isConversationMuted,
    muteConversation,
    unmuteConversation,
    userNotificationSettings,
  } from "@app/tools/alerts/preferences"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    id: string
    onClick: () => void
  }

  const {id, onClick}: Props = $props()

  // The menu stays open on the state asked for until the settings hold it, and a relay failure is reported afterwards.
  const {loading, submit: toggleMuted} = trackSubmit(
    () => "Failed to change this conversation's alerts.",
    async () => {
      requestedMuted = !isMuted

      try {
        const change = requestedMuted ? muteConversation(id) : unmuteConversation(id)
        const publication = await updateSettings(change)

        publication?.settled().then(({state}) => {
          if (state.stage === "failed") {
            pushToast({theme: "error", message: "Failed to change this conversation's alerts."})
          }
        })
      } finally {
        requestedMuted = undefined
        onClick()
      }
    },
  )

  let requestedMuted = $state<boolean>()

  const isMuted = $derived(requestedMuted ?? isConversationMuted($userNotificationSettings, id))
</script>

<ul class="menu whitespace-nowrap rounded-2xl bg-surface p-2">
  <li>
    <Button disabled={$loading} onclick={toggleMuted}>
      {#if $loading}
        <Spinner size="xs" />
      {:else if isMuted}
        <Icon size={4} icon={Bell} />
      {:else}
        <Icon size={4} icon={BellOff} />
      {/if}
      {#if isMuted}
        Unmute conversation
      {:else}
        Mute conversation
      {/if}
    </Button>
  </li>
</ul>
