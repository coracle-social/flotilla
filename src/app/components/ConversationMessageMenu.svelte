<script lang="ts">
  import type {Maybe} from "@welshman/lib"
  import type {TrustedEvent} from "@welshman/util"
  import {DIRECT_MESSAGE} from "@welshman/util"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import type {TippyController} from "@lib/components/Tippy.svelte"
  import ConversationMessageEmojiButton from "@app/components/ConversationMessageEmojiButton.svelte"
  import EventInfo from "@app/components/EventInfo.svelte"
  import {pushModal} from "@app/navigation/dialogs"
  import {hasReadableText} from "@app/tools/render"
  import {readOutLoud} from "@app/components/flows/speech"
  import {HIDE_NOSTR} from "@app/core/env"
  import Pen from "@assets/icons/pen.svg?dataurl"
  import Reply from "@assets/icons/reply-2.svg?dataurl"
  import Code2 from "@assets/icons/code-2.svg?dataurl"
  import VolumeLoud from "@assets/icons/volume-loud.svg?dataurl"

  type Props = {
    event: TrustedEvent
    pubkeys: string[]
    tippy: Maybe<TippyController>
    replyTo?: (event: TrustedEvent) => void
    edit?: () => void
  }

  const {event, pubkeys, tippy, replyTo, edit}: Props = $props()

  const canReadOutLoud = event.kind === DIRECT_MESSAGE && hasReadableText(event)

  const reply = () => replyTo?.(event)

  const read = () => {
    tippy?.hide()
    readOutLoud(event)
  }

  const showInfo = () => {
    tippy?.hide()
    pushModal(EventInfo, {event})
  }
</script>

<div class="join text-xs">
  <ConversationMessageEmojiButton {event} {pubkeys} />
  {#if replyTo}
    <Button aria-label="Reply" class="button button-neutral button-xs join-item" onclick={reply}>
      <Icon size={4} icon={Reply} />
    </Button>
  {/if}
  {#if edit}
    <Button aria-label="Edit" class="button button-neutral button-xs join-item" onclick={edit}>
      <Icon size={4} icon={Pen} />
    </Button>
  {/if}
  {#if canReadOutLoud}
    <Button
      aria-label="Read out loud"
      class="button button-neutral button-xs join-item"
      onclick={read}>
      <Icon size={4} icon={VolumeLoud} />
    </Button>
  {/if}
  {#if !HIDE_NOSTR}
    <Button
      aria-label="Message info"
      class="button button-neutral button-xs join-item"
      onclick={showInfo}>
      <Icon size={4} icon={Code2} />
    </Button>
  {/if}
</div>
