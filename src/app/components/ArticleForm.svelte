<script lang="ts" module>
  export type Values = {
    d: string
    title: string
    summary: string
    image: string
    topics: string[]
    content: string | object
    publishedAt?: number
  }
</script>

<script lang="ts">
  import {onMount} from "svelte"
  import type {Snippet} from "svelte"
  import {writable} from "svelte/store"
  import {goto} from "$app/navigation"
  import type {TextSerializer} from "@tiptap/core"
  import {now, randomId} from "@welshman/lib"
  import {getAddress} from "@welshman/util"
  import {Article} from "@welshman/domain"
  import {isMobile} from "@lib/html"
  import Paperclip from "@assets/icons/paperclip-2.svg?dataurl"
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
  import EditorContent from "@app/components/editor/EditorContent.svelte"
  import {writer} from "@app/core/domain"
  import {DraftKey} from "@app/tools/drafts"
  import {makeEditor} from "@app/components/editor/makeEditor"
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

  const uploading = writable(false)

  const back = () => (url && !editing ? goto(pages.articles.path({url})) : history.back())

  const selectFiles = () => editor.then(ed => ed.commands.selectFiles())

  // Markdown shows a bare url as a link, but an image an edit loaded already sits in markdown's syntax.
  const serializeImage: TextSerializer = ({node, parent, index}) => {
    const before = index > 0 ? (parent.child(index - 1).text ?? "") : ""

    return before.endsWith("](") ? node.attrs.src : `![](${node.attrs.src})`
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
      if ($uploading || $uploadingCover) {
        return
      }

      if (!title) {
        return pushToast({
          theme: "error",
          message: "Please provide a title for your article.",
        })
      }

      const ed = await editor
      const content = ed
        .getText({blockSeparator: "\n", textSerializers: {image: serializeImage}})
        .trim()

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
        .setTopics(topics)
        .setPublishedAt(initialValues?.publishedAt ?? now())
        .addTags(...ed.storage.nostr.getEditorTags())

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
  let content = $state(initialValues?.content ?? "")

  const onChange = (json: object) => {
    content = json
  }

  const editor = makeEditor({
    url,
    submit,
    uploading,
    onChange,
    placeholder: "Write your article...",
    content,
  })

  $effect(() => {
    draftKey?.set({d, title, summary, image, topics, content})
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
      disabled={$uploading || $uploadingCover || $loading}>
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
    <div class="relative">
      <div class="article-editor note-editor">
        <EditorContent {editor} />
      </div>
      <Button
        data-tip="Add an image"
        class="tip tip-left absolute bottom-1 right-2"
        onclick={selectFiles}
        disabled={$loading}>
        {#if $uploading}
          <Spinner size="xs" />
        {:else}
          <Icon icon={Paperclip} size={3} />
        {/if}
      </Button>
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
