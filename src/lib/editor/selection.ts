import type {Entity} from "./entities"
import type {Selection} from "./state"

// The end of a selection that moves with the keys, which is the caret when nothing is selected.
export const getFocus = ({start, end, direction}: Selection) =>
  direction === "backward" ? start : end

const getEnclosing = (entities: Entity[], offset: number) =>
  entities.find(entity => entity.start < offset && offset < entity.end)

// Moves selection ends out of entities. The focus crosses an entity in the direction it came from lastFocus, or goes to the nearer edge, and the anchor moves outward so the whole entity is selected.
export const snap = (selection: Selection, entities: Entity[], lastFocus: number): Selection => {
  const focus = getFocus(selection)
  const anchor = selection.direction === "backward" ? selection.end : selection.start
  const focusEntity = getEnclosing(entities, focus)
  const anchorEntity = getEnclosing(entities, anchor)

  let nextFocus = focus
  let nextAnchor = anchor

  if (focusEntity) {
    if (lastFocus <= focusEntity.start) {
      nextFocus = focusEntity.end
    } else if (lastFocus >= focusEntity.end) {
      nextFocus = focusEntity.start
    } else if (focus - focusEntity.start < focusEntity.end - focus) {
      nextFocus = focusEntity.start
    } else {
      nextFocus = focusEntity.end
    }
  }

  if (anchor === focus) {
    nextAnchor = nextFocus
  } else if (anchorEntity) {
    nextAnchor = nextFocus > anchor ? anchorEntity.start : anchorEntity.end
  }

  if (nextFocus !== focus || nextAnchor !== anchor) {
    return {
      start: Math.min(nextAnchor, nextFocus),
      end: Math.max(nextAnchor, nextFocus),
      direction: nextFocus < nextAnchor ? "backward" : "forward",
    }
  }

  return selection
}
