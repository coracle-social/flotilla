<script lang="ts">
  import type {TrustedEvent} from "@welshman/util"
  import {Comment} from "@welshman/domain"
  import {hasFailedUpload, isUploading, submitOnModEnter, toEvent, type Draft} from "@lib/editor"
  import {isMobile, preventDefault} from "@lib/html"
  import Paperclip from "@assets/icons/paperclip-2.svg?dataurl"
  import Plane from "@assets/icons/plane-2.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import {writer} from "@app/core/domain"
  import {DraftKey} from "@app/tools/drafts"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {loadSendDelay} from "@app/core/settings"
  import {pushToast} from "@app/navigation/toast"
  import {citeAddresses, PublishBuilder, publishComment} from "@app/tools/publish"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    event: TrustedEvent
    onCancel: () => void
    onSubmit: () => void
    parent?: TrustedEvent
    url?: string
    noun?: string
  }

  const {event, onCancel, onSubmit, parent, url, noun = "Comment"}: Props = $props()

  const draftKey = new DraftKey<Draft>(`comment:${event.id}:${parent?.id ?? ""}`)
  const composer = makeComposer({url, draft: draftKey.get()})
  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const selectFiles = () => view?.pickFiles()

  // A reply to a space event goes to that space, and any other goes out as a public comment.
  const publishReply = async (content: string, tags: string[][]) => {
    if (url) {
      return publishComment({url, event, parent, content, tags})
    }

    const eventWriter = writer(Comment)
      .setContent(content)
      .addTags(...citeAddresses(tags))
      .setRootFromEvent(event)
      .setParentFromEvent(parent ?? event)

    return new PublishBuilder(eventWriter).withDelay(await loadSendDelay()).publish()
  }

  const {loading, submit} = trackSubmit(
    () => "Failed to send your reply.",
    async () => {
      if (uploading || failed) {
        return
      }

      const {content, tags} = toEvent(resolveMentions(composer.getDraft()))

      if (!content) {
        return pushToast({theme: "error", message: "Please write something first."})
      }

      await publishReply(content, tags)

      draftKey.clear()
      onSubmit()
    },
  )

  let view: Composer | undefined = $state()

  $effect(() => {
    if ($composer.text.trim()) {
      draftKey.set(composer.getDraft())
    } else {
      draftKey.clear()
    }
  })
</script>

<form
  onsubmit={preventDefault(submit)}
  class="border-line flex flex-col gap-2 rounded-2xl border border-solid p-3">
  <div class="relative">
    <div class="note-editor">
      <Composer
        bind:this={view}
        {composer}
        {url}
        class="composer-note"
        placeholder={parent ? "Write a reply..." : `Write a ${noun.toLowerCase()}...`}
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
  <div class="flex justify-end gap-2">
    <Button class="button button-link" onclick={onCancel} disabled={$loading}>Cancel</Button>
    <Button
      type="submit"
      class="button button-primary button-sm"
      disabled={uploading || failed || $loading}>
      <Spinner size="sm" loading={$loading}>
        {#if !$loading}
          <Icon icon={Plane} size={4} />
        {/if}
        {#if parent}
          Reply
        {:else}
          {noun}
        {/if}
      </Spinner>
    </Button>
  </div>
</form>
