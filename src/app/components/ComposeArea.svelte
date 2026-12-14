<script module lang="ts">
  import type {TrustedEvent, EventContent} from "@welshman/util"

  export type ComposeValues = EventContent & {
    scheduleAt?: number
    parent?: TrustedEvent
    share?: TrustedEvent
    edit?: TrustedEvent
  }
</script>

<script lang="ts">
  import type {ComponentProps} from "svelte"
  import {page} from "$app/stores"
  import {ifLet} from "@welshman/lib"
  import type {Maybe} from "@welshman/lib"
  import Compose from "@app/components/Compose.svelte"
  import ComposeEdit from "@app/components/ComposeEdit.svelte"
  import ComposeParent from "@app/components/ComposeParent.svelte"
  import {pendingShare, type Share} from "@app/tools/share"

  type Props = Pick<
    ComponentProps<typeof Compose>,
    "url" | "h" | "draftKey" | "encryptFiles" | "disabled" | "emptyAction" | "canSchedule"
  > & {
    messages: TrustedEvent[]
    canEdit: (event: TrustedEvent) => boolean
    onSubmit: (values: ComposeValues) => Promise<void>
  }

  const {messages, canEdit, onSubmit, canSchedule = true, ...props}: Props = $props()

  export const reply = (event: TrustedEvent) => {
    parent = event
    compose?.focus()
  }

  export const edit = (event: TrustedEvent) => {
    clearParent()
    clearShare()
    eventToEdit = event
  }

  const clearParent = () => {
    parent = undefined
  }

  const clearShare = () => {
    share = undefined
  }

  const clearEventToEdit = () => {
    eventToEdit = undefined
  }

  const clear = () => {
    clearParent()
    clearShare()
    clearEventToEdit()
  }

  const onEditPrevious = () => ifLet(messages.find(canEdit), edit)

  const submit = async ({content, tags, scheduleAt}: ComposeValues) => {
    if (content || sharedEvent) {
      const values = {content, tags, scheduleAt, parent, share: sharedEvent, edit: eventToEdit}

      // The schedule dialog stays open when it fails, so the reply or edit stays for another try.
      if (scheduleAt) {
        await onSubmit(values)
        clear()
      } else {
        clear()
        await onSubmit(values)
      }
    }
  }

  let compose: Compose | undefined = $state()
  let parent: Maybe<TrustedEvent> = $state()
  let share: Maybe<Share> = $state()
  let eventToEdit: Maybe<TrustedEvent> = $state()

  const sharedEvent = $derived(share?.type === "event" ? share.value : undefined)

  // The message being edited seeds the composer, so a share waits until the edit is done.
  const initialValues = $derived(eventToEdit ? undefined : share)

  // Only the conversation a share was sent to takes it, including the one already on screen.
  $effect(() => {
    if ($pendingShare?.path === $page.url.pathname) {
      share = $pendingShare.share
      pendingShare.set(undefined)
    }
  })
</script>

<div class="flex flex-col gap-px">
  {#if parent}
    <ComposeParent event={parent} clear={clearParent} verb="Replying to" />
  {/if}
  {#if sharedEvent}
    <ComposeParent event={sharedEvent} clear={clearShare} verb="Sharing" />
  {/if}
  {#if eventToEdit}
    <ComposeEdit clear={clearEventToEdit} />
  {/if}
</div>
{#key eventToEdit ?? share}
  <Compose
    {...props}
    {initialValues}
    edit={eventToEdit}
    {canSchedule}
    onEscape={clear}
    {onEditPrevious}
    onUnchangedEdit={clearEventToEdit}
    onSubmit={submit}
    bind:this={compose} />
{/key}
