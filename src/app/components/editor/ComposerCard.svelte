<script lang="ts">
  import {readable} from "svelte/store"
  import {call, removeUndefined, spec} from "@welshman/lib"
  import {EventRef, relays as relaySelections, tagSpec, tagValue} from "@welshman/util"
  import type {Attachment, Card} from "@lib/editor"
  import CloseCircle from "@assets/icons/close-circle.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import NoteContentMinimal from "@app/components/NoteContentMinimal.svelte"
  import ProfileCircle from "@app/components/ProfileCircle.svelte"
  import ProfileName from "@app/components/ProfileName.svelte"
  import {events, network, router} from "@app/core/plugins"
  import {getPreview} from "@app/components/editor/composer"

  type Props = {
    card: Card
    url?: string
    attachments: Attachment[]
    onRemove: (card: Card) => void
  }

  const {card, url, attachments, onRemove}: Props = $props()

  const {entity} = card

  const ref = call(() => {
    if (entity.type === "event" || entity.type === "address") {
      return EventRef.fromPointer(entity.value)
    }
  })

  const hints = removeUndefined([...(ref?.relays ?? []), url])

  const idOrAddress = ref?.getIdOrAddress()

  const quote = idOrAddress ? $events.one(idOrAddress, hints).$ : readable(undefined)

  const attachment = $derived(
    entity.type === "attachment" ? attachments.find(spec({id: entity.value.id})) : undefined,
  )

  // An imeta entry is "key value", and the value may contain spaces.
  const fields = $derived(attachment?.imeta?.slice(1).map(entry => entry.split(/ (.*)/s, 2)) ?? [])

  // An encrypted file's URL holds ciphertext, so it has no thumbnail once it's uploaded.
  const thumbnail = $derived.by(() => {
    if (attachment?.mime.startsWith("image/")) {
      const isEncrypted = Boolean(tagValue(tagSpec("decryption-key"), fields))

      return (
        getPreview(attachment.id) ?? (isEncrypted ? undefined : tagValue(tagSpec("url"), fields))
      )
    }
  })

  const remove = () => onRemove(card)

  // The hints come from whoever wrote the reference, so the author's relays are asked too.
  const ask = async () => {
    if (ref) {
      const relays = await $router.resolver.relays([
        ...relaySelections(hints),
        ...ref.getRelaySelections(),
      ])

      if (!$quote) {
        $network.load({filters: ref.getFilters(), relays})
      }
    }
  }

  ask()

  let attempts = $state(0)

  const failed = $derived(attempts >= 3 && !$quote)

  // A load can settle before the event reaches the repository, so ask again while it is missing.
  $effect(() => {
    if (ref && !$quote && attempts < 3) {
      const timer = setTimeout(() => {
        attempts += 1
        ask()
      }, 5000)

      return () => clearTimeout(timer)
    }
  })
</script>

{#if thumbnail}
  <div class="relative shrink-0">
    <img src={thumbnail} alt={card.label} class="h-14 w-14 rounded-xl object-cover" />
    {#if attachment && !attachment.imeta}
      <div class="absolute inset-0 flex items-center justify-center rounded-xl bg-black/40">
        <Spinner size="xs" />
      </div>
    {/if}
    <Button
      class="bg-surface absolute -top-1.5 -right-1.5 rounded-full"
      aria-label="Remove {card.label}"
      onclick={remove}>
      <Icon icon={CloseCircle} size={4} />
    </Button>
  </div>
{:else}
  <div
    class="bg-surface-more relative flex w-60 max-w-60 shrink-0 flex-col justify-center gap-0.5 rounded-xl p-1.5 pr-7 pl-2.5 text-xs">
    {#if $quote}
      <div class="flex min-w-0 items-center gap-1.5">
        <ProfileCircle pubkey={$quote.pubkey} size={4} />
        <strong class="truncate"><ProfileName pubkey={$quote.pubkey} /></strong>
      </div>
      <NoteContentMinimal event={$quote} {url} singleLine />
    {:else}
      <strong class="truncate">{card.label}</strong>
      {#if attachment?.error}
        <span class="line-clamp-2 text-error" title={attachment.error}>{attachment.error}</span>
      {:else if attachment && !attachment.imeta}
        <Spinner size="xs" class="opacity-75">Uploading…</Spinner>
      {:else if failed}
        <span class="opacity-75">Couldn't load this note</span>
      {:else if ref}
        <Spinner size="xs" class="opacity-75">Loading…</Spinner>
      {/if}
    {/if}
    <Button class="absolute top-1.5 right-1.5" aria-label="Remove {card.label}" onclick={remove}>
      <Icon icon={CloseCircle} size={4} />
    </Button>
  </div>
{/if}
