import {derived, get, writable} from "svelte/store"
import type {Readable} from "svelte/store"
import {Events} from "@welshman/app"
import {countBy, identity, intersection, partition, sortBy, uniqBy, without} from "@welshman/lib"
import type {MaybeAsync} from "@welshman/lib"
import {projectAsync, throttled} from "@welshman/store"
import type {EventsById} from "@welshman/store"
import {outbox} from "@welshman/util"
import type {Filter, TrustedEvent} from "@welshman/util"
import {combinePagers} from "@lib/pager"
import type {Pager} from "@lib/pager"
import {app} from "@app/core/app"
import {PLATFORM_RELAYS} from "@app/core/env"
import {relayLists, router} from "@app/core/plugins"
import {fromNetwork, fromSpace} from "@app/core/sources"
import type {SourceRole, Sourced} from "@app/core/sources"
import {getCompleteEvents, makeTimeline} from "@app/tools/feeds/timeline"
import type {Timeline} from "@app/tools/feeds/timeline"

// A group's spares are the relays it asks in place of ones that drop out of the feed
export type AuthorGroup = {authors: string[]; urls: string[]; spares: string[]; role: SourceRole}

export type AuthorFeedOptions = {
  // Hands each batch of groups to the feed as it's routed, and settles once every author has a place
  route: (onGroups: (groups: AuthorGroup[]) => void) => Promise<void>
  getFilters: (authors: string[]) => Filter[]
  at: number
  interval: number
  // Whether a timeline's first window counts what's stored, which draws it before the relay responds
  useCache: boolean
}

export type AuthorFeed = {events: Readable<Sourced[]>; older: Pager; stop: () => void}

type RelayTimeline = {timeline: Timeline; url: string; role: SourceRole}

// The relays the router would ask for an author's notes, leaving out any it won't use.
const getOutboxUrls = async (pubkey: string) => {
  const scenario = await router.get().resolve([outbox(pubkey)])

  return scenario.limit(Infinity).getUrls()
}

// The relay the most of `urls` name, where an open one wins a tie because it costs no new connection.
const pickRelay = (urls: string[]) => {
  const counts = countBy(identity, urls)
  const getScore = (url: string) => (counts.get(url) ?? 0) + (app.get().pool.has(url) ? 0.5 : 0)

  return sortBy(url => -getScore(url), counts.keys())[0]
}

// Relays picked one at a time until each list has `count` of its urls picked, or all it has.
const cover = (urlLists: string[][], count: number, chosen: string[] = []): string[] => {
  const candidates = urlLists
    .filter(urls => intersection(urls, chosen).length < Math.min(count, urls.length))
    .flatMap(urls => without(chosen, urls))

  return candidates.length > 0 ? cover(urlLists, count, [...chosen, pickRelay(candidates)]) : chosen
}

// Each relay is asked for every author who writes to it, and its spares give each of them one more relay.
const routeAuthors = async (authors: string[]): Promise<AuthorGroup[]> => {
  const outboxes = await Promise.all(
    authors.map(async pubkey => ({pubkey, urls: await getOutboxUrls(pubkey)})),
  )
  const chosen = cover(
    outboxes.map(({urls}) => urls),
    2,
  )

  return chosen.map((url): AuthorGroup => {
    const writers = outboxes.filter(({urls}) => urls.includes(url))

    return {
      authors: writers.map(({pubkey}) => pubkey),
      urls: [url],
      spares: cover(
        writers.map(({urls}) => without(chosen, urls)),
        1,
      ),
      role: "network",
    }
  })
}

const hasRelayList = (pubkey: string) => Boolean(relayLists.get().get(pubkey))

const loadRelayLists = (pubkeys: string[]) =>
  Promise.all(
    pubkeys.map(pubkey =>
      relayLists
        .get()
        .load(pubkey)
        .catch(error => console.error(error)),
    ),
  )

// Authors whose relay list is known are grouped first, so their groups ask while the rest look for a list.
export const groupAuthors = async (
  pubkeys: MaybeAsync<string[]>,
  onGroups: (groups: AuthorGroup[]) => void,
) => {
  const authors = await pubkeys

  if (PLATFORM_RELAYS.length > 0) {
    onGroups(await routeAuthors(authors))
  } else {
    // Relay lists are read by author, so the stored ones are read before deciding which are known
    await Promise.all(authors.map(pubkey => relayLists.get().index.read(pubkey)))

    const [known, unknown] = partition(hasRelayList, authors)

    onGroups(await routeAuthors(known))

    await loadRelayLists(unknown)

    onGroups(await routeAuthors(unknown.filter(hasRelayList)))
  }
}

// The values of a changing list of stores, as one store.
const collect = <T>(stores: Readable<Readable<T>[]>): Readable<T[]> =>
  derived(stores, ($stores, set) => {
    if ($stores.length > 0) {
      return derived($stores, values => values).subscribe(set)
    }

    set([])
  })

const readTimeline = ({url, role}: RelayTimeline, events: TrustedEvent[]) =>
  role === "space" ? fromSpace(url, events) : fromNetwork(events)

// An event read both from a space and from the network is the network's.
const mergeSourced = (sourced: Sourced[]) => {
  const [network, spaces] = partition(item => !item.url, sourced)

  return uniqBy(item => item.event.id, [...network, ...spaces])
}

// Each timeline releases what it has complete, and the feed starts at `at` and only reaches back, so nothing newer is released.
const mergeTimelines = (timelines: Readable<RelayTimeline[]>, at: number) => {
  const completeByTimeline = collect(
    derived(timelines, $timelines =>
      $timelines.map(relayTimeline =>
        derived(
          [relayTimeline.timeline.events, relayTimeline.timeline.floor],
          ([$events, $floor]) => readTimeline(relayTimeline, getCompleteEvents($events, $floor)),
        ),
      ),
    ),
  )

  // Timelines fill a page together, so the merged list redraws once for all of them
  const events = throttled(
    150,
    derived(completeByTimeline, $completeByTimeline =>
      mergeSourced($completeByTimeline.flat()).filter(item => item.event.created_at <= at),
    ),
  )

  const older = combinePagers(
    derived(timelines, $timelines => $timelines.map(({timeline}) => timeline.older)),
  )

  return {events, older}
}

export const makeAuthorFeed = ({
  route,
  getFilters,
  at,
  interval,
  useCache,
}: AuthorFeedOptions): AuthorFeed => {
  const controller = new AbortController()
  const timelines = writable<RelayTimeline[]>([])
  const grouped = writable(false)
  const merged = mergeTimelines(timelines, at)

  // An author list with no relays to ask means nothing to show, not a spinner that never stops.
  const status = derived(
    [grouped, timelines, merged.older.status],
    ([$grouped, $timelines, $status]) =>
      $grouped && $timelines.length === 0 ? "exhausted" : $status,
  )

  const older: Pager = {status, page: merged.older.page, settle: merged.older.settle}

  // A timeline loads its first window on its own, and the rest of the feed pages back only when scrolled.
  const addTimelines = (added: RelayTimeline[]) => {
    timelines.update($timelines => [...$timelines, ...added])
    added.forEach(({timeline}) => timeline.older.page().catch(error => console.error(error)))
  }

  const startTimelines = (group: AuthorGroup) => {
    const filters = getFilters(group.authors)
    const byUrl = app.get().use(Events).byIdByUrl(filters)

    const startTimeline = (url: string): RelayTimeline => ({
      url,
      role: group.role,
      timeline: makeTimeline({
        source: projectAsync(byUrl, ($byUrl): EventsById => $byUrl.get(url) ?? new Map()),
        url,
        filters,
        at,
        interval,
        useCache,
        // A relay that drops out of the feed hands its place to the group's next one
        onDrop: () => {
          const spare = group.spares.shift()

          if (spare && !controller.signal.aborted) {
            addTimelines([startTimeline(spare)])
          }
        },
      }),
    })

    return group.urls.map(startTimeline)
  }

  const addGroups = (groups: AuthorGroup[]) => {
    if (!controller.signal.aborted) {
      addTimelines(groups.flatMap(startTimelines))
    }
  }

  const start = async () => {
    await route(addGroups)

    grouped.set(true)
  }

  start().catch(error => console.error(error))

  const stop = () => {
    controller.abort()
    get(timelines).forEach(({timeline}) => timeline.stop())
  }

  return {events: merged.events, older, stop}
}
