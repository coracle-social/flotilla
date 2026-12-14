import type {Change} from "./change"
import type {Draft} from "./draft"
import {mapEntities} from "./entities"

export type Selection = {start: number; end: number; direction: "forward" | "backward" | "none"}

// What the composer shows, which undo restores.
export type State = Pick<Draft, "text" | "entities"> & {selection: Selection}

// An offset inside the replaced range, or a caret where text is inserted, moves to the end of the inserted text.
const mapOffset = (offset: number, change: Change) => {
  if (offset < change.from) {
    return offset
  }

  if (offset >= change.to) {
    return offset + change.insert.length - (change.to - change.from)
  }

  return change.from + change.insert.length
}

export const applyChange = (state: State, change: Change): State => {
  const text = state.text.slice(0, change.from) + change.insert + state.text.slice(change.to)
  const entities = mapEntities(state.entities, change, state.text)
  const {start, end, direction} = state.selection

  return {
    text,
    entities,
    selection: {start: mapOffset(start, change), end: mapOffset(end, change), direction},
  }
}

// Rewrites each entity's text to its label. An offset inside an entity moves to the entity's end.
export const relabel = (state: State, labels: string[]): State => {
  if (
    state.entities.every((entity, i) => state.text.slice(entity.start, entity.end) === labels[i])
  ) {
    return state
  }

  let text = ""
  let position = 0

  const entities = state.entities.map((entity, i) => {
    text += state.text.slice(position, entity.start)

    const start = text.length

    text += labels[i]
    position = entity.end

    return {...entity, start, end: text.length}
  })

  text += state.text.slice(position)

  const mapLabelOffset = (offset: number) => {
    let mapped = offset

    for (const [i, entity] of state.entities.entries()) {
      if (entity.end <= offset) {
        mapped += entities[i].end - entities[i].start - (entity.end - entity.start)
      } else if (entity.start < offset) {
        return entities[i].end
      }
    }

    return mapped
  }

  const {start, end, direction} = state.selection

  return {
    text,
    entities,
    selection: {start: mapLabelOffset(start), end: mapLabelOffset(end), direction},
  }
}
