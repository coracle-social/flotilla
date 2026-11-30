<script lang="ts">
  import {writable} from "svelte/store"
  import type {Writable} from "svelte/store"
  import {type Instance} from "tippy.js"
  import {append, remove, uniq} from "@welshman/lib"
  import type {Maybe} from "@welshman/lib"
  import {decodePubkey} from "@lib/util"
  import Suggestions from "@lib/components/Suggestions.svelte"
  import CloseCircle from "@assets/icons/close-circle.svg?dataurl"
  import Magnifier from "@assets/icons/magnifier.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Tippy from "@lib/components/Tippy.svelte"
  import type {TippyController} from "@lib/components/Tippy.svelte"
  import Button from "@lib/components/Button.svelte"
  import ProfileSuggestion from "@app/components/editor/ProfileSuggestion.svelte"
  import ProfileName from "@app/components/ProfileName.svelte"
  import ProfileDetail from "@app/components/ProfileDetail.svelte"
  import {HIDE_NOSTR} from "@app/core/env"
  import {profiles} from "@app/core/plugins"
  import {pushModal} from "@app/navigation/dialogs"

  type Props = {
    value: string[]
    autofocus?: boolean
    term?: Writable<string>
  }

  let {value = $bindable(), term = writable(""), autofocus = false}: Props = $props()

  const profileSearch = $profiles.getSearch()

  const search = (term: string, signal: AbortSignal) =>
    $profileSearch.searchValuesAsync(term, signal)

  const selectPubkey = (pubkey: string) => {
    term.set("")
    tippy?.hide()
    value = uniq(append(pubkey, value))
  }

  const openProfile = (pubkey: string) => () => pushModal(ProfileDetail, {pubkey})

  const removePubkey = (pubkey: string) => () => {
    value = remove(pubkey, value)
  }

  const onInput = (e: Event & {currentTarget: HTMLInputElement}) => {
    const pubkey = decodePubkey(e.currentTarget.value)

    if (pubkey) {
      selectPubkey(pubkey)
    }
  }

  const onKeyDown = (e: Event) => {
    if (tippy?.content?.onKeyDown(e)) {
      e.preventDefault()
    }
  }

  let label: Element | undefined = $state()
  let tippy: Maybe<TippyController> = $state()

  $effect(() => {
    // @ts-ignore
    oninput?.($term)

    if ($term) {
      tippy?.show()
    } else {
      tippy?.hide()
    }
  })
</script>

<div class="flex flex-col gap-1">
  <div>
    {#each value as pubkey (pubkey)}
      <span class="badge badge-neutral mr-1 mb-1 gap-1">
        <Button class="flex items-center" onclick={removePubkey(pubkey)}>
          <Icon icon={CloseCircle} size={4} />
        </Button>
        <Button onclick={openProfile(pubkey)}>
          <ProfileName {pubkey} />
        </Button>
      </span>
    {/each}
  </div>
  <label class="input flex w-full items-center gap-2" bind:this={label}>
    <Icon icon={Magnifier} />
    <!-- svelte-ignore a11y_autofocus -->
    <input
      {autofocus}
      class="grow"
      type="text"
      placeholder={HIDE_NOSTR
        ? "Search for profiles..."
        : "Search for profiles or paste a pubkey..."}
      bind:value={$term}
      oninput={onInput}
      onkeydown={onKeyDown} />
  </label>
  <Tippy
    bind:controller={tippy}
    component={Suggestions}
    props={{
      term,
      search,
      select: selectPubkey,
      component: ProfileSuggestion,
      class: "rounded-2xl",
      style: `left: 4px; width: ${label?.clientWidth + 12}px`,
    }}
    params={{
      trigger: "manual",
      interactive: true,
      placement: "bottom",
      getReferenceClientRect: () => label!.getBoundingClientRect(),
      onShow: (instance: Instance) => {
        instance.popper.style.width = `${label!.getBoundingClientRect().width + 8}px`
      },
    }} />
</div>
