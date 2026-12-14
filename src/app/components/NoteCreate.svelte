<script lang="ts">
  import {Note} from "@welshman/domain"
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
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import {writer} from "@app/core/domain"
  import {DraftKey} from "@app/tools/drafts"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {pushToast} from "@app/navigation/toast"
  import {openEventNote} from "@app/navigation/overlays"
  import PublishButton from "@app/components/PublishButton.svelte"
  import {PublishBuilder} from "@app/tools/publish"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    initialValues?: {content: string}
  }

  const {initialValues}: Props = $props()

  const draftKey = new DraftKey<Draft>("note")

  const composer = makeComposer({
    draft: initialValues ? fromEvent({content: initialValues.content, tags: []}) : draftKey.get(),
  })

  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const back = () => history.back()

  const selectFiles = () => view?.pickFiles()

  const {loading, submit} = trackSubmit(
    () => "Failed to post.",
    async (scheduleAt?: number) => {
      if (uploading || failed) {
        return
      }

      const {content, tags} = toEvent(resolveMentions(composer.getDraft()))

      if (!content) {
        return pushToast({theme: "error", message: "Please write something first."})
      }

      const eventWriter = writer(Note)
        .setContent(content)
        .addTags(...tags)

      const publication = await new PublishBuilder(eventWriter).schedule(scheduleAt).publish()
      const error = await publication.getFatalError()

      if (error) {
        return pushToast({theme: "error", message: error})
      }

      draftKey.clear()
      history.back()
      pushToast({
        message: scheduleAt
          ? `Your post is scheduled for ${new Date(scheduleAt * 1000).toLocaleString([], {dateStyle: "medium", timeStyle: "short"})}.`
          : "Your post has been published!",
        action: {message: "View it", onclick: () => openEventNote({event: publication.event})},
      })
    },
  )

  let view: Composer | undefined = $state()

  $effect(() => {
    const {text, entities, attachments} = $composer

    draftKey.set({text, entities, attachments})
  })
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Create a Public Post</ModalTitle>
      <ModalSubtitle>Broadcast to the wider network.</ModalSubtitle>
    </ModalHeader>
    <div class="relative">
      <div class="note-editor">
        <Composer
          bind:this={view}
          {composer}
          class="composer-note"
          placeholder="What's on your mind?"
          autofocus={!isMobile}
          submitKeys={submitOnModEnter(submit)} />
      </div>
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
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back} disabled={$loading}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <PublishButton
      onPublish={submit}
      disabled={uploading || failed || $loading || !$composer.text.trim()}>
      <Spinner loading={$loading}>Post</Spinner>
    </PublishButton>
  </ModalFooter>
</Modal>
