import {describe, expect, it} from "vitest"
import {
  emptyHistory,
  mapHistory,
  record,
  redo,
  seal,
  undo,
  type Edit,
  type History,
} from "../history"
import type {State} from "../state"

const state = (text: string): State => ({
  text,
  entities: [],
  selection: {start: text.length, end: text.length, direction: "none"},
})

const edit = (from: number, to: number, insert: string, kind: Edit["kind"], at: number): Edit => ({
  from,
  to,
  insert,
  kind,
  at,
})

// Types each insert at the end of the text, `gap` milliseconds apart.
const type = (inserts: string[], gap = 100) => {
  let history: History = emptyHistory
  let text = ""

  inserts.forEach((insert, i) => {
    history = record(
      history,
      state(text),
      edit(text.length, text.length, insert, "insert", i * gap),
    )
    text += insert
  })

  return history
}

describe("record", () => {
  it("joins typing into one step", () => {
    expect(type(["a", "b", "c"]).done).toEqual([state("")])
  })

  it("starts a step after a pause, at a new word, or away from the last insert", () => {
    expect(type(["a", "b"], 600).done).toHaveLength(2)
    expect(type(["a", " ", "b"]).done).toEqual([state(""), state("a ")])
    expect(record(type(["ab"]), state("ab"), edit(0, 0, "x", "insert", 50)).done).toHaveLength(2)
  })

  it("joins a run of Backspace, and a run of Delete", () => {
    const backspace = record(
      record(emptyHistory, state("abc"), edit(2, 3, "", "delete", 0)),
      state("ab"),
      edit(1, 2, "", "delete", 50),
    )
    const forward = record(
      record(emptyHistory, state("abc"), edit(0, 1, "", "delete", 0)),
      state("bc"),
      edit(0, 1, "", "delete", 50),
    )

    expect(backspace.done).toEqual([state("abc")])
    expect(forward.done).toEqual([state("abc")])
  })

  it("starts a step when typing turns to deleting", () => {
    expect(record(type(["a", "b"]), state("ab"), edit(1, 2, "", "delete", 200)).done).toHaveLength(
      2,
    )
  })

  it("joins a composition's updates, and the space a keyboard adds after it", () => {
    const composing = record(emptyHistory, state(""), edit(0, 0, "hel", "composition", 0))
    const composed = record(composing, state("hel"), edit(3, 3, "lo", "composition", 2000))
    const spaced = record(composed, state("hello"), edit(5, 5, " ", "insert", 2050))

    expect(spaced.done).toEqual([state("")])
    expect(record(composed, state("hello"), edit(5, 5, "x", "insert", 2050)).done).toHaveLength(2)
  })

  it("starts a step after seal", () => {
    expect(record(seal(type(["a"])), state("a"), edit(1, 1, "b", "insert", 50)).done).toHaveLength(
      2,
    )
  })
})

describe("undo and redo", () => {
  it("move a state between the stacks", () => {
    const undone = undo(type(["a"]), state("a"))
    const redone = undone && redo(undone.history, undone.state)

    expect(undone?.state).toEqual(state(""))
    expect(redone?.state).toEqual(state("a"))
    expect(redone?.history).toEqual({done: [state("")], undone: []})
  })

  it("clears redo when a new edit comes after an undo", () => {
    const undone = undo(type(["a"]), state("a"))
    const history = undone && record(undone.history, state(""), edit(0, 0, "x", "insert", 0))

    expect(history?.undone).toEqual([])
  })

  it("return nothing when there's nothing to undo or redo", () => {
    expect(undo(emptyHistory, state(""))).toBeUndefined()
    expect(redo(emptyHistory, state(""))).toBeUndefined()
  })
})

describe("mapHistory", () => {
  it("makes the next edit start a step, since the last edit's offsets may have moved", () => {
    const mapped = mapHistory(type(["a"]), s => s)

    expect(record(mapped, state("a"), edit(1, 1, "b", "insert", 50)).done).toHaveLength(2)
  })
})
