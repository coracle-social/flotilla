<script lang="ts">
  import {publish} from "@welshman/app"
  import Check from "@assets/icons/check.svg?dataurl"
  import Bell from "@assets/icons/bell.svg?dataurl"
  import BellOff from "@assets/icons/bell-off.svg?dataurl"
  import Mailbox from "@assets/icons/mailbox.svg?dataurl"
  import Settings from "@assets/icons/settings.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import RelayList from "@app/components/RelayList.svelte"
  import MessagesSettings from "@app/components/MessagesSettings.svelte"
  import {user} from "@app/core/user"
  import {messagingRelayLists} from "@app/core/plugins"
  import {HIDE_NOSTR} from "@app/core/env"
  import {updateSettings} from "@app/core/settings"
  import type {MessageNotificationLevel} from "@app/core/settings"
  import {pushModal} from "@app/navigation/dialogs"
  import {setChecked} from "@app/tools/checked"
  import {setMessageNotifications, userNotificationSettings} from "@app/tools/alerts/preferences"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    onClick: () => void
  }

  const {onClick}: Props = $props()

  const markAsRead = () => {
    onClick()
    setChecked("/chat/*")
  }

  // The menu stays open on the level asked for until the settings hold it, and a relay failure is reported afterwards.
  const {loading, submit: toggleAlerts} = trackSubmit(
    () => "Failed to change your message alerts.",
    async () => {
      requestedLevel = isAlerting ? "off" : "all"

      try {
        const publication = await updateSettings(setMessageNotifications(requestedLevel))

        publication?.settled().then(({state}) => {
          if (state.stage === "failed") {
            pushToast({theme: "error", message: "Failed to change your message alerts."})
          }
        })
      } finally {
        requestedLevel = undefined
        onClick()
      }
    },
  )

  const showSettings = () => {
    onClick()
    pushModal(MessagesSettings)
  }

  const showRelays = () => {
    onClick()
    pushModal(RelayList, {
      title: "Messaging Relays",
      subtitle:
        "Where you send and receive direct messages. Be sure to select relays that will accept your messages and messages from people you'd like to be in contact with.",
      relays: $messagingRelayLists.urls($user.pubkey).$,
      addRelay: (url: string) => $messagingRelayLists.addUrl(url).then(publish),
      removeRelay: (url: string) => $messagingRelayLists.removeUrl(url).then(publish),
    })
  }

  let requestedLevel = $state<MessageNotificationLevel>()

  const isAlerting = $derived(
    (requestedLevel ?? $userNotificationSettings.messages.level) === "all",
  )
</script>

<ul class="menu whitespace-nowrap rounded-2xl bg-surface p-2">
  <li>
    <Button onclick={markAsRead}>
      <Icon size={4} icon={Check} />
      Mark all read
    </Button>
  </li>
  <li>
    <Button disabled={$loading} onclick={toggleAlerts}>
      {#if $loading}
        <Spinner size="xs" />
      {:else if isAlerting}
        <Icon size={4} icon={BellOff} />
      {:else}
        <Icon size={4} icon={Bell} />
      {/if}
      {#if isAlerting}
        Disable alerts
      {:else}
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
  <li>
    <Button onclick={showSettings}>
      <Icon size={4} icon={Settings} />
      Settings
    </Button>
  </li>
</ul>
