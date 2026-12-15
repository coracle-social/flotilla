import {nth, spec, uniqBy} from "@welshman/lib"
import {
  isAddress,
  isEvent,
  isProfile,
  isTopic,
  parse,
  ParsedType,
  type Parsed,
} from "@welshman/content"
import {Address, Pubkey, renderCommandInvocation, type EventContent} from "@welshman/util"
import {neventEncode} from "nostr-tools/nip19"
import type {Attachment, Draft} from "./draft"
import type {Entity} from "./entities"

// An imeta tag's entries are "key value" strings.
const getField = (imeta: string[], key: string) =>
  imeta.find(entry => entry.startsWith(key + " "))?.slice(key.length + 1)

const encode = (entity: Entity, label: string, attachments: Attachment[]) => {
  switch (entity.type) {
    case "profile": {
      const profile = new Pubkey(entity.value.pubkey, entity.value.relays)

      return "nostr:" + (profile.relays.length ? profile.toNprofile() : profile.toNpub())
    }
    case "event":
      return "nostr:" + neventEncode(entity.value)
    case "address": {
      const {kind, pubkey, identifier, relays} = entity.value

      return "nostr:" + new Address(kind, pubkey, identifier, relays).toNaddr()
    }
    case "room":
      return `${entity.value.url}'${entity.value.room}`
    case "command":
      return renderCommandInvocation(entity.value.command, entity.value.pubkey)
    case "attachment": {
      const imeta = attachments.find(spec({id: entity.value.id}))?.imeta

      // A file that's still uploading has no URL, so a copy of it keeps its label.
      return (imeta && getField(imeta, "url")) || label
    }
  }
}

// The characters that would run on into an entity's wire form, by the parser's rules for links, room names, command triggers and bech32. A link never ends in a parenthesis, and an '@' after a trigger starts its qualifier.
const getContinuation = (entity: Entity) => {
  switch (entity.type) {
    case "attachment":
      return /[^\s)]/
    case "room":
      return /[-\w]/
    case "command":
      return /[^\s@]/
    default:
      return /\w/
  }
}

// The text between two offsets, with each entity's label replaced by what it stands for. A space keeps text typed against an entity from running into it.
export const toWire = ({text, entities, attachments}: Draft, from = 0, to = text.length) => {
  let wire = ""
  let position = from

  for (const entity of entities) {
    if (entity.start >= from && entity.end <= to) {
      const label = text.slice(entity.start, entity.end)
      const next = entity.end < to ? text[entity.end] : ""

      wire += text.slice(position, entity.start)

      if (/\w/.test(wire.at(-1) ?? "")) {
        wire += " "
      }

      wire += encode(entity, label, attachments)

      if (getContinuation(entity).test(next)) {
        wire += " "
      }

      position = entity.end
    }
  }

  return wire + text.slice(position, to)
}

// Tags come from the content as the renderer reads it, so a mention the composer didn't catch still gets its tag, and one in code gets none.
const getTags = (content: string, parsed: Parsed[], attachments: Attachment[]) => {
  const imetas: string[][] = []

  const profiles = parsed
    .filter(isProfile)
    .map(({value}) => ["p", value.pubkey, value.relays?.[0] ?? ""])

  const events = parsed.filter(isEvent).map(({value}) => {
    const tag = ["q", value.id, value.relays?.[0] ?? ""]

    if (value.author) {
      tag.push(value.author)
    }

    return tag
  })

  const addresses = parsed.filter(isAddress).map(({value}) => {
    const address = new Address(value.kind, value.pubkey, value.identifier)

    return ["a", address.toString(), value.relays?.[0] ?? ""]
  })

  for (const {imeta} of attachments) {
    if (imeta) {
      const url = getField(imeta, "url")

      if (url && content.includes(url)) {
        imetas.push(imeta)
      }
    }
  }

  const topics = parsed.filter(isTopic).map(({value}) => ["t", value.toLowerCase()])

  return [
    ...uniqBy(nth(1), profiles),
    ...uniqBy(nth(1), events),
    ...uniqBy(nth(1), addresses),
    ...uniqBy(imeta => getField(imeta, "url"), imetas),
    ...uniqBy(nth(1), topics),
  ]
}

// The content and its tags, read as a note unless read says otherwise, as readMarkdown does for an article.
export const toEvent = (
  draft: Draft,
  read = (content: string): Parsed[] => parse({content}),
): EventContent => {
  const content = toWire(draft).trim()

  return {content, tags: getTags(content, read(content), draft.attachments)}
}

// Each profile, event, address, room and command the renderer would show becomes an entity, and a link with an imeta tag becomes an attachment that keeps it.
export const fromEvent = ({content, tags}: EventContent): Draft => {
  const imetas = tags.filter(spec(["imeta"]))
  const entities: Entity[] = []
  const attachments: Attachment[] = []

  // The parser reads the trimmed content, and falls back to the alt tag when there's none.
  const parsed = content.trim() ? parse({content, tags}) : []

  let start = content.length - content.trimStart().length

  for (const piece of parsed) {
    const end = start + piece.raw.length

    switch (piece.type) {
      case ParsedType.Profile:
        entities.push({type: "profile", value: piece.value, start, end})
        break
      case ParsedType.Event:
        entities.push({type: "event", value: piece.value, start, end})
        break
      case ParsedType.Address:
        entities.push({type: "address", value: piece.value, start, end})
        break
      case ParsedType.Room:
        entities.push({type: "room", value: piece.value, start, end})
        break
      case ParsedType.Command:
        entities.push({type: "command", value: piece.value, start, end})
        break
      case ParsedType.Link: {
        const imeta = imetas.find(tag => getField(tag, "url") === piece.raw)

        if (imeta) {
          const name = getField(imeta, "name") ?? piece.value.url.pathname.split("/").at(-1) ?? ""

          attachments.push({id: piece.raw, name, mime: getField(imeta, "m") ?? "", imeta})
          entities.push({type: "attachment", value: {id: piece.raw}, start, end})
        }
      }
    }

    start = end
  }

  return {text: content, entities, attachments: uniqBy(attachment => attachment.id, attachments)}
}
