import {derived} from "svelte/store"
import {WEEK, ago, removeUndefined, uniq} from "@welshman/lib"
import {
  RELAY_DISCOVERY,
  ROOMS,
  getRelayHints,
  matchTags,
  relayTags,
  tagSpec,
  tagValues,
} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"
import {RelayDiscovery} from "@welshman/domain"
import {Events, Network, Sync} from "@welshman/app"
import {app, fromApp} from "@app/core/app"
import {reader} from "@app/core/domain"
import {DEFAULT_RELAYS, INDEXER_RELAYS, RELAY_MONITOR_PUBKEYS} from "@app/core/env"
import {bootstrapPubkeys} from "@app/tools/people/people"
import {spacePubkeysByUrl} from "@app/areas/spaces/rooms/search"

const getGroupRelayFilter = (): Filter => ({
  kinds: [RELAY_DISCOVERY],
  "#N": ["29"],
  since: ago(1, WEEK),
})

const getReportedUrls = (reports: TrustedEvent[]) =>
  uniq(removeUndefined(reports.map(report => reader(RelayDiscovery)(report).url())))

// Only public tags count, since nobody but a list's author can read the rest.
export const namesSpace = (roomList: TrustedEvent) =>
  tagValues(relayTags("r"), roomList.tags).length > 0 ||
  matchTags(tagSpec(["h", "group"]), roomList.tags).some(tag => getRelayHints(tag).length > 0)

export const loadMonitoredSpaceUrls = async () => {
  const network = app.get().use(Network)
  const reports = await Promise.all(
    RELAY_MONITOR_PUBKEYS.map(pubkey => network.loadAllUsingOutbox(pubkey, getGroupRelayFilter())),
  )

  return getReportedUrls(reports.flat())
}

export const loadFollowedRoomLists = (pubkeys: string[]) =>
  app
    .get()
    .use(Sync)
    .pull({
      filters: [{kinds: [ROOMS], authors: pubkeys}],
      relays: uniq([...INDEXER_RELAYS, ...DEFAULT_RELAYS]),
    })

export const loadSpaceListers = async (urls: string[]) => {
  // A relay may read an empty tag filter as no filter, which would pull every room list it holds.
  if (urls.length > 0) {
    await app
      .get()
      .use(Sync)
      .pull({
        // Clients write an r tag with or without the trailing slash.
        filters: [{kinds: [ROOMS], "#r": urls.flatMap(url => [url, url.replace(/\/$/, "")])}],
        relays: INDEXER_RELAYS,
      })
  }
}

export const deriveSpaceCandidates = () =>
  derived(
    [
      fromApp(
        $app =>
          $app.use(Events).all([{...getGroupRelayFilter(), authors: RELAY_MONITOR_PUBKEYS}]).$,
      ),
      spacePubkeysByUrl,
      bootstrapPubkeys,
    ],
    ([$reports, $spacePubkeysByUrl, $bootstrapPubkeys]) => {
      const follows = new Set($bootstrapPubkeys)
      const followedUrls = Array.from($spacePubkeysByUrl.entries())
        .filter(([, pubkeys]) => Array.from(pubkeys).some(pubkey => follows.has(pubkey)))
        .map(([url]) => url)

      return uniq([...getReportedUrls($reports), ...followedUrls])
    },
  )
