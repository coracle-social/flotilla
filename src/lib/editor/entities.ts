import {sortBy} from "@welshman/lib"
import type {
  AddressPointer,
  EventPointer,
  ParsedCommandValue,
  ParsedRoomValue,
  ProfilePointer,
} from "@welshman/content"
import type {Change} from "./change"

// A range of the text that stands for something else, whose text is its label. A text's entities are in order and don't overlap.
export type Entity = {start: number; end: number} & (
  | {type: "profile"; value: ProfilePointer}
  | {type: "event"; value: EventPointer}
  | {type: "address"; value: AddressPointer}
  | {type: "room"; value: ParsedRoomValue}
  | {type: "command"; value: ParsedCommandValue}
  | {type: "attachment"; value: {id: string}}
)

// A change that removes part of an entity grows to take all of it, so an entity is deleted or replaced as one piece.
export const widen = (change: Change, entities: Entity[]): Change => {
  let {from, to} = change

  if (change.from < change.to) {
    for (const entity of entities) {
      if (entity.start < change.from && entity.end > change.from) {
        from = entity.start
      }

      if (entity.start < change.to && entity.end > change.to) {
        to = entity.end
      }
    }
  }

  return {from, to, insert: change.insert}
}

// Entities move with the text around them. One the change reaches into survives only if the change left its label where it was, as an IME rewriting a word can.
export const mapEntities = (entities: Entity[], change: Change, before: string) => {
  const delta = change.insert.length - (change.to - change.from)
  const mapped: Entity[] = []

  for (const entity of entities) {
    const label = before.slice(entity.start, entity.end)
    const offset = entity.start - change.from

    if (entity.end <= change.from) {
      mapped.push(entity)
    } else if (entity.start >= change.to) {
      mapped.push({...entity, start: entity.start + delta, end: entity.end + delta})
    } else if (offset >= 0 && entity.end <= change.to && change.insert.startsWith(label, offset)) {
      mapped.push(entity)
    }
  }

  return mapped
}

// Adds entities to a text's entities in order. An added entity replaces any it overlaps.
export const insertEntities = (entities: Entity[], added: Entity[]) => {
  const kept = entities.filter(
    entity => !added.some(other => other.start < entity.end && entity.start < other.end),
  )

  return sortBy(entity => entity.start, [...kept, ...added])
}

const OBJECT = "\uFFFC"

// The text with each entity's label replaced by object replacement characters, so no syntax is found inside or across one.
export const mask = (text: string, entities: Entity[]) => {
  let masked = ""
  let position = 0

  for (const {start, end} of entities) {
    masked += text.slice(position, start) + OBJECT.repeat(end - start)
    position = end
  }

  return masked + text.slice(position)
}
