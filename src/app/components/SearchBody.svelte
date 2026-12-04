<script lang="ts">
  import type {Snippet} from "svelte"
  import {onMount} from "svelte"
  import {debounce} from "throttle-debounce"
  import {formatTimestampRelative, groupBy, now, sortBy, uniqBy, DAY, WEEK} from "@welshman/lib"
  import type {Filter} from "@welshman/util"
  import Magnifier from "@assets/icons/magnifier.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Button from "@lib/components/Button.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import PeopleItem from "@app/components/PeopleItem.svelte"
  import NoteCard from "@app/components/NoteCard.svelte"
  import NoteContentMinimal from "@app/components/NoteContentMinimal.svelte"
  import {app} from "@app/core/app"
  import {network, profiles} from "@app/core/plugins"
  import {fromSpace} from "@app/core/sources"
  import type {Sourced} from "@app/core/sources"
  import {popModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"
  import {goToEvent} from "@app/navigation/locations"

  type Props = {
    placeholder: string
    relays: string[]
    filter: Filter
    url?: string
    members?: string[]
    badges?: Snippet<[Sourced]>
    empty?: Snippet
  }

  const {placeholder, relays, filter, url, members, badges, empty}: Props = $props()

  const profileSearch = $profiles.getSearch()

  let term = $state("")
  let people = $state<string[]>([])
  let results = $state<Sourced[]>([])
  let loading = $state(false)
  let controller: AbortController | undefined

  const sortResults = (items: Sourced[]) =>
    sortBy(
      item => -item.event.created_at,
      uniqBy(item => item.event.id, items),
    )

  // Every relay searched is a space, so each result belongs to the one that sent it.
  const doSearch = debounce(300, async (searchTerm: string, controller: AbortController) => {
    if (!searchTerm?.trim()) {
      loading = false
      results = []
      return
    }

    const filters = [{...filter, search: searchTerm.trim()}]

    try {
      const stored = await Promise.all(
        relays.map(async relay => {
          const events = await $app.repository.query(filters, {relay, signal: controller.signal})

          return fromSpace(relay, events)
        }),
      )

      results = sortResults(stored.flat())

      const found: Sourced[] = []

      await $network.load({
        relays,
        filters,
        signal: controller.signal,
        onEvent: (event, url) => found.push({event, url}),
      })

      results = sortResults([...found, ...results])
    } catch (error) {
      // Superseded searches abort; the search that replaced this one owns loading from here
      if (error instanceof DOMException && error.name === "AbortError") {
        return
      }

      console.error(error)
      pushToast({theme: "error", message: "Something went wrong while searching."})
    }

    loading = false
  })

  const onInput = () => {
    loading = true
    controller?.abort()
    controller = new AbortController()
    doSearch(term, controller)
  }

  // The modal container ignores Escape inside a text field.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      popModal()
    }
  }

  const getAgeSection = (createdAt: number) => {
    const age = now() - createdAt

    if (age <= DAY) {
      return "day"
    }

    if (age <= WEEK) {
      return "week"
    }

    return "older"
  }

  const onResultClick = (item: Sourced) => () => {
    popModal()
    goToEvent(item.event, {keepFocus: true})
  }

  const resultsByAge = $derived(groupBy(item => getAgeSection(item.event.created_at), results))

  // Searching every profile takes a while, so the last term's people stay until this term's arrive
  $effect(() => {
    const peopleController = new AbortController()
    const memberSet = members && new Set(members)

    if (term) {
      $profileSearch.searchValuesAsync(term, peopleController.signal).then(
        matches => {
          people = matches.filter(pubkey => !memberSet || memberSet.has(pubkey)).slice(0, 10)
        },
        error => {
          if (!peopleController.signal.aborted) {
            console.error(error)
          }
        },
      )
    } else {
      // An empty term matches every profile there is, which is not what an unused search looks like
      people = []
    }

    return () => peopleController.abort()
  })

  onMount(() => () => controller?.abort())
</script>

<ModalBody>
  <label class="input input-sm input-group flex w-full items-center gap-2">
    <Icon size={4} icon={Magnifier} />
    <!-- The dialog's focus trap takes the [autofocus] field as its initial focus, so search
         is ready to type the moment the modal opens. -->
    <!-- svelte-ignore a11y_autofocus -->
    <input
      bind:value={term}
      class="min-w-0 grow"
      type="text"
      {placeholder}
      autofocus
      oninput={onInput}
      onkeydown={onKeyDown} />
  </label>
  {#if term}
    {#if people.length > 0}
      <p class="text-xs uppercase tracking-wide opacity-60">People</p>
      {#each people as pubkey (pubkey)}
        <PeopleItem {pubkey} {url} />
      {/each}
    {/if}
    {#if loading}
      <Spinner {loading} class="justify-center py-12">Searching...</Spinner>
    {:else if results.length === 0 && people.length === 0}
      <Spinner {loading} class="justify-center py-12">No results found.</Spinner>
    {:else}
      {#each resultsByAge as [key, items] (key)}
        <p class="text-xs uppercase tracking-wide opacity-60">
          {#if key === "day"}
            Last 24 Hours
          {:else if key === "week"}
            Last 7 Days
          {:else}
            Older
          {/if}
        </p>
        {#each items as item (item.event.id)}
          <Button
            class="card card-sm card-interactive flex flex-col gap-2"
            onclick={onResultClick(item)}>
            <NoteCard minimal event={item.event} url={item.url}>
              <NoteContentMinimal event={item.event} />
            </NoteCard>
            <div class="flex gap-2">
              <span class="badge badge-neutral">
                {formatTimestampRelative(item.event.created_at)}
              </span>
              {@render badges?.(item)}
            </div>
          </Button>
        {/each}
      {/each}
    {/if}
  {:else}
    {@render empty?.()}
  {/if}
</ModalBody>
