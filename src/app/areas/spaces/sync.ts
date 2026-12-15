import {derived} from "svelte/store"
import {ago, WEEK} from "@welshman/lib"
import {DELETE, POLL_RESPONSE, REPORT} from "@welshman/util"
import type {Filter} from "@welshman/util"
import {makeCommentFilter} from "@lib/util"
import {network, relays, sync} from "@app/core/plugins"
import {REACTION_KINDS} from "@app/core/env"
import {servedRelays} from "@app/core/relays"
import {syncEach} from "@app/core/sync"
import {CONTENT_KINDS} from "@app/core/sources"
import {currentSpaceUrls, syncedSpaceUrls} from "@app/navigation/history"
import {activeSpaceUrls, userSpaceUrls} from "@app/core/user"

// The user's spaces, and the one on screen once its relay has served a read, so a paid or closed relay isn't asked for content it won't give.
export const servedSpaceUrls = derived(
  [syncedSpaceUrls, activeSpaceUrls, servedRelays],
  ([$syncedSpaceUrls, $activeSpaceUrls, $servedRelays]) =>
    $syncedSpaceUrls.filter(url => $activeSpaceUrls.includes(url) || $servedRelays.includes(url)),
)

export const servedCurrentSpaceUrls = derived(
  [currentSpaceUrls, servedSpaceUrls],
  ([$currentSpaceUrls, $servedSpaceUrls]) =>
    $currentSpaceUrls.filter(url => $servedSpaceUrls.includes(url)),
)

export const syncCurrentSpace = (filters: Filter[]) =>
  syncEach(servedCurrentSpaceUrls, url => sync.get().pullAndListen({relays: [url], filters}))

export const syncSpaceRelays = () => {
  const unsubscribeCurrent = currentSpaceUrls.subscribe($currentSpaceUrls => {
    for (const url of $currentSpaceUrls) {
      relays.get().load(url)
    }
  })

  const unsubscribeUser = userSpaceUrls.subscribe($userSpaceUrls => {
    for (const url of $userSpaceUrls) {
      relays.get().load(url)
    }
  })

  return () => {
    unsubscribeCurrent()
    unsubscribeUser()
  }
}

export const syncSpaceContent = (url: string) => {
  const controller = new AbortController()

  network.get().request({
    relays: [url],
    signal: controller.signal,
    filters: [
      {kinds: CONTENT_KINDS, since: ago(WEEK)},
      makeCommentFilter(CONTENT_KINDS, {since: ago(WEEK)}),
      {kinds: [DELETE, REPORT, POLL_RESPONSE], since: ago(WEEK)},
    ],
  })

  return () => controller.abort()
}

export const syncCurrentSpaceContent = (url: string) => {
  const controller = new AbortController()
  const unsubscribe = sync
    .get()
    .pullAndListen({relays: [url], filters: [{kinds: REACTION_KINDS, since: ago(WEEK)}]})

  // Which sections a space offers is a question about its whole history, and one event per kind answers it.
  network.get().load({
    relays: [url],
    signal: controller.signal,
    filters: CONTENT_KINDS.map(kind => ({kinds: [kind], limit: 1})),
  })

  return () => {
    unsubscribe()
    controller.abort()
  }
}
