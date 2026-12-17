import {derived, readable} from "svelte/store"
import type {Readable} from "svelte/store"
import {Events} from "@welshman/app"
import {CALL_HISTORY_KINDS, getCallHistory} from "@lib/calls"
import type {CallHistoryEntry} from "@lib/calls"
import {fromApp} from "@app/core/app"
import * as pages from "@app/navigation/pages"

const callHistory = fromApp(($app): Readable<CallHistoryEntry[]> => {
  const pubkey = $app.user?.pubkey

  return pubkey
    ? derived($app.use(Events).all([{kinds: CALL_HISTORY_KINDS}]).$, $events =>
        getCallHistory($events, pubkey),
      )
    : readable([])
})

// A conversation's calls, a group call belonging to the conversation of everyone in it.
export const deriveCallHistory = (conversationId: string) =>
  derived(callHistory, $entries =>
    $entries.filter(entry => pages.makeConversationId(entry.members) === conversationId),
  )
