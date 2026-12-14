import {derived} from "svelte/store"
import {sortBy, uniq} from "@welshman/lib"
import {throttled} from "@welshman/store"
import {Profiles, RelayMemberLists, Rooms, Topics, createSearch, splitRoomKey} from "@welshman/app"
import type {Room} from "@welshman/app"
import type {CommandScopeTarget} from "@welshman/util"
import {labelEntities, type Entity, type Query} from "@lib/editor"
import {fromApp} from "@app/core/app"
import {relayLists} from "@app/core/plugins"
import {activeSpaceUrls} from "@app/core/user"
import {
  commands,
  createCommandSearch,
  getCommandByAddress,
  getCommandsForTarget,
} from "@app/areas/spaces/rooms/commands"
import {names} from "@app/components/editor/names"

// A row of the popup: the value its row shows, and what picking it puts in the text. A topic is plain text, with no entity.
export type Suggestion = {value: string; label: string; entity?: Entity}

export type SearchOptions = {
  url?: string
  commandTarget?: CommandScopeTarget
}

const toSuggestion = (value: string, entity: Entity): Suggestion => {
  const [label] = labelEntities([entity], [], names)

  return {value, label, entity: {...entity, start: 0, end: label.length}}
}

const toProfile = (pubkey: string) =>
  toSuggestion(pubkey, {
    type: "profile",
    value: {pubkey, relays: relayLists.get().writeUrls(pubkey).get()},
    start: 0,
    end: 0,
  })

const toRoom = (id: string) => {
  const [url, room] = splitRoomKey(id)

  return toSuggestion(id, {type: "room", value: {url, room}, start: 0, end: 0})
}

// The spec prefers a bare trigger, so qualify only where one would reach more than one executor.
const toCommand = (target: CommandScopeTarget, address: string) => {
  const command = getCommandByAddress(target.url ?? "", address)

  if (command) {
    const trigger = command.command() ?? ""
    const matches = getCommandsForTarget(target).filter(option => option.command() === trigger)
    const pubkey = matches.length > 1 ? command.author() : undefined

    return toSuggestion(address, {
      type: "command",
      value: {command: trigger, pubkey},
      start: 0,
      end: 0,
    })
  }
}

const deriveProfileSearch = (url = "") =>
  derived(
    [
      fromApp($app => $app.use(Profiles).getSearch()),
      throttled(
        800,
        fromApp($app => $app.use(RelayMemberLists).forUrl(url)),
      ),
    ],
    ([$profileSearch, $members]) => {
      const memberPubkeys = new Set($members?.pubkeys())

      return async (term: string, signal: AbortSignal) => {
        const pubkeys = await $profileSearch.searchValuesAsync(term, signal)

        return sortBy(pubkey => (memberPubkeys.has(pubkey) ? 0 : 1), pubkeys)
      }
    },
  )

const deriveRoomSearch = (url?: string) =>
  derived(
    [
      throttled(800, activeSpaceUrls),
      throttled(
        800,
        fromApp($app => $app.use(Rooms).byUrl.$),
      ),
    ],
    ([$activeSpaceUrls, $roomsByUrl]) => {
      const spaceUrls = uniq(url ? [url, ...$activeSpaceUrls] : $activeSpaceUrls)

      const options = spaceUrls.flatMap(spaceUrl =>
        ($roomsByUrl.get(spaceUrl) ?? []).map((room: Room) => ({
          id: room.id,
          h: room.h,
          name: room.meta?.name() ?? "",
        })),
      )

      return createSearch(options, {
        getValue: option => option.id,
        fuseOptions: {
          keys: ["name", "h"],
          threshold: 0.3,
          shouldSort: false,
        },
      })
    },
  )

const deriveTopicSearch = () =>
  derived(
    throttled(
      800,
      fromApp($app => $app.use(Topics).all.$),
    ),
    $topics =>
      createSearch($topics, {
        getValue: topic => topic.name,
        fuseOptions: {keys: ["name"], threshold: 0.4},
      }),
  )

const deriveCommandSearch = (target?: CommandScopeTarget) =>
  derived(throttled(800, commands.get().index.$), () =>
    target ? createCommandSearch(target) : undefined,
  )

export const deriveSearch = ({url, commandTarget}: SearchOptions) => {
  if (commandTarget?.url) {
    commands.get().ensureLoaded(commandTarget.url)
  }

  return derived(
    [
      deriveProfileSearch(url),
      deriveRoomSearch(url),
      deriveTopicSearch(),
      deriveCommandSearch(commandTarget),
    ],
    ([$searchProfiles, $roomSearch, $topicSearch, $commandSearch]) =>
      async ({trigger, term}: Query, signal: AbortSignal): Promise<Suggestion[]> => {
        if (term && trigger === "@") {
          const pubkeys = await $searchProfiles(term, signal)

          return pubkeys.slice(0, 5).map(toProfile)
        }

        if (term && trigger === "~") {
          return $roomSearch.searchValues(term).slice(0, 5).map(toRoom)
        }

        if (term && trigger === "#") {
          return $topicSearch
            .searchValues(term)
            .slice(0, 5)
            .map(name => ({value: name, label: "#" + name}))
        }

        if (term && trigger === "/" && commandTarget && $commandSearch) {
          return $commandSearch
            .searchValues(term)
            .slice(0, 5)
            .flatMap(address => toCommand(commandTarget, address) ?? [])
        }

        return []
      },
  )
}
