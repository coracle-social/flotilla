<script lang="ts">
  import {onMount} from "svelte"
  import {
    ago,
    int,
    ms,
    partition,
    spec,
    nthEq,
    nthNe,
    MINUTE,
    sortBy,
    remove,
    enumerate,
    formatTimestampAsDate,
  } from "@welshman/lib"
  import type {TrustedEvent, EventTemplate} from "@welshman/util"
  import {makeEvent, DIRECT_MESSAGE, DIRECT_MESSAGE_FILE} from "@welshman/util"
  import {parse, isLink} from "@welshman/content"
  import {MessagingRelayLists, Publisher} from "@welshman/app"
  import {DirectMessage} from "@welshman/domain"
  import Danger from "@assets/icons/danger-triangle.svg?dataurl"
  import ArrowLeft from "@assets/icons/arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import PageBar from "@lib/components/PageBar.svelte"
  import PageContent from "@lib/components/PageContent.svelte"
  import Divider from "@lib/components/Divider.svelte"
  import Button from "@lib/components/Button.svelte"
  import MenuButton from "@lib/components/MenuButton.svelte"
  import Tooltip from "@lib/components/Tooltip.svelte"
  import {isLiveCall} from "@lib/calls"
  import type {CallHistoryEntry} from "@lib/calls"
  import ProfileLink from "@app/components/ProfileLink.svelte"
  import ProfileCircle from "@app/components/ProfileCircle.svelte"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import ProfileDetail from "@app/components/ProfileDetail.svelte"
  import ConversationMembers from "@app/components/ConversationMembers.svelte"
  import ConversationTitle from "@app/components/ConversationTitle.svelte"
  import ConversationMessage from "@app/components/ConversationMessage.svelte"
  import ConversationMenu from "@app/components/ConversationMenu.svelte"
  import ComposeArea, {type ComposeValues} from "@app/components/ComposeArea.svelte"
  import PublicationToast from "@app/components/PublicationToast.svelte"
  import DirectCallButton from "@app/components/DirectCallButton.svelte"
  import DirectCallItem from "@app/components/DirectCallItem.svelte"
  import DirectCallScreen, {minimizedDirectCallId} from "@app/components/DirectCallScreen.svelte"
  import {app} from "@app/core/app"
  import {user} from "@app/core/user"
  import {deletes, wraps} from "@app/core/plugins"
  import {reader} from "@app/core/domain"
  import {loadSendDelay} from "@app/core/settings"
  import {messages} from "@app/areas/messages"
  import {canCall, deriveCallHistory, directCallState} from "@app/tools/calls"
  import {makeConversationId} from "@app/navigation/pages"
  import {navigate} from "@app/navigation/navigate"
  import {pushModal} from "@app/navigation/dialogs"
  import type {RoomRow} from "@app/areas/spaces/rooms"
  import {pushToast} from "@app/navigation/toast"
  import {prependParent} from "@app/tools/publish"

  type Props = {
    pubkeys: string[]
  }

  type ConversationRow = RoomRow | {type: "call"; id: string; value: CallHistoryEntry}

  type ConversationItem =
    | {type: "note"; value: TrustedEvent}
    | {type: "call"; value: CallHistoryEntry}

  const {pubkeys}: Props = $props()

  const conversationId = makeConversationId(pubkeys)
  // Reactions in a conversation arrive gift-wrapped, so no relay holds them as plain events.

  const conversation = $messages.one(conversationId)
  const callHistory = deriveCallHistory(conversationId)
  const others = remove($user.pubkey, pubkeys)
  const messagingRelayLists = $app.use(MessagingRelayLists).index.$
  const missingRelayLists = $derived(others.filter(pk => !$messagingRelayLists.has(pk)))
  const isMessagingDisabled = $derived(missingRelayLists.length > 0)
  const isCallShown = $derived(
    isLiveCall($directCallState) &&
      makeConversationId($directCallState.members) === conversationId &&
      $directCallState.id !== $minimizedDirectCallId,
  )

  const showMembers = () =>
    others.length === 1
      ? pushModal(ProfileDetail, {pubkey: others[0]})
      : pushModal(ConversationMembers, {pubkeys: others})

  const back = () => navigate("/chat")

  const replyTo = (event: TrustedEvent) => composeArea?.reply(event)

  const onSubmit = async ({parent, share, edit, ...values}: ComposeValues) => {
    const ptags = others.map(pk => ["p", pk])
    const quoted = await prependParent(share, values)

    // The composer builds tags from the content alone, so an edit carries over the parent it replied to.
    const parentId = parent?.id ?? (edit ? reader(DirectMessage)(edit).parentId() : undefined)

    // A p tag naming anyone but the recipients would fork the conversation
    const params = {...quoted, tags: quoted.tags.filter(nthNe(0, "p"))}

    if (edit) {
      const command = await $deletes.deleteEvent(edit)

      await $wraps.publish({event: command.event, recipients: pubkeys, pow: 16})
    }

    const [imetaTags, tags] = partition(nthEq(0, "imeta"), params.tags)
    const imetas = imetaTags.map(tag => tag.slice(1).map(entry => entry.split(/ (.*)/s, 2)))
    const templates: EventTemplate[] = []
    const buffer = []

    const addTemplate = (kind: number, content: string, tags: string[][]) => {
      content = content.trim()

      if (content) {
        templates.push(
          makeEvent(kind, {
            content,
            tags: [...tags, ...ptags],
            created_at: edit?.created_at,
          }),
        )
      }
    }

    for (const p of parse(params)) {
      const imeta = isLink(p)
        ? imetas.find(tags => tags.find(spec(["url", p.value.url.toString()])))
        : undefined

      if (isLink(p) && imeta) {
        // NIP-17 names the MIME type file-type where an imeta names it m
        const fileTags = imeta
          .filter(nthNe(0, "url"))
          .map(([key, ...values]) => (key === "m" ? ["file-type", ...values] : [key, ...values]))

        addTemplate(DIRECT_MESSAGE, buffer.splice(0).join(""), tags)
        addTemplate(DIRECT_MESSAGE_FILE, p.value.url.toString(), fileTags)
      } else {
        buffer.push(p.raw)
      }
    }

    addTemplate(DIRECT_MESSAGE, buffer.splice(0).join(""), tags)

    const [firstTemplate] = templates

    // Only the first of a split message's events names the parent, so its quote shows once.
    if (firstTemplate && parentId) {
      firstTemplate.tags.push(["e", parentId, "", "reply"])
    }

    const delay = await loadSendDelay()

    // Kind 15 carries one image each per nip 17, and a second's sleep keeps the timestamps distinct.
    const groups = await Promise.all(
      Array.from(enumerate(templates)).map(([i, event]) =>
        $wraps.publish({
          event,
          recipients: pubkeys,
          delay: delay + ms(i),
          pow: 16,
        }),
      ),
    )

    pushToast({
      timeout: 30_000,
      children: {
        component: PublicationToast,
        props: {publication: $app.use(Publisher).merge(groups)},
      },
    })
  }

  const canEditEvent = (event: TrustedEvent) =>
    event.pubkey === $user.pubkey &&
    event.kind === DIRECT_MESSAGE &&
    event.created_at >= ago(500, MINUTE)

  const onEditEvent = (event: TrustedEvent) => composeArea?.edit(event)

  const getCreatedAt = (item: ConversationItem) =>
    item.type === "call" ? item.value.startedAt : item.value.created_at

  let loading = $state(true)
  let composeArea: ComposeArea | undefined = $state()

  const elements = $derived.by(() => {
    const elements: ConversationRow[] = []
    const items = [
      ...($conversation?.messages || []).map((value): ConversationItem => ({type: "note", value})),
      ...$callHistory.map((value): ConversationItem => ({type: "call", value})),
    ]

    let previousDate
    let previousPubkey
    let previousCreatedAt = 0

    for (const item of sortBy(getCreatedAt, items)) {
      const createdAt = getCreatedAt(item)
      const date = formatTimestampAsDate(createdAt)

      if (date !== previousDate) {
        elements.push({type: "date", value: date, id: date})
      }

      if (item.type === "call") {
        elements.push({id: item.value.id, type: "call", value: item.value})
        previousPubkey = undefined
      } else {
        const {id, pubkey} = item.value

        elements.push({
          id,
          type: "note",
          value: item.value,
          showPubkey: createdAt - previousCreatedAt > int(2, MINUTE) || previousPubkey !== pubkey,
        })
        previousPubkey = pubkey
      }

      previousDate = date
      previousCreatedAt = createdAt
    }

    return elements.reverse()
  })

  onMount(() => {
    for (const pubkey of others) {
      $app.use(MessagingRelayLists).load(pubkey)
    }
  })

  setTimeout(() => {
    loading = false
  }, 5000)
</script>

<PageBar>
  <div class="flex">
    <Button onclick={back} class="place-self-start pr-3 md:hidden flex items-center">
      <Icon icon={ArrowLeft} size={7} />
    </Button>
    <div class="flex min-w-0 grow items-center justify-between gap-4">
      <div class="truncate min-w-0 flex items-center gap-4 whitespace-nowrap">
        <Button class="flex flex-col gap-1 sm:flex-row sm:gap-2" onclick={showMembers}>
          <div class="flex items-center gap-2">
            {#if others.length > 1}
              <ProfileCircles pubkeys={others} size={5} />
            {:else}
              <ProfileCircle pubkey={others[0] || $user.pubkey} size={5} />
            {/if}
            <p class="overflow-hidden text-ellipsis whitespace-nowrap">
              <ConversationTitle {pubkeys} />
            </p>
          </div>
        </Button>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        {#if canCall(pubkeys)}
          <Tooltip
            class="flex"
            content={isMessagingDisabled
              ? "Everyone here needs direct messages enabled to call"
              : ""}>
            <DirectCallButton
              {pubkeys}
              disabled={isMessagingDisabled}
              class="button button-ghost button-sm button-circle" />
          </Tooltip>
        {/if}
        <MenuButton
          class="button button-ghost button-sm button-circle"
          component={ConversationMenu}
          componentProps={{id: conversationId}}
          aria-label="Conversation options" />
      </div>
    </div>
  </div>
</PageBar>

<div class="room flex min-h-0 min-w-0 flex-1 flex-col">
  <PageContent class="flex flex-col-reverse gap-4 py-2 bg-surface">
    {#if isMessagingDisabled}
      <div class="py-12">
        <div class="card flex flex-col gap-2 m-auto max-w-md items-center text-center">
          <p class="flex gap-2 text-lg text-error">
            <Icon icon={Danger} />
            Direct messages are not enabled
          </p>
          <p>
            Ask
            {#each missingRelayLists as pubkey (pubkey)}
              <ProfileLink {pubkey} />
            {/each}
            to enable direct messaging by opening this conversation in their client.
          </p>
        </div>
      </div>
    {/if}
    {#each elements as row (row.id)}
      {#if row.type === "date"}
        <Divider>{row.value}</Divider>
      {:else if row.type === "call"}
        <DirectCallItem entry={row.value} />
      {:else if row.type === "note"}
        <ConversationMessage
          event={$state.snapshot(row.value)}
          {pubkeys}
          showPubkey={row.showPubkey}
          {replyTo}
          canEdit={canEditEvent}
          onEdit={onEditEvent} />
      {/if}
    {/each}
    <p
      class="m-auto flex h-10 max-w-sm flex-col items-center justify-center gap-4 py-20 text-center">
      <Spinner {loading}>
        {#if loading}
          Looking for messages...
        {:else}
          End of message history
        {/if}
      </Spinner>
    </p>
  </PageContent>

  <div class="room__compose bg-surface px-2">
    <ComposeArea
      {onSubmit}
      canSchedule={false}
      encryptFiles
      draftKey="dm:{conversationId}"
      messages={$conversation?.messages || []}
      canEdit={canEditEvent}
      disabled={isMessagingDisabled}
      bind:this={composeArea} />
  </div>
</div>

{#if isCallShown}
  <DirectCallScreen />
{/if}
