<script lang="ts">
  import {Thread} from "@welshman/domain"
  import {
    fromEvent,
    hasFailedUpload,
    isUploading,
    submitOnModEnter,
    toEvent,
    type Draft,
  } from "@lib/editor"
  import {isMobile} from "@lib/html"
  import Paperclip from "@assets/icons/paperclip-2.svg?dataurl"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Field from "@lib/components/Field.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import ThreadSuggestions from "@app/components/ThreadSuggestions.svelte"
  import {writer} from "@app/core/domain"
  import {DraftKey} from "@app/tools/drafts"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {displayRoom} from "@app/areas/spaces/rooms"
  import PublishButton from "@app/components/PublishButton.svelte"
  import {pushToast} from "@app/navigation/toast"
  import {PublishBuilder} from "@app/tools/publish"
  import {trackSubmit} from "@app/components/flows/submit"

  type Values = {
    content?: Draft
    title?: string
    h?: string
  }

  type Props = {
    url: string
    h?: string
    shareToChat?: boolean
    initialValues?: Pick<Values, "title" | "h"> & {content?: string}
  }

  const {url, h, shareToChat = false, initialValues}: Props = $props()
  const draftKey = new DraftKey<Values>(`thread:${url}:${h ?? ""}`)
  const draft = draftKey.get()
  const room = h ?? initialValues?.h ?? draft?.h ?? ""

  const composer = makeComposer({
    url,
    draft: initialValues?.content
      ? fromEvent({content: initialValues.content, tags: []})
      : draft?.content,
  })

  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const back = () => history.back()

  const selectFiles = () => view?.pickFiles()

  const {loading, submit} = trackSubmit(
    () => "Failed to create your thread.",
    async (scheduleAt?: number) => {
      if (uploading || failed) {
        return
      }

      if (!title) {
        return pushToast({
          theme: "error",
          message: "Please provide a title for your thread.",
        })
      }

      const {content, tags} = toEvent(resolveMentions(composer.getDraft()))

      if (!content) {
        return pushToast({
          theme: "error",
          message: "Please provide a message for your thread.",
        })
      }

      const eventWriter = writer(Thread)
        .setContent(content)
        .setTitle(title)
        .addTags(...tags)

      const publication = await new PublishBuilder(eventWriter)
        .schedule(scheduleAt)
        .toSpace(url)
        .toRoom(room)
        .shareToChat(shareToChat)
        .publish()
      const error = await publication.getFatalError()

      if (error) {
        return pushToast({theme: "error", message: error})
      }

      draftKey.clear()
      history.back()
    },
  )

  let title = $state(initialValues?.title ?? draft?.title ?? "")
  let view: Composer | undefined = $state()

  $effect(() => {
    const {text, entities, attachments} = $composer

    draftKey.update({title, content: {text, entities, attachments}, h: room})
  })
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Create a Thread</ModalTitle>
      <ModalSubtitle>
        Share a link, or start a discussion in {room ? displayRoom(url, room) : "General"}.
      </ModalSubtitle>
    </ModalHeader>
    <div class="flex flex-col gap-8 relative">
      <Field>
        {#snippet label()}
          <p>Title*</p>
        {/snippet}
        {#snippet input()}
          <label class="input flex w-full items-center gap-2">
            <!-- svelte-ignore a11y_autofocus -->
            <input
              autofocus={!isMobile}
              bind:value={title}
              class="grow"
              type="text"
              placeholder="What is this thread about?" />
          </label>
        {/snippet}
      </Field>
      <Field>
        {#snippet label()}
          <p>Message*</p>
        {/snippet}
        {#snippet input()}
          <div class="note-editor">
            <Composer
              bind:this={view}
              {composer}
              {url}
              class="composer-note"
              placeholder="What's on your mind?"
              submitKeys={submitOnModEnter(submit)} />
          </div>
        {/snippet}
      </Field>
      <Button
        data-tip="Add an image"
        class="tip tip-left absolute bottom-1 right-2"
        onclick={selectFiles}
        disabled={$loading}>
        {#if uploading}
          <Spinner size="xs" />
        {:else}
          <Icon icon={Paperclip} size={3} />
        {/if}
      </Button>
    </div>
    <ThreadSuggestions {url} query={`${title}\n${$composer.text}`} />
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back} disabled={$loading}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <PublishButton onPublish={submit} disabled={uploading || failed || $loading}>
      <Spinner loading={$loading}>Create Thread</Spinner>
    </PublishButton>
  </ModalFooter>
</Modal>
