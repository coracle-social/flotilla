<script lang="ts">
  import {
    insertLink,
    isUploading,
    toggleBold,
    toggleBullets,
    toggleCode,
    toggleHeading,
    toggleItalic,
    toggleNumbers,
    toggleQuote,
    type Format,
  } from "@lib/editor"
  import TextBold from "@assets/icons/text-bold.svg?dataurl"
  import TextItalic from "@assets/icons/text-italic.svg?dataurl"
  import Text from "@assets/icons/text.svg?dataurl"
  import Code from "@assets/icons/code.svg?dataurl"
  import LinkMinimalistic from "@assets/icons/link-minimalistic.svg?dataurl"
  import GalleryAdd from "@assets/icons/gallery-add.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import type {AppComposer} from "@app/components/editor/composer"

  type Props = {
    composer: AppComposer
    disabled?: boolean
  }

  const {composer, disabled = false}: Props = $props()

  const uploading = $derived(isUploading($composer))

  // The textarea keeps focus, and with it the selection a format applies to.
  const onMouseDown = (event: MouseEvent) => event.preventDefault()

  const format = (edit: Format) => () => composer.patch(edit)

  const pickImages = () => input.click()

  const onPickImages = () => {
    composer.addFiles([...(input.files ?? [])])
    input.value = ""
  }

  let input: HTMLInputElement
</script>

<div class="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Formatting">
  <button
    type="button"
    class="tip button button-ghost button-sm button-square"
    data-tip="Bold"
    aria-label="Bold"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(toggleBold)}>
    <Icon icon={TextBold} size={4} />
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square"
    data-tip="Italic"
    aria-label="Italic"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(toggleItalic)}>
    <Icon icon={TextItalic} size={4} />
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square"
    data-tip="Heading"
    aria-label="Heading"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(toggleHeading)}>
    <Icon icon={Text} size={4} />
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square text-lg"
    data-tip="Quote"
    aria-label="Quote"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(toggleQuote)}>
    “
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square text-lg"
    data-tip="Bulleted list"
    aria-label="Bulleted list"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(toggleBullets)}>
    •
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square"
    data-tip="Numbered list"
    aria-label="Numbered list"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(toggleNumbers)}>
    1.
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square"
    data-tip="Code"
    aria-label="Code"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(toggleCode)}>
    <Icon icon={Code} size={4} />
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square"
    data-tip="Link"
    aria-label="Link"
    {disabled}
    onmousedown={onMouseDown}
    onclick={format(insertLink)}>
    <Icon icon={LinkMinimalistic} size={4} />
  </button>
  <button
    type="button"
    class="tip button button-ghost button-sm button-square"
    data-tip="Add an image"
    aria-label="Add an image"
    {disabled}
    onmousedown={onMouseDown}
    onclick={pickImages}>
    {#if uploading}
      <Spinner size="xs" />
    {:else}
      <Icon icon={GalleryAdd} size={4} />
    {/if}
  </button>
  <input
    bind:this={input}
    type="file"
    accept="image/*"
    multiple
    class="hidden"
    onchange={onPickImages} />
</div>
