import {spec} from "@welshman/lib"
import type {ParsedRoomValue} from "@welshman/content"
import {Address, Pubkey} from "@welshman/util"
import {neventEncode} from "nostr-tools/nip19"
import type {Attachment} from "./draft"
import type {Entity} from "./entities"

// Lookups the app runs against what it has already loaded.
export type Names = {
  profile: (pubkey: string) => string | undefined
  room: (room: ParsedRoomValue) => string | undefined
}

const getKind = (mime: string) => {
  if (mime.startsWith("image/")) {
    return "image"
  }

  if (mime.startsWith("video/")) {
    return "video"
  }

  if (mime.startsWith("audio/")) {
    return "audio"
  }

  return "file"
}

// A long file name keeps its start and its extension.
const shortenName = (name: string) => {
  const extension = name.match(/\.[^.]{1,5}$/)?.[0] ?? ""

  return name.length > 24 ? name.slice(0, 20 - extension.length) + "…" + extension : name
}

// A NIP-19 string keeps its prefix, which says what it is, and its last characters, which tell it from others.
const shortenNip19 = (nip19: string) =>
  nip19.slice(0, nip19.indexOf("1") + 1) + "…" + nip19.slice(-4)

// Quotes show their NIP-19 string and files their name, both shortened.
export const labelEntities = (entities: Entity[], attachments: Attachment[], names: Names) =>
  entities.map(entity => {
    switch (entity.type) {
      case "profile": {
        const {pubkey} = entity.value

        return "@" + (names.profile(pubkey) ?? new Pubkey(pubkey).toNpub().slice(0, 10) + "…")
      }
      case "event":
        return shortenNip19(neventEncode(entity.value))
      case "address": {
        const {kind, pubkey, identifier, relays} = entity.value

        return shortenNip19(new Address(kind, pubkey, identifier, relays).toNaddr())
      }
      case "room":
        return "~" + (names.room(entity.value) ?? entity.value.room)
      case "command":
        return "/" + entity.value.command
      case "attachment": {
        const attachment = attachments.find(spec({id: entity.value.id}))

        return shortenName(attachment?.name || getKind(attachment?.mime ?? ""))
      }
    }
  })
