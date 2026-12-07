<script lang="ts">
  import {publish} from "@welshman/app"
  import Check from "@assets/icons/check.svg?dataurl"
  import Bell from "@assets/icons/bell.svg?dataurl"
  import BellOff from "@assets/icons/bell-off.svg?dataurl"
  import Mailbox from "@assets/icons/mailbox.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import RelayList from "@app/components/RelayList.svelte"
  import {user} from "@app/core/user"
  import {messagingRelayLists} from "@app/core/plugins"
  import {HIDE_NOSTR} from "@app/core/env"
  import {pushModal} from "@app/navigation/dialogs"
  import {setChecked} from "@app/tools/checked"
  import {setMessageNotifications, userNotificationSettings} from "@app/tools/alerts/preferences"
  import {pushToast} from "@app/navigation/toast"

  type Props = {
    onClick: () => void
  }

  const {onClick}: Props = $props()

  const markAsRead = () => setChecked("/chat/*")

  const isAlerting = $derived($userNotificationSettings.messages.level === "all")

  const showError = () =>
    pushToast({theme: "error", message: "Failed to change your message alerts."})

  // The label follows the change at once, and a relay failure is reported afterwards.
  const toggleAlerts = async () => {
    try {
      const publication = await setMessageNotifications(isAlerting ? "off" : "all")

      publication?.settled().then(({state}) => {
        if (state.stage === "failed") {
          showError()
        }
      })
    } catch (error) {
      console.error(error)
      showError()
    }
  }

  const showRelays = () =>
    pushModal(RelayList, {
      title: "Messaging Relays",
      subtitle:
        "Where you send and receive direct messages. Be sure to select relays that will accept your messages and messages from people you'd like to be in contact with.",
      relays: $messagingRelayLists.urls($user.pubkey).$,
      addRelay: (url: string) => $messagingRelayLists.addUrl(url).then(publish),
      removeRelay: (url: string) => $messagingRelayLists.removeUrl(url).then(publish),
    })
</script>

<ul class="menu whitespace-nowrap rounded-2xl bg-surface p-2" onclickcapture={onClick}>
  <li>
    <Button onclick={markAsRead}>
      <Icon size={4} icon={Check} />
      Mark all read
    </Button>
  </li>
  <li>
    <Button onclick={toggleAlerts}>
      {#if isAlerting}
        <Icon size={4} icon={BellOff} />
        Disable alerts
      {:else}
        <Icon size={4} icon={Bell} />
        Enable alerts
      {/if}
    </Button>
  </li>
  {#if !HIDE_NOSTR}
    <li>
      <Button onclick={showRelays}>
        <Icon size={4} icon={Mailbox} />
        Manage Relays
      </Button>
    </li>
  {/if}
</ul>
