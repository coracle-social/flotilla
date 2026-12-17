import {derived, readable} from "svelte/store"
import type {Readable} from "svelte/store"
import {append, identity, noop, partition, remove, sortBy, spec, uniqBy} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {
  DELETE,
  EPHEMERAL_WRAP,
  REACTION,
  WRAP,
  WRAPPED_KINDS,
  getPow,
  hexTags,
  isSignedEvent,
  tagValues,
} from "@welshman/util"
import type {EventContent, TrustedEvent} from "@welshman/util"
import type {WrapItem} from "@welshman/net"
import {makeDeriveItem, projection, synced, throttled, withGetter} from "@welshman/store"
import type {Projection} from "@welshman/store"
import {
  MessagingRelayLists,
  Profiles,
  RelayMemberLists,
  Wot,
  WotScope,
  createSearch,
} from "@welshman/app"
import type {IApp, Search} from "@welshman/app"
import {app, fromApp} from "@app/core/app"
import {deriveUserItem, user, userFollowList, userMuteList} from "@app/core/user"
import {
  deletes,
  messagingRelayLists,
  network,
  reactions,
  relayLists,
  sync,
  usePlugin,
  wraps,
} from "@app/core/plugins"
import {userSettingsValues} from "@app/core/settings"
import type {MessageAcceptRules, NotificationSettings} from "@app/core/settings"
import {registerRetention} from "@app/core/database"
import {kv} from "@app/core/storage"
import {makeKeyedSyncs, registerSync} from "@app/core/sync"
import {userRoomList} from "@app/core/user"
import * as pages from "@app/navigation/pages"
import {registerActivity} from "@app/tools/activity"
import type {Activity} from "@app/tools/activity"
import {isConversationMuted, userNotificationSettings} from "@app/tools/alerts/preferences"
import {registerMessageAlerts} from "@app/tools/alerts/stream"
import {receiveCallWrap} from "@app/tools/calls/signals"

export type Conversation = {
  id: string
  pubkeys: string[]
  messages: TrustedEvent[]
  last_activity: number
}

export const getConversationPubkeysFromEvent = (event: TrustedEvent) =>
  pages.getConversationPubkeys(tagValues(hexTags("p"), event.tags).concat(event.pubkey))

// Anything else decrypted out of a wrap addressed to the user is a rumor about other people.
export const isUserMessage = (event: TrustedEvent) => {
  const pubkey = user.get().pubkey

  return event.pubkey === pubkey || tagValues(hexTags("p"), event.tags).includes(pubkey)
}

// A conversation with a message added, or a new one when the message starts it.
const withMessage = (
  conversationsById: Map<string, Conversation>,
  event: TrustedEvent,
): Conversation => {
  const pubkeys = getConversationPubkeysFromEvent(event)
  const id = pages.makeConversationId(pubkeys)
  const conversation = conversationsById.get(id)
  const messages = sortBy(
    e => -e.created_at,
    uniqBy(e => e.id, append(event, conversation?.messages || [])),
  )
  const last_activity = Math.max(conversation?.last_activity || 0, event.created_at)

  return {id, pubkeys, messages, last_activity}
}

export class Messages {
  private conversationsById = new Map<string, Conversation>()

  index: Projection<Map<string, Conversation>>
  one: (id: string) => Readable<Maybe<Conversation>>
  search: Readable<Search<string, Conversation>>

  constructor(private readonly app: IApp) {
    this.index = projection(
      readable(this.conversationsById, set =>
        app.repository.observe({
          filters: [{kinds: WRAPPED_KINDS}],
          onLoad: events => {
            this.conversationsById.clear()
            this.addEvents(events)
            set(this.conversationsById)
          },
          onUpdate: ({added, removed}) => {
            const addedConversations = this.addEvents(added)
            const removedConversations = this.removeEvents(removed)

            if (addedConversations || removedConversations) {
              set(this.conversationsById)
            }
          },
        }),
      ),
    )

    this.one = makeDeriveItem(this.index.$)

    // Profiles arrive after the messages that name them, so search text is read when the search is built.
    this.search = derived(
      throttled(1500, derived([this.index.$, app.use(Profiles).index.$], identity)),
      ([$conversationsById]) =>
        createSearch(
          sortBy(c => -c.last_activity, Array.from($conversationsById.values())),
          {
            getValue: (conversation: Conversation) => conversation.id,
            fuseOptions: {keys: [{name: "search_text", getFn: this.getSearchText}]},
          },
        ),
    )
  }

  private getSearchText = (conversation: Conversation) => {
    const display = (pubkey: string) => this.app.use(Profiles).display(pubkey).get()

    return conversation.pubkeys.length === 1
      ? display(conversation.pubkeys[0]) + " note to self"
      : remove(user.get().pubkey, conversation.pubkeys).map(display).join(" ")
  }

  private addEvents = (events: TrustedEvent[]) => {
    let dirty = false

    for (const event of events) {
      if (WRAPPED_KINDS.includes(event.kind) && isUserMessage(event)) {
        const conversation = withMessage(this.conversationsById, event)

        this.conversationsById.set(conversation.id, conversation)

        dirty = true
      }
    }

    return dirty
  }

  private removeEvents = (removed: Set<string>) => {
    let dirty = false

    // `one` dedupes by reference, so an affected conversation is replaced rather than mutated in place.
    for (const [id, conversation] of this.conversationsById) {
      const messages = conversation.messages.filter(e => !removed.has(e.id))

      if (messages.length !== conversation.messages.length) {
        if (messages.length > 0) {
          this.conversationsById.set(id, {...conversation, messages})
        } else {
          this.conversationsById.delete(id)
        }

        dirty = true
      }
    }

    return dirty
  }
}

export const messages = usePlugin(Messages)

export const conversationSearch = fromApp($app => $app.use(Messages).search)

// Conversations and requests

export enum MessagesTab {
  Conversations = "conversations",
  Requests = "requests",
}

export const MESSAGES_TABS = [
  {value: MessagesTab.Conversations, label: "Conversations"},
  {value: MessagesTab.Requests, label: "Requests"},
]

// Both thresholds are at least one, since a zero would wave the whole list through.
export type MessagesContext = {
  pubkey: string
  rules: MessageAcceptRules
  mutes: Set<string>
  follows: Set<string>
  members: Set<string>
  scores: Map<string, number>
  minPow: number
  minWot: number
}

// The wrap manager drops the ciphertext, and proof of work reads off the id and the nonce tag.
const getWrapPow = (wrap: WrapItem) => getPow({...wrap, content: ""})

// The work is on the wrap rather than the rumor, and the best of several is what was paid.
const getMessagePow = (event: TrustedEvent) =>
  Math.max(0, ...app.get().wrapManager.getWraps(event.id).map(getWrapPow))

// Someone the user has a standing relationship with that an enabled rule counts, written to or not.
const isKnown = (pubkey: string, {rules, follows, members, scores, minWot}: MessagesContext) =>
  (rules.follows && follows.has(pubkey)) ||
  (rules.members && members.has(pubkey)) ||
  (rules.wot && (scores.get(pubkey) ?? 0) >= minWot)

// Every other participant has to be known, so a stranger can't get in by adding the user to a group.
export const isAccepted = (conversation: Conversation, ctx: MessagesContext) => {
  const {pubkey, rules, mutes, minPow} = ctx
  const others = remove(pubkey, conversation.pubkeys)

  if (others.length === 0) {
    return true
  }

  if (others.some(other => mutes.has(other))) {
    return false
  }

  return (
    (rules.replied && conversation.messages.some(spec({pubkey}))) ||
    others.every(other => isKnown(other, ctx)) ||
    (rules.pow && conversation.messages.some(event => getMessagePow(event) >= minPow))
  )
}

// Requests and muted conversations neither alert nor show unread dots.
const isNotifying = (
  conversation: Conversation,
  ctx: MessagesContext,
  settings: NotificationSettings,
) => !isConversationMuted(settings, conversation.id) && isAccepted(conversation, ctx)

export type ConversationsByTab = Record<MessagesTab, Conversation[]>

export const groupConversationsByTab = (
  conversations: Conversation[],
  ctx: MessagesContext,
): ConversationsByTab => {
  const [accepted, requests] = partition(
    conversation => isAccepted(conversation, ctx),
    conversations,
  )

  return {[MessagesTab.Conversations]: accepted, [MessagesTab.Requests]: requests}
}

const wotScores = fromApp($app => $app.use(Wot).scores(WotScope.Follows).$)

const relayMembersByUrl = fromApp($app => $app.use(RelayMemberLists).index.$)

export const messagesContext = withGetter(
  derived(
    [
      user,
      userFollowList,
      userMuteList,
      wotScores,
      relayMembersByUrl,
      userRoomList,
      userSettingsValues,
    ],
    ([
      $user,
      $followList,
      $muteList,
      $scores,
      $membersByUrl,
      $roomList,
      $settings,
    ]): MessagesContext => ({
      pubkey: $user.pubkey,
      rules: $settings.dm_accept_rules,
      mutes: new Set($muteList?.pubkeys() ?? []),
      follows: new Set($followList?.pubkeys() ?? []),
      members: new Set(
        ($roomList?.urls() ?? []).flatMap(url => $membersByUrl.get(url)?.pubkeys() ?? []),
      ),
      scores: $scores,
      minPow: Math.max(1, $settings.min_dm_pow),
      minWot: Math.max(1, $settings.min_dm_wot),
    }),
  ),
)

// Unwrapping is unconditional, so this is what keeps a signer from decrypting the whole DM history.
export const shouldUnwrap = withGetter(
  synced({
    key: "shouldUnwrap",
    storage: kv,
    defaultValue: false,
  }),
)

const userMessagingRelayList = deriveUserItem(MessagingRelayLists)

// A relay keeps gift wraps, so they're pulled as well as heard, but passes a call's ephemeral wraps on only as they arrive.
const syncMessagingRelay = (url: string, pubkey: string) => {
  const controller = new AbortController()
  const stopWraps = sync
    .get()
    .pullAndListen({relays: [url], filters: [{kinds: [WRAP], "#p": [pubkey]}]})

  network.get().request({
    relays: [url],
    signal: controller.signal,
    filters: [{kinds: [EPHEMERAL_WRAP], "#p": [pubkey], limit: 0}],
    onEvent: receiveCallWrap,
  })

  return () => {
    stopWraps()
    controller.abort()
  }
}

const syncMessages = () => {
  const $pubkey = app.get().user?.pubkey

  if ($pubkey) {
    const relaySyncs = makeKeyedSyncs(url => syncMessagingRelay(url, $pubkey))

    const syncList = () => {
      if (shouldUnwrap.get()) {
        relaySyncs.reconcile(messagingRelayLists.get().urls($pubkey).get())
      }
    }

    const loadList = async ($shouldUnwrap: boolean) => {
      if ($shouldUnwrap) {
        await relayLists.get().load($pubkey).catch(noop)
        await messagingRelayLists.get().load($pubkey).catch(noop)

        syncList()
      }
    }

    const unsubscribeUnwrap = shouldUnwrap.subscribe(loadList)
    const unsubscribeList = userMessagingRelayList.subscribe(syncList)

    return () => {
      relaySyncs.stop()
      unsubscribeUnwrap()
      unsubscribeList()
    }
  }

  return noop
}

// A conversation's reactions go out gift-wrapped to its members rather than to a relay.
export const publishReaction = async (
  pubkeys: string[],
  event: TrustedEvent,
  {content, tags}: EventContent,
) => {
  const command = await reactions.get().react(event, content, writer => writer.addTags(...tags))

  return wraps.get().publish({event: command.event, recipients: pubkeys, pow: 16})
}

export const retractReaction = async (pubkeys: string[], reaction: TrustedEvent) => {
  const command = await deletes.get().deleteEvent(reaction)

  return wraps.get().publish({event: command.event, recipients: pubkeys, pow: 16})
}

// The latest message in each conversation that can show a dot.
const deriveConversationActivity = ($app: IApp) =>
  derived(
    throttled(
      1000,
      derived([$app.use(Messages).index.$, messagesContext, userNotificationSettings], identity),
    ),
    ([$conversationsById, $messagesContext, $settings]) =>
      [...$conversationsById.values()]
        .filter(conversation => isNotifying(conversation, $messagesContext, $settings))
        .map(
          ({pubkeys, messages}): Activity => ({
            path: pages.conversation.path({pubkeys}),
            pubkeys,
            event: messages[0],
          }),
        ),
  )

// Unread counts are read before login too, when there's no user for messagesContext.
const conversationActivity = fromApp(
  ($app): Readable<Activity[]> => ($app.user ? deriveConversationActivity($app) : readable([])),
)

// The index may not hold the message yet, and its proof of work can be what accepts the conversation.
const isNotifyingMessage = (event: TrustedEvent) =>
  isNotifying(
    withMessage(messages.get().index.get(), event),
    messagesContext.get(),
    userNotificationSettings.get(),
  )

export const registerMessages = () => {
  registerSync(syncMessages)
  registerActivity(conversationActivity)
  registerMessageAlerts(isNotifyingMessage)

  // A deletion or reaction inside a gift wrap is unsigned, which is what sets it apart from a public one.
  registerRetention({
    match: event =>
      WRAPPED_KINDS.includes(event.kind) ||
      ([DELETE, REACTION].includes(event.kind) && !isSignedEvent(event)),
  })
}
