<script lang="ts">
  import {now} from "@welshman/lib"
  import {toMsats} from "@welshman/util"
  import {ZapGoal} from "@welshman/domain"
  import {hasFailedUpload, isUploading, submitOnModEnter, toEvent, type Draft} from "@lib/editor"
  import {isMobile} from "@lib/html"
  import Paperclip from "@assets/icons/paperclip-2.svg?dataurl"
  import Bolt from "@assets/icons/bolt.svg?dataurl"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Field from "@lib/components/Field.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import DateTimeInput from "@lib/components/DateTimeInput.svelte"
  import ImagesInput from "@lib/components/ImagesInput.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import {writer} from "@app/core/domain"
  import {pushToast} from "@app/navigation/toast"
  import PublishButton from "@app/components/PublishButton.svelte"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {DraftKey} from "@app/tools/drafts"
  import {compressFileForUpload, uploadFile} from "@app/tools/uploads"
  import {PublishBuilder} from "@app/tools/publish"
  import {trackSubmit} from "@app/components/flows/submit"

  type Values = {
    title: string
    content: Draft
    amount: number
    images: (string | File)[]
    closedAt?: number
  }

  type Props = {
    url: string
    h?: string
    shareToChat?: boolean
  }

  const {url, h, shareToChat = false}: Props = $props()

  const draftKey = new DraftKey<Values>(`goal:${url}:${h ?? ""}`)

  const initialValues = draftKey.get()

  const composer = makeComposer({url, draft: initialValues?.content})

  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const back = () => history.back()

  const selectFiles = () => view?.pickFiles()

  const {loading, submit} = trackSubmit(
    () => "Failed to create your funding goal.",
    async (scheduleAt?: number) => {
      if (uploading || failed) {
        return
      }

      if (!title) {
        return pushToast({
          theme: "error",
          message: "Please provide a title for your funding goal.",
        })
      }

      const {content, tags} = toEvent(resolveMentions(composer.getDraft()))

      if (!content) {
        return pushToast({
          theme: "error",
          message: "Please provide details about your funding goal.",
        })
      }

      if (closedAt && closedAt < now()) {
        return pushToast({
          theme: "error",
          message: "Please choose a deadline in the future.",
        })
      }

      const [image] = images

      let imageUrl = typeof image === "string" ? image : undefined

      if (image instanceof File) {
        const {result, error} = await uploadFile(await compressFileForUpload(image), {url})

        if (error) {
          return pushToast({theme: "error", message: `Failed to upload ${image.name}`})
        }

        imageUrl = result?.url
      }

      const eventWriter = writer(ZapGoal)
        .setTitle(title)
        .setSummary(content)
        .setAmount(toMsats(amount))
        .setUrls([url])
        .addTags(...tags)

      if (imageUrl) {
        eventWriter.setImage(imageUrl)
      }

      if (closedAt) {
        eventWriter.setClosedAt(closedAt)
      }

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

      draftKey.clear()
      history.back()
    },
  )

  let title = $state(initialValues?.title ?? "")
  let amount = $state(initialValues?.amount ?? 1000)
  let images = $state(initialValues?.images ?? [])
  let closedAt: number | undefined = $state(initialValues?.closedAt)
  let view: Composer | undefined = $state()

  $effect(() => {
    const {text, entities, attachments} = $composer

    draftKey.update({title, content: {text, entities, attachments}, amount, images, closedAt})
  })
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Create a Funding Goal</ModalTitle>
      <ModalSubtitle>Request contributions for your fundraiser.</ModalSubtitle>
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
              placeholder="What do funds go towards?" />
          </label>
        {/snippet}
      </Field>
      <div class="relative">
        <Field>
          {#snippet label()}
            <p>Details*</p>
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
      <div class="flex flex-col gap-3">
        <FieldInline>
          {#snippet label()}
            Goal Amount (sats)*
          {/snippet}
          {#snippet input()}
            <div class="flex grow justify-end">
              <label class="input flex w-auto items-center gap-2">
                <Icon icon={Bolt} />
                <input bind:value={amount} type="number" class="w-28 grow" />
                <p class="shrink-0 opacity-50">sats</p>
              </label>
            </div>
          {/snippet}
        </FieldInline>
        <input
          class="range w-full"
          type="range"
          min="1000"
          max="100000"
          step="1000"
          bind:value={amount} />
      </div>
      <Field>
        {#snippet label()}
          <p>Deadline (optional)</p>
        {/snippet}
        {#snippet input()}
          <DateTimeInput bind:value={closedAt} />
        {/snippet}
        {#snippet info()}
          Contributions made after this date won't count toward the goal.
        {/snippet}
      </Field>
      <Field>
        {#snippet label()}
          <p>Cover image (optional)</p>
        {/snippet}
        {#snippet input()}
          <ImagesInput bind:value={images} multiple={false} />
        {/snippet}
      </Field>
    </div>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back} disabled={$loading}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <PublishButton onPublish={submit} disabled={uploading || failed || $loading}>
      <Spinner loading={$loading}>Create Goal</Spinner>
    </PublishButton>
  </ModalFooter>
</Modal>
