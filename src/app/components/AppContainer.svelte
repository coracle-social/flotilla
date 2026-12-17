<script lang="ts">
  import type {Snippet} from "svelte"
  import {page} from "$app/stores"
  import Dialog from "@lib/components/Dialog.svelte"
  import {isLiveCall} from "@lib/calls"
  import Landing from "@app/components/Landing.svelte"
  import Toast from "@app/components/Toast.svelte"
  import CallBanner from "@app/components/CallBanner.svelte"
  import CallNotices from "@app/components/CallNotices.svelte"
  import ReadAloudBanner from "@app/components/ReadAloudBanner.svelte"
  import PrimaryNav from "@app/components/PrimaryNav.svelte"
  import DirectCallAudio from "@app/components/DirectCallAudio.svelte"
  import DirectCallBanner from "@app/components/DirectCallBanner.svelte"
  import {minimizedDirectCallId} from "@app/components/DirectCallScreen.svelte"
  import {app} from "@app/core/app"
  import {getModal} from "@app/navigation/dialogs"
  import {navigate} from "@app/navigation/navigate"
  import * as pages from "@app/navigation/pages"
  import {directCallState} from "@app/tools/calls"

  type Props = {
    children: Snippet
  }

  const {children}: Props = $props()

  const blockingModal = $derived.by(() => {
    const modal = getModal()

    return Boolean(modal && !modal.options.drawer)
  })

  const directCall = $derived(isLiveCall($directCallState) ? $directCallState : undefined)
  const directCallConversationId = $derived(
    directCall ? pages.makeConversationId(directCall.members) : undefined,
  )
  // A call shows over its own conversation, so the banner is for every other page
  const isDirectCallShown = $derived(
    Boolean(directCall) &&
      $page.params.chat === directCallConversationId &&
      directCall?.id !== $minimizedDirectCallId,
  )

  const openDirectCall = () => {
    minimizedDirectCallId.set(undefined)

    if (directCall && $page.params.chat !== directCallConversationId) {
      void navigate(pages.conversation.path({pubkeys: directCall.members}))
    }
  }
</script>

<div class="flex h-dvh flex-col overflow-hidden" inert={blockingModal}>
  <div class="relative flex min-h-0 flex-1 overflow-hidden">
    {#if $app.user?.pubkey}
      <PrimaryNav>
        {@render children?.()}
      </PrimaryNav>
    {:else if !getModal()}
      <Dialog noEscape children={{component: Landing, props: {}}} />
    {/if}
  </div>
  {#if directCall && !isDirectCallShown}
    <DirectCallBanner onOpen={openDirectCall} />
  {/if}
  <CallBanner />
  <CallNotices />
  <ReadAloudBanner />
  <!-- The mobile nav is fixed over the page, so its footprint is reserved once here. -->
  <div class="h-[calc(var(--saib)+var(--mobile-nav-height))] shrink-0"></div>
</div>
<DirectCallAudio />
<Toast />
