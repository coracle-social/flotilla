<script module lang="ts">
  import {synced} from "@welshman/store"
  import {isBlocked} from "@lib/push/permission"
  import {kv} from "@app/core/storage"

  const dmNotificationsPrompted = synced({
    key: "dmNotificationsPrompted",
    defaultValue: false,
    storage: kv,
  })
</script>

<script lang="ts">
  import {onDestroy, onMount} from "svelte"
  import ConversationNotificationsPrompt from "@app/components/ConversationNotificationsPrompt.svelte"
  import Chat from "@app/components/Conversation.svelte"
  import * as pages from "@app/navigation/pages"
  import {pushModal} from "@app/navigation/dialogs"
  import {alertSettings} from "@app/tools/alerts/settings"
  import {userNotificationSettings} from "@app/tools/alerts/preferences"
  import {checkPushPermission} from "@app/tools/push/push"
  import type {PageProps} from "./$types"

  const {params}: PageProps = $props()

  const pubkeys = pages.getConversationPubkeys(pages.conversation.decode(params).pubkeys)

  let destroyed = false

  onMount(async () => {
    await Promise.all([dmNotificationsPrompted.ready, alertSettings.ready])

    const {push} = alertSettings.get()
    const messages = userNotificationSettings.get().messages.level === "all"

    if (!$dmNotificationsPrompted && !(push && messages)) {
      const permission = await checkPushPermission()

      if (!destroyed) {
        dmNotificationsPrompted.set(true)

        // A permission that was already refused can't be asked for again, so there's nothing to offer.
        if (!isBlocked(permission)) {
          pushModal(ConversationNotificationsPrompt)
        }
      }
    }
  })

  onDestroy(() => {
    destroyed = true
  })
</script>

<Chat {pubkeys} />
