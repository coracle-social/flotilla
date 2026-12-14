<script lang="ts">
  import type {Snippet} from "svelte"
  import cx from "classnames"
  import {removeUndefined, randomId, uniq, toggle, without} from "@welshman/lib"
  import {tagValues, topicTags} from "@welshman/util"
  import {Classified} from "@welshman/domain"
  import {hasFailedUpload, isUploading, submitOnModEnter, toEvent, type Draft} from "@lib/editor"
  import {isMobile} from "@lib/html"
  import {normalizeTopic} from "@lib/util"
  import {SUGGESTED_TOPICS} from "@app/areas/spaces/classifieds"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Field from "@lib/components/Field.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ImagesInput from "@lib/components/ImagesInput.svelte"
  import CurrencyInput from "@app/components/CurrencyInput.svelte"
  import TopicMultiSelect from "@app/components/TopicMultiSelect.svelte"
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
    d: string
    title: string
    content: Draft
    price: number
    currency: string
    images: (string | File)[]
    status: string
    topics: string[]
  }

  type Props = {
    url: string
    h?: string
    shareToChat?: boolean
    header: Snippet
    initialValues?: Values
  }

  let {url, h, shareToChat = false, header, initialValues}: Props = $props()

  // An edit starts from the event, and saving it as a draft would carry it into the next create.
  const editing = Boolean(initialValues)
  const draftKey = editing ? undefined : new DraftKey<Values>(`classified:${url}:${h ?? ""}`)

  if (draftKey) {
    initialValues = draftKey.get()
  }

  const composer = makeComposer({url, draft: initialValues?.content})

  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const back = () => history.back()

  const {loading, submit} = trackSubmit(
    () => "Failed to publish your listing.",
    async (scheduleAt?: number) => {
      if (uploading || failed) {
        return
      }

      if (!title) {
        return pushToast({
          theme: "error",
          message: "Please provide a title for your listing.",
        })
      }

      const {content, tags} = toEvent(resolveMentions(composer.getDraft()))
      const contentTopics = tagValues(topicTags("t"), tags)

      if (!content) {
        return pushToast({
          theme: "error",
          message: "Please provide a description for your listing.",
        })
      }

      const imageUrls: string[] = []

      for (const image of images) {
        if (typeof image === "string") {
          imageUrls.push(image)
        } else {
          const {result, error} = await uploadFile(await compressFileForUpload(image), {url})

          if (error) {
            return pushToast({
              theme: "error",
              message: `Failed to upload file ${image.name}`,
            })
          }

          if (result) {
            imageUrls.push(result.url)
          }
        }
      }

      const eventWriter = writer(Classified)
        .setIdentifier(d)
        .setContent(content)
        .setTitle(title)
        .setSummary(content)
        .setPrice(price, currency)
        .setStatus(status)
        .setTopics(without(contentTopics, topics))
        .setImages(imageUrls)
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
    },
  )

  const d = $state(initialValues?.d ?? randomId())
  let title = $state(initialValues?.title ?? "")
  let status = $state(initialValues?.status ?? "active")
  let price = $state(initialValues?.price ?? 0)
  let currency = $state(initialValues?.currency ?? "SAT")
  let images = $state(initialValues?.images ?? [])
  let topics = $state(uniq(removeUndefined(initialValues?.topics?.map(normalizeTopic) ?? [])))

  const toggleTopic = (topic: string) => () => {
    topics = toggle(topic, topics)
  }

  $effect(() => {
    const {text, entities, attachments} = $composer

    draftKey?.set({
      d,
      title,
      status,
      price,
      currency,
      images,
      topics,
      content: {text, entities, attachments},
    })
  })
</script>

<Modal>
  <ModalBody>
    {@render header?.()}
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
              placeholder="What is this listing for?" />
          </label>
        {/snippet}
      </Field>
      <Field>
        {#snippet label()}
          <p>Description*</p>
        {/snippet}
        {#snippet input()}
          <div class="note-editor">
            <Composer
              {composer}
              {url}
              class="composer-note"
              submitKeys={submitOnModEnter(submit)} />
          </div>
        {/snippet}
      </Field>
      <Field>
        {#snippet label()}
          <p>Category</p>
        {/snippet}
        {#snippet input()}
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap gap-2">
              {#each SUGGESTED_TOPICS as topic (topic)}
                <button
                  type="button"
                  class={cx(
                    "button button-xs rounded-full",
                    topics.includes(topic) ? "button-primary" : "button-neutral",
                  )}
                  onclick={toggleTopic(topic)}>
                  #{topic}
                </button>
              {/each}
            </div>
            <TopicMultiSelect bind:value={topics} />
          </div>
        {/snippet}
      </Field>
      <Field>
        {#snippet label()}
          <p>Price*</p>
        {/snippet}
        {#snippet input()}
          <div class="grid grid-cols-2 gap-2">
            <label class="input flex w-full items-center gap-2">
              <input bind:value={price} class="grow w-32" type="number" />
            </label>
            <CurrencyInput bind:value={currency} />
          </div>
        {/snippet}
      </Field>
      {#if editing}
        <Field>
          {#snippet label()}
            <p>Status*</p>
          {/snippet}
          {#snippet input()}
            <select class="select input w-full" bind:value={status}>
              <option value="active">Active</option>
              <option value="sold">Sold</option>
            </select>
          {/snippet}
        </Field>
      {/if}
      <Field>
        {#snippet label()}
          <p>Images (optional)</p>
        {/snippet}
        {#snippet input()}
          <ImagesInput bind:value={images} />
        {/snippet}
      </Field>
    </div>
  </ModalBody>
  <ModalFooter>
    <Button onclick={back} disabled={$loading} class="button button-link">
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <PublishButton onPublish={submit} disabled={uploading || failed || $loading}>
      <Spinner loading={$loading}>Save Listing</Spinner>
    </PublishButton>
  </ModalFooter>
</Modal>
