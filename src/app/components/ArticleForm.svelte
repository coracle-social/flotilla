<script lang="ts" module>
  import type {Draft} from "@lib/editor"

  export type Values = {
    d: string
    title: string
    summary: string
    image: string
    topics: string[]
    content: Draft
    publishedAt?: number
  }
</script>

<script lang="ts">
  import {onMount} from "svelte"
  import type {Snippet} from "svelte"
  import {goto} from "$app/navigation"
  import {now, randomId, without} from "@welshman/lib"
  import {getAddress, LONG_FORM, makeEvent, prep, tagValues, topicTags} from "@welshman/util"
  import type {TrustedEvent} from "@welshman/util"
  import {Article} from "@welshman/domain"
  import {
    breakMarkdown,
    embedImage,
    formatOnKeys,
    hasFailedUpload,
    highlightMarkdown,
    isUploading,
    readMarkdown,
    submitOnModEnter,
    toEvent,
  } from "@lib/editor"
  import {isMobile} from "@lib/html"
  import DocumentText from "@assets/icons/document-text.svg?dataurl"
  import GallerySend from "@assets/icons/gallery-send.svg?dataurl"
  import CloseCircle from "@assets/icons/close-circle.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Field from "@lib/components/Field.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import PageContent from "@lib/components/PageContent.svelte"
  import SpaceBar from "@app/components/SpaceBar.svelte"
  import TopicMultiSelect from "@app/components/TopicMultiSelect.svelte"
  import ContentMarkdown from "@app/components/ContentMarkdown.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import ArticleToolbar from "@app/components/editor/ArticleToolbar.svelte"
  import {writer} from "@app/core/domain"
  import {user} from "@app/core/user"
  import {DraftKey} from "@app/tools/drafts"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import PublishButton from "@app/components/PublishButton.svelte"
  import * as pages from "@app/navigation/pages"
  import {compressFileForUpload, uploadFile} from "@app/tools/uploads"
  import {pushToast} from "@app/navigation/toast"
  import {openEventNote} from "@app/navigation/overlays"
  import {PublishBuilder} from "@app/tools/publish"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url?: string
    h?: string
    shareToChat?: boolean
    header: Snippet
    initialValues?: Values
  }

  let {url, h, shareToChat = false, header, initialValues}: Props = $props()

  // An edit starts from the event, and saving it as a draft would carry it into the next article.
  const editing = Boolean(initialValues)
  const draftKey = editing ? undefined : new DraftKey<Values>(`article:${url ?? ""}:${h ?? ""}`)

  if (draftKey) {
    initialValues = draftKey.get()
  }

  const coverInputId = randomId()

  const composer = makeComposer({
    url,
    draft: initialValues?.content,
    embed: embedImage,
  })

  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const back = () => (url && !editing ? goto(pages.articles.path({url})) : history.back())

  const getContent = () => toEvent(resolveMentions(composer.getDraft()), readMarkdown)

  const togglePreview = () => {
    preview = preview ? undefined : prep(makeEvent(LONG_FORM, getContent()), user.get().pubkey)
  }

  const clearCover = () => {
    image = ""
  }

  const {loading: uploadingCover, submit: onCoverChange} = trackSubmit(
    () => "Failed to upload your cover image.",
    async (event: Event & {currentTarget: HTMLInputElement}) => {
      const input = event.currentTarget
      const file = input.files?.[0]

      // Clear the input so picking the same file again after removing the cover still fires
      input.value = ""

      if (file) {
        const {result, error} = await uploadFile(await compressFileForUpload(file), {url})

        if (result?.url) {
          image = result.url
        } else {
          pushToast({theme: "error", message: error ?? "Failed to upload your cover image."})
        }
      }
    },
  )

  const {loading, submit} = trackSubmit(
    () => "Failed to publish your article.",
    async (scheduleAt?: number) => {
      if (uploading || failed || $uploadingCover) {
        return
      }

      if (!title) {
        return pushToast({
          theme: "error",
          message: "Please provide a title for your article.",
        })
      }

      const {content, tags} = getContent()
      const contentTopics = tagValues(topicTags("t"), tags)

      if (!content) {
        return pushToast({
          theme: "error",
          message: "Please write something for your article.",
        })
      }

      const eventWriter = writer(Article)
        .setIdentifier(d)
        .setContent(content)
        .setTitle(title)
        .setTopics(without(contentTopics, topics))
        .setPublishedAt(initialValues?.publishedAt ?? now())
        .addTags(...tags)

      if (summary) {
        eventWriter.setSummary(summary)
      }

      if (image) {
        eventWriter.setImage(image)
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

      draftKey?.clear()

      if (editing) {
        history.back()
      } else if (url) {
        goto(pages.article.path({url, address: getAddress(publication.event)}))
      } else {
        history.back()
        pushToast({
          message: "Your article has been published!",
          action: {message: "View it", onclick: () => openEventNote({event: publication.event})},
        })
      }
    },
  )

  let titleInput = $state<HTMLInputElement>()

  // The autofocus attribute is ignored while the button that navigated here still holds focus
  onMount(() => {
    if (!isMobile) {
      titleInput?.focus()
    }
  })

  const d = $state(initialValues?.d ?? randomId())
  let title = $state(initialValues?.title ?? "")
  let summary = $state(initialValues?.summary ?? "")
  let image = $state(initialValues?.image ?? "")
  let topics = $state(initialValues?.topics ?? [])
  let preview: TrustedEvent | undefined = $state()

  $effect(() => {
    const {text, entities, attachments} = $composer

    draftKey?.set({d, title, summary, image, topics, content: {text, entities, attachments}})
  })
</script>

<SpaceBar {back}>
  {#snippet leading()}
    <Icon icon={DocumentText} />
  {/snippet}
  {#snippet title()}
    {@render header()}
  {/snippet}
  {#snippet action()}
    <PublishButton
      onPublish={submit}
      class="button-sm"
      disabled={uploading || failed || $uploadingCover || $loading}>
      <Spinner loading={$loading}>Publish</Spinner>
    </PublishButton>
  {/snippet}
</SpaceBar>

<!-- column flex: justify-center would put the top of a tall page out of scroll reach -->
<PageContent class="items-center">
  <div class="flex w-full max-w-3xl flex-col gap-6">
    <input
      id={coverInputId}
      type="file"
      accept="image/jpeg,image/png,image/webp,image/gif"
      onchange={onCoverChange}
      class="hidden" />
    {#if image}
      <div class="relative">
        <img src={image} alt="Article cover" class="h-56 w-full rounded-2xl object-cover" />
        <Button
          data-tip="Remove cover image"
          aria-label="Remove cover image"
          class="tip tip-left button button-neutral button-sm button-circle absolute right-2 top-2"
          onclick={clearCover}>
          <Icon icon={CloseCircle} />
        </Button>
      </div>
    {:else}
      <label
        for={coverInputId}
        class="flex h-28 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-line text-content-muted transition-colors hover:text-content">
        {#if $uploadingCover}
          <Spinner loading>Uploading cover image...</Spinner>
        {:else}
          <Icon icon={GallerySend} />
          Add a cover image
        {/if}
      </label>
    {/if}
    <div class="flex flex-col gap-2">
      <input
        bind:this={titleInput}
        bind:value={title}
        class="bg-transparent text-3xl font-bold outline-none placeholder:text-content-muted"
        type="text"
        placeholder="Title" />
      <input
        bind:value={summary}
        class="placeholder:text-content-muted bg-transparent text-lg outline-none"
        type="text"
        placeholder="Add a one line teaser for the article list" />
    </div>
    <div class="flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2">
        <ArticleToolbar {composer} disabled={preview !== undefined || $loading} />
        <Button class="button button-ghost button-sm" onclick={togglePreview}>
          {#if preview === undefined}
            Preview
          {:else}
            Edit
          {/if}
        </Button>
      </div>
      {#if preview === undefined}
        <Composer
          {composer}
          {url}
          class="composer-article"
          placeholder="Write your article..."
          render={highlightMarkdown}
          enter={breakMarkdown}
          submitKeys={submitOnModEnter(submit)}
          {@attach formatOnKeys(composer)} />
      {:else}
        <div class="composer composer-article composer-preview">
          <ContentMarkdown event={preview} {url} class="content-markdown--article" />
        </div>
      {/if}
    </div>
    <Field>
      {#snippet label()}
        <p>Topics</p>
      {/snippet}
      {#snippet input()}
        <TopicMultiSelect bind:value={topics} />
      {/snippet}
    </Field>
  </div>
</PageContent>
