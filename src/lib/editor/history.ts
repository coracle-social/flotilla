import {ms} from "@welshman/lib"
import type {Change} from "./change"
import type {State} from "./state"

// Typing is insert or delete, and joins the step before it. A composition is one step. Anything else is a step of its own.
export type EditKind = "insert" | "delete" | "composition" | "other"

// at is in milliseconds, as event timestamps are.
export type Edit = Change & {kind: EditKind; at: number}

// done holds the state before each step, undone the state before each undo. last is the edit that typing may continue.
export type History = {done: State[]; undone: State[]; last?: Edit}

export const emptyHistory: History = {done: [], undone: []}

const continues = (last: Edit | undefined, edit: Edit) => {
  // A composition is one step however long it takes, so the composer seals history when one starts.
  if (last?.kind === "composition" && edit.kind === "composition") {
    return true
  }

  // A pause of half a second ends a step, as CodeMirror's and ProseMirror's newGroupDelay does.
  if (last && edit.at - last.at <= ms(0.5)) {
    const isAdjacent = edit.from === edit.to && edit.from === last.from + last.insert.length

    if (edit.kind === "insert" && last.kind === "insert") {
      const startsWord = /\s$/.test(last.insert) && /^\S/.test(edit.insert)

      return isAdjacent && !startsWord
    }

    // Keyboards that compose each word commit the space after it outside the composition.
    if (edit.kind === "insert" && last.kind === "composition") {
      return isAdjacent && /^\s+$/.test(edit.insert)
    }

    if (edit.kind === "delete" && last.kind === "delete") {
      return edit.to === last.from || edit.from === last.from
    }
  }

  return false
}

export const record = (history: History, before: State, edit: Edit): History => ({
  done: continues(history.last, edit) ? history.done : [...history.done, before].slice(-200),
  undone: [],
  last: edit,
})

// The next edit starts a new step.
export const seal = (history: History): History =>
  history.last ? {...history, last: undefined} : history

export const undo = (history: History, current: State) => {
  const state = history.done.at(-1)

  if (state) {
    return {history: {done: history.done.slice(0, -1), undone: [...history.undone, current]}, state}
  }
}

export const redo = (history: History, current: State) => {
  const state = history.undone.at(-1)

  if (state) {
    return {history: {done: [...history.done, current], undone: history.undone.slice(0, -1)}, state}
  }
}

// Rewrites every step. The edit typing would continue is dropped, since its offsets may no longer hold.
export const mapHistory = (history: History, map: (state: State) => State): History => ({
  done: history.done.map(map),
  undone: history.undone.map(map),
})
