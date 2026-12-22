<script lang="ts">
  import {onMount} from "svelte"
  import type {Snippet} from "svelte"
  import cx from "classnames"
  import {call, equals, includes} from "@welshman/lib"
  import type {MaybeAsync} from "@welshman/lib"
  import {MESSAGE} from "@welshman/util"
  import type {EventContent, TrustedEvent} from "@welshman/util"
  import {
    emptyDraft,
    fromEvent,
    hasFailedUpload,
    isUploading,
    submitOnEnter,
    submitOnModEnter,
    toEvent,
    toWire,
    type Draft,
  } from "@lib/editor"
  import {isMobile} from "@lib/html"
  import {UserError} from "@lib/util"
  import Add from "@assets/icons/add.svg?dataurl"
  import Plane from "@assets/icons/plane-2.svg?dataurl"
  import SmileCircle from "@assets/icons/smile-circle.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import EmojiButton from "@lib/components/EmojiButton.svelte"
  import MenuButton from "@lib/components/MenuButton.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import ComposeMenu from "@app/components/ComposeMenu.svelte"
  import DictationButton from "@app/components/DictationButton.svelte"
  import MessageSchedule from "@app/components/MessageSchedule.svelte"
  import CommandArgBar from "@app/components/CommandArgBar.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {app} from "@app/core/app"
  import {deriveDictation} from "@app/tools/speech/dictation"
  import {DraftKey} from "@app/tools/drafts"
  import type {Share} from "@app/tools/share"
  import {pushModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"

  type SubmitValues = EventContent & {scheduleAt?: number}

  type Props = {
    url?: string
    h?: string
    draftKey: string
    encryptFiles?: boolean
    disabled?: boolean
    initialValues?: Share
    edit?: TrustedEvent
    canSchedule?: boolean
    onEscape?: () => void
    onEditPrevious?: () => void
    onUnchangedEdit?: () => void
    onSubmit: (event: SubmitValues) => MaybeAsync<void>
    emptyAction?: Snippet
  }

  const {
    url,
    h,
    draftKey,
    encryptFiles = false,
    disabled = false,
    initialValues,
    edit,
    canSchedule = false,
    onEscape,
    onEditPrevious,
    onUnchangedEdit,
    onSubmit,
    emptyAction,
  }: Props = $props()

  const draft = initialValues || edit ? undefined : new DraftKey<Draft>(draftKey)
  const dictation = deriveDictation(draftKey)

  const composer = makeComposer({
    url,
    encrypt: encryptFiles,
    draft: call(() => {
      if (edit) {
        return fromEvent(edit)
      }

      if (initialValues?.type === "text") {
        return fromEvent({content: initialValues.value, tags: []})
      }

      return draft?.get()
    }),
  })

  // Read from the composer, which normalizes line breaks, so an untouched edit converts to the same event.
  const original = edit ? composer.getDraft() : undefined

  const commandTarget = url
    ? {url, kind: MESSAGE, pubkey: $app.user?.pubkey, tags: h ? [["h", h]] : []}
    : undefined

  const buttonClass = "button button-ghost button-circle"

  const editorClass = $derived(
    cx("chat-editor min-w-0 grow", {
      "pointer-events-none opacity-50": disabled,
    }),
  )

  const empty = $derived(!$composer.text.trim())

  const isTranscriptPending = $derived(
    includes($dictation?.status, ["transcribing", "transcribed"]),
  )

  const uploading = $derived(isUploading($composer))
  const failed = $derived(hasFailedUpload($composer))

  export const focus = () => view?.focus()

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.defaultPrevented) {
      if (event.key === "Escape") {
        onEscape?.()
      } else if (event.key === "ArrowUp" && composer.getDraft().text === "") {
        onEditPrevious?.()
      }
    }
  }

  const uploadFiles = () => view?.pickFiles()

  const insertEmoji = (emoji: string) => {
    composer.insert(emoji)
    view?.focus()
  }

  const insertTranscript = (transcript: string) => {
    composer.insert(transcript)
    view?.focus()
  }

  const attachVoiceNote = (audio: File) => composer.addFiles([audio])

  // Argument tokens are whitespace-delimited, so separate one from whatever precedes it.
  const insertCommandToken = (token: string) => {
    const separator = /\s$/.test(composer.getDraft().text) ? "" : " "

    composer.insert(separator + token)
    view?.focus()
  }

  // The bar only shows a match when the text starts with the command's trigger.
  const qualifyCommand = (command: string, pubkey: string) => {
    const end = command.length + 1

    composer.insert("/" + command, [{type: "command", value: {command, pubkey}, start: 0, end}], {
      start: 0,
      end,
    })
    view?.focus()
  }

  // A schedule dialog can outlive the composer, so the draft is cleared here as well as by the effect.
  const clear = () => {
    draft?.clear()
    composer.setDraft(emptyDraft)
  }

  const toSentEvent = (draft: Draft) => toEvent(resolveMentions(draft))

  const submit = async () => {
    if (!uploading && !failed && !disabled) {
      const event = toSentEvent(composer.getDraft())

      clear()

      if (original && equals(event, toSentEvent(original))) {
        onUnchangedEdit?.()
      } else {
        try {
          await onSubmit(event)
        } catch (error) {
          if (error instanceof UserError) {
            pushToast({theme: "error", message: error.message})
          } else {
            console.error(error)
            pushToast({theme: "error", message: "Failed to send your message."})
          }
        }
      }
    }
  }

  const schedule = async ({scheduleAt, ...event}: Required<SubmitValues>) => {
    if (original && equals(event, toSentEvent(original))) {
      onUnchangedEdit?.()
    } else {
      await onSubmit({...event, scheduleAt})
      clear()
    }
  }

  const openSchedule = () =>
    pushModal(
      MessageSchedule,
      {url, draft: composer.getDraft(), onSchedule: schedule},
      {nested: true},
    )

  let view: Composer | undefined = $state()

  $effect(() => {
    if ($composer.text.trim()) {
      draft?.set(composer.getDraft())
    } else {
      draft?.clear()
    }
  })

  onMount(() => {
    if (initialValues?.type === "file") {
      composer.addFiles([initialValues.value])
    }
  })
</script>

{#if commandTarget}
  <CommandArgBar
    target={commandTarget}
    content={toWire($composer)}
    insert={insertCommandToken}
    qualify={qualifyCommand} />
{/if}
<div class="relative flex items-end gap-1 py-2">
  {#if url}
    <MenuButton
      component={ComposeMenu}
      componentProps={{url, h, uploadFiles, schedule: canSchedule ? openSchedule : undefined}}
      placement="top-start"
      aria-label="Attach or create"
      disabled={uploading || disabled}
      class={buttonClass}>
      {@render addIcon()}
    </MenuButton>
  {:else}
    <Button
      aria-label="Attach a photo or file"
      class={buttonClass}
      disabled={uploading || disabled}
      onclick={uploadFiles}>
      {@render addIcon()}
    </Button>
  {/if}
  <EmojiButton
    aria-label="Add emoji"
    data-tip="Emoji"
    onEmoji={insertEmoji}
    allowKaomoji
    disabled={uploading || disabled}
    class={buttonClass}>
    <Icon icon={SmileCircle} />
  </EmojiButton>
  <div class={editorClass} aria-disabled={disabled}>
    <Composer
      bind:this={view}
      {composer}
      {url}
      {commandTarget}
      class="composer-chat"
      placeholder="Message"
      autofocus={!isMobile && !disabled}
      submitKeys={isMobile ? submitOnModEnter(submit) : submitOnEnter(submit)}
      {onKeyDown} />
  </div>
  {#if emptyAction && empty && !$dictation}
    {@render emptyAction()}
  {:else if isTranscriptPending || (empty && !disabled)}
    <DictationButton key={draftKey} onTranscript={insertTranscript} onVoiceNote={attachVoiceNote} />
  {:else}
    <Button
      data-tip="{window.navigator.platform.includes('Mac') ? 'cmd' : 'ctrl'}+enter to send"
      class="button button-primary button-circle tip tip-left"
      disabled={uploading || failed || disabled}
      onclick={submit}>
      <Icon icon={Plane} />
    </Button>
  {/if}
</div>

{#snippet addIcon()}
  {#if uploading}
    <Spinner size="xs" />
  {:else}
    <Icon icon={Add} />
  {/if}
{/snippet}
