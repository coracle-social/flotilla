<script lang="ts">
  import type {Snippet} from "svelte"
  import {randomId} from "@welshman/lib"
  import {TimeEvent} from "@welshman/domain"
  import {hasFailedUpload, isUploading, submitOnModEnter, toEvent, type Draft} from "@lib/editor"
  import GallerySend from "@assets/icons/gallery-send.svg?dataurl"
  import MapPoint from "@assets/icons/map-point.svg?dataurl"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Field from "@lib/components/Field.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import DateTimeInput from "@lib/components/DateTimeInput.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import PublishButton from "@app/components/PublishButton.svelte"
  import {setEventReminders} from "@app/areas/spaces/reminders"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {DraftKey} from "@app/tools/drafts"
  import {pushToast} from "@app/navigation/toast"
  import {writer} from "@app/core/domain"
  import {PublishBuilder} from "@app/tools/publish"
  import {trackSubmit} from "@app/components/flows/submit"

  type Values = {
    d: string
    title: string
    content: Draft
    location: string
    start?: number
    end?: number
  }

  type Props = {
    url: string
    h?: string
    shareToChat?: boolean
    header: Snippet
    initialValues?: Values
    defaultStart?: number
    defaultEnd?: number
  }

  let {
    url,
    h,
    shareToChat = false,
    header,
    initialValues,
    defaultStart,
    defaultEnd,
  }: Props = $props()

  // An edit starts from the event, and saving it as a draft would carry it into the next create.
  const editing = Boolean(initialValues)
  const draftKey = editing ? undefined : new DraftKey<Values>(`calendar:${url}:${h ?? ""}`)

  if (draftKey) {
    initialValues = draftKey.get()
  }

  const composer = makeComposer({url, draft: initialValues?.content})

  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const back = () => history.back()

  const selectFiles = () => view?.pickFiles()

  const {loading, submit} = trackSubmit(
    () => "Failed to save your event.",
    async (scheduleAt?: number) => {
      if (uploading || failed) {
        return
      }

      if (!title) {
        return pushToast({
          theme: "error",
          message: "Please provide a title.",
        })
      }

      if (!start || !end) {
        return pushToast({
          theme: "error",
          message: "Please provide start and end times.",
        })
      }

      if (start >= end) {
        return pushToast({
          theme: "error",
          message: "End time must be later than start time.",
        })
      }

      const {content, tags} = toEvent(resolveMentions(composer.getDraft()))

      const eventWriter = writer(TimeEvent)
        .setIdentifier(d)
        .setTitle(title)
        .setLocation(location)
        .setStart(start)
        .setEnd(end)
        .setContent(content)
        .addTags(...tags)

      const publication = await new PublishBuilder(eventWriter)
        .schedule(scheduleAt)
        .toSpace(url)
        .toRoom(h)
        .shareToChat(shareToChat)
        .publish()
      const error = await publication.getFatalError()

      if (error) {
        return pushToast({theme: "error", message: error})
      }

      draftKey?.clear()
      history.back()
      pushToast({message: "Your event has been saved!"})

      await setEventReminders(url, publication.event, true)
    },
  )

  const d = $state(initialValues?.d ?? randomId())
  let title = $state(initialValues?.title ?? "")
  let location = $state(initialValues?.location ?? "")
  // A day chosen before the form opened is more current than whatever the draft was left on
  let start: number | undefined = $state(defaultStart ?? initialValues?.start)
  let end: number | undefined = $state(defaultEnd ?? initialValues?.end)
  let view: Composer | undefined = $state()

  $effect(() => {
    const {text, entities, attachments} = $composer

    draftKey?.set({d, title, location, start, end, content: {text, entities, attachments}})
  })
</script>

<Modal>
  <ModalBody>
    {@render header()}
    <Field>
      {#snippet label()}
        <p>Title*</p>
      {/snippet}
      {#snippet input()}
        <label class="input flex w-full items-center gap-2">
          <input bind:value={title} class="grow" type="text" />
        </label>
      {/snippet}
    </Field>
    <Field>
      {#snippet label()}
        <p>Summary</p>
      {/snippet}
      {#snippet input()}
        <div class="relative z-feature flex gap-2">
          <div class="input-editor min-w-0 grow">
            <Composer
              bind:this={view}
              {composer}
              {url}
              class="composer-input"
              submitKeys={submitOnModEnter(submit)} />
          </div>
          <Button
            data-tip="Add an image"
            class="button button-neutral button-input tip"
            onclick={selectFiles}
            disabled={$loading}>
            {#if uploading}
              <Spinner size="xs" />
            {:else}
              <Icon icon={GallerySend} />
            {/if}
          </Button>
        </div>
      {/snippet}
    </Field>
    <Field>
      {#snippet label()}
        <p>Date and time*</p>
      {/snippet}
      {#snippet input()}
        <DateTimeInput isRange bind:value={start} bind:end />
      {/snippet}
    </Field>
    <Field>
      {#snippet label()}
        <p>Location (optional)</p>
      {/snippet}
      {#snippet input()}
        <label class="input flex w-full items-center gap-2">
          <Icon icon={MapPoint} />
          <input bind:value={location} class="grow" type="text" />
        </label>
      {/snippet}
    </Field>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back} disabled={$loading}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <PublishButton onPublish={submit} disabled={uploading || failed || $loading}>
      <Spinner loading={uploading || $loading}>Save Event</Spinner>
    </PublishButton>
  </ModalFooter>
</Modal>
