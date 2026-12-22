<script lang="ts">
  import {onMount} from "svelte"
  import type {Attachment} from "svelte/attachments"
  import cx from "classnames"
  import type {CommandScopeTarget} from "@welshman/util"
  import {removeUndefined} from "@welshman/lib"
  import {
    breakContent,
    createSuggestions,
    drawOverlay,
    fitHeight,
    highlightContent,
    takeEnter,
    type Card,
    type Patch,
    type Renderer,
    type State,
  } from "@lib/editor"
  import ComposerCard from "@app/components/editor/ComposerCard.svelte"
  import ComposerPopup from "@app/components/editor/ComposerPopup.svelte"
  import {pasteNativeImage} from "@app/components/editor/clipboard"
  import type {AppComposer} from "@app/components/editor/composer"
  import {loadProfiles} from "@app/components/editor/names"
  import {deriveSearch, type Suggestion} from "@app/components/editor/search"

  type Props = {
    composer: AppComposer
    submitKeys: Attachment<HTMLTextAreaElement>
    url?: string
    commandTarget?: CommandScopeTarget
    placeholder?: string
    autofocus?: boolean
    class?: string
    render?: Renderer
    enter?: (state: State) => Patch | undefined
    onKeyDown?: (event: KeyboardEvent) => void
  }

  const {
    composer,
    submitKeys,
    url,
    commandTarget,
    placeholder = "",
    autofocus = false,
    class: className,
    render = highlightContent,
    enter = breakContent,
    onKeyDown,
    ...props
  }: Props = $props()

  const search = deriveSearch({url, commandTarget})

  const suggest = createSuggestions<Suggestion>({
    source: composer,
    triggers: commandTarget ? ["@", "~", "#", "/"] : ["@", "~", "#"],
    search: (query, signal) => $search(query, signal),
    onPick: ({label, entity}, query) => composer.insert(label, removeUndefined([entity]), query),
  })

  export const focus = () => textarea.focus()

  export const pickFiles = () => input.click()

  const showMarks = (element: HTMLTextAreaElement) => {
    if (overlay) {
      return drawOverlay(overlay, composer, render)(element)
    }
  }

  const onEnter = () => composer.patch(enter)

  const removeCard = (card: Card) => composer.remove(card.entity)

  const onPickFiles = () => {
    composer.addFiles([...(input.files ?? [])])
    input.value = ""
  }

  let textarea: HTMLTextAreaElement
  let input: HTMLInputElement
  let overlay: HTMLElement | undefined = $state()

  onMount(() => {
    if (autofocus) {
      textarea.focus()
    }

    // Profiles keep arriving after the popup opens, and each arrival can match its query.
    const unsubscribe = search.subscribe(suggest.refresh)
    const unload = loadProfiles(composer)

    return () => {
      unsubscribe()
      unload()
    }
  })
</script>

<div class={cx("composer", className)}>
  {#if $composer.cards.length > 0}
    <div class="flex gap-2 overflow-x-auto rounded-t-[inherit] p-2 pb-0">
      {#each $composer.cards as card (JSON.stringify(card.entity.value))}
        <ComposerCard {card} {url} attachments={$composer.attachments} onRemove={removeCard} />
      {/each}
    </div>
  {/if}
  <!-- Isolated, so the textarea's z-index can't lift it over a button a form lays on the composer. -->
  <div class="relative isolate">
    <div bind:this={overlay} class="composer-text composer-overlay" aria-hidden="true"></div>
    <!-- Svelte delegates onkeydown to the root, so it runs after every attachment's listener. -->
    <textarea
      bind:this={textarea}
      class="composer-text"
      rows="1"
      dir="auto"
      {placeholder}
      aria-label={placeholder}
      {@attach composer.attach}
      {@attach fitHeight(composer)}
      {@attach showMarks}
      {@attach pasteNativeImage(composer.addFiles)}
      {@attach suggest.attach}
      {@attach takeEnter(onEnter)}
      {@attach submitKeys}
      {...props}
      onkeydown={onKeyDown}></textarea>
  </div>
  <input bind:this={input} type="file" multiple class="hidden" onchange={onPickFiles} />
  <ComposerPopup suggestions={$suggest} {overlay} url={commandTarget?.url} onPick={suggest.pick} />
</div>
