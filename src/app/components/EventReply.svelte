<script lang="ts">
  import {onMount} from "svelte"
  import type {TrustedEvent} from "@welshman/util"
  import {hasFailedUpload, isUploading, submitOnModEnter, toEvent, type Draft} from "@lib/editor"
  import {isMobile, preventDefault} from "@lib/html"
  import {fly} from "@lib/transition"
  import Paperclip from "@assets/icons/paperclip-2.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import ComposeParent from "@app/components/ComposeParent.svelte"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {DraftKey} from "@app/tools/drafts"
  import {pushToast} from "@app/navigation/toast"
  import {prependParent, publishComment} from "@app/tools/publish"

  type Props = {
    url: string
    event: TrustedEvent
    parent?: TrustedEvent
    onClose: () => void
    onClearParent?: () => void
    onSubmit: (publication: unknown) => void
  }

  const {url, event, parent, onClose, onClearParent, onSubmit}: Props = $props()
  const draftKey = new DraftKey<Draft>(`reply:${event.id}:${parent?.id || ""}`)
  const composer = makeComposer({url, draft: draftKey.get()})
  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  const selectFiles = () => view?.pickFiles()

  const submit = async () => {
    if (uploading || failed) {
      return
    }

    const reply = toEvent(resolveMentions(composer.getDraft()))

    if (!reply.content) {
      return pushToast({
        theme: "error",
        message: "Please provide a message for your reply.",
      })
    }

    try {
      const publication = await publishComment({
        url,
        event,
        ...(await prependParent(parent, reply, url)),
      })

      draftKey.clear()
      onSubmit(publication)
    } catch (e) {
      console.error(e)
      pushToast({theme: "error", message: "Failed to send your reply."})
    }
  }

  let form: HTMLElement
  let spacer: HTMLElement
  let view: Composer | undefined = $state()

  $effect(() => {
    if ($composer.text.trim()) {
      draftKey.set(composer.getDraft())
    } else {
      draftKey.clear()
    }
  })

  onMount(() => {
    const observer = new ResizeObserver(() => {
      spacer!.style.minHeight = `${form!.offsetHeight + 60}px`
    })

    observer.observe(form!)

    return () => {
      observer.unobserve(form!)
    }
  })
</script>

<div bind:this={spacer}></div>
<form
  in:fly
  bind:this={form}
  onsubmit={preventDefault(submit)}
  class="absolute inset-x-0 bottom-0 z-feature pr-2">
  <div class="card mx-2 my-2">
    {#if parent}
      <ComposeParent event={parent} clear={() => onClearParent?.()} verb="Replying to" />
    {/if}
    <div class="relative">
      <div class="note-editor">
        <Composer
          bind:this={view}
          {composer}
          {url}
          class="composer-note"
          autofocus={!isMobile}
          submitKeys={submitOnModEnter(submit)} />
      </div>
      <Button
        data-tip="Add an image"
        class="tip tip-left absolute bottom-1 right-2"
        onclick={selectFiles}>
        {#if uploading}
          <Spinner size="xs" />
        {:else}
          <Icon icon={Paperclip} size={3} />
        {/if}
      </Button>
    </div>
    <div class="flex justify-between pt-3">
      <Button class="button button-link" onclick={onClose}>Cancel</Button>
      <Button type="submit" class="button button-primary">Post Reply</Button>
    </div>
  </div>
</form>
