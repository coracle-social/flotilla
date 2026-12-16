<script lang="ts">
  import {append} from "@welshman/lib"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import {preventDefault} from "@lib/html"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Field from "@lib/components/Field.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import ToggleInput from "@lib/components/ToggleInput.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import ConversationTitle from "@app/components/ConversationTitle.svelte"
  import ProfileCircle from "@app/components/ProfileCircle.svelte"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import {HIDE_NOSTR} from "@app/core/env"
  import {updateSettings, userSettingsValues} from "@app/core/settings"
  import {unmuteConversation, userNotificationSettings} from "@app/tools/alerts/preferences"
  import * as pages from "@app/navigation/pages"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  const {dm_accept_rules, min_dm_pow, min_dm_wot} = userSettingsValues.get()

  const back = () => history.back()

  const unmute = (id: string) => () => {
    unmuted = append(id, unmuted)
  }

  const {loading, submit: save} = trackSubmit(
    () => "Failed to save your message settings.",
    async () => {
      const values = {
        dm_accept_rules: $state.snapshot(rules),
        min_dm_pow: minPow,
        min_dm_wot: minWot,
      }
      const publication = await updateSettings(() => values, ...unmuted.map(unmuteConversation))
      const error = await publication?.getFatalError()

      if (error) {
        pushToast({theme: "error", message: `Your changes weren't saved: ${error}`})
      } else {
        back()
      }
    },
  )

  const rules = $state({...dm_accept_rules})
  let minPow = $state(min_dm_pow)
  let minWot = $state(min_dm_wot)
  let unmuted = $state<string[]>([])

  const mutedIds = $derived(
    ($userNotificationSettings.messages.muted ?? []).filter(id => !unmuted.includes(id)),
  )
</script>

<Modal tag="form" onsubmit={preventDefault(save)}>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Message settings</ModalTitle>
      <ModalSubtitle>Choose whose messages show up under "Conversations"</ModalSubtitle>
    </ModalHeader>
    <FieldInline>
      {#snippet label()}
        <p>People I've replied to</p>
      {/snippet}
      {#snippet input()}
        <ToggleInput bind:checked={rules.replied} />
      {/snippet}
    </FieldInline>
    <FieldInline>
      {#snippet label()}
        <p>People I follow</p>
      {/snippet}
      {#snippet input()}
        <ToggleInput bind:checked={rules.follows} />
      {/snippet}
    </FieldInline>
    <FieldInline>
      {#snippet label()}
        <p>Members of my spaces</p>
      {/snippet}
      {#snippet input()}
        <ToggleInput bind:checked={rules.members} />
      {/snippet}
    </FieldInline>
    <div class="flex flex-col gap-2">
      <FieldInline>
        {#snippet label()}
          <p>Web of trust</p>
        {/snippet}
        {#snippet input()}
          <ToggleInput bind:checked={rules.wot} />
        {/snippet}
        {#snippet info()}
          <p>
            People followed by at least {minWot}
            {minWot === 1 ? "person" : "people"} you follow.
          </p>
        {/snippet}
      </FieldInline>
      {#if rules.wot}
        <input
          class="range w-full"
          type="range"
          min="1"
          max="10"
          step="1"
          aria-label="Web of trust threshold"
          bind:value={minWot} />
      {/if}
    </div>
    {#if !HIDE_NOSTR}
      <div class="flex flex-col gap-2">
        <FieldInline>
          {#snippet label()}
            <p>Proof of work</p>
          {/snippet}
          {#snippet input()}
            <ToggleInput bind:checked={rules.pow} />
          {/snippet}
          {#snippet info()}
            <p>
              Messages whose sender spent at least {minPow} bits of proof of work on them.
            </p>
          {/snippet}
        </FieldInline>
        {#if rules.pow}
          <input
            class="range w-full"
            type="range"
            min="1"
            max="32"
            step="1"
            aria-label="Proof of work threshold"
            bind:value={minPow} />
        {/if}
      </div>
    {/if}
    <Field>
      {#snippet label()}
        <p>Muted conversations</p>
      {/snippet}
      {#snippet input()}
        <div class="flex flex-col gap-2">
          {#each mutedIds as id (id)}
            {@const pubkeys = pages.conversation.decode({chat: id}).pubkeys}
            <div class="flex items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-2">
                {#if pubkeys.length > 1}
                  <ProfileCircles {pubkeys} size={5} />
                {:else}
                  <ProfileCircle pubkey={pubkeys[0]} size={5} />
                {/if}
                <p class="truncate">
                  <ConversationTitle {pubkeys} />
                </p>
              </div>
              <Button class="button button-neutral button-xs shrink-0" onclick={unmute(id)}>
                Unmute
              </Button>
            </div>
          {:else}
            <p class="text-sm text-content-muted">You haven't muted any conversations.</p>
          {/each}
        </div>
      {/snippet}
      {#snippet info()}
        <p>A muted conversation stays in its tab, but doesn't notify you or show unread dots.</p>
      {/snippet}
    </Field>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button type="submit" class="button button-primary" disabled={$loading}>
      <Spinner loading={$loading}>Save</Spinner>
    </Button>
  </ModalFooter>
</Modal>
