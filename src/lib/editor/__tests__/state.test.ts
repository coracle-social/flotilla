import {describe, expect, it} from "vitest"
import {applyChange, relabel, type State} from "../state"
import {BOB, profile} from "./fixtures"

const caret = (offset: number) => ({start: offset, end: offset, direction: "none" as const})

describe("applyChange", () => {
  it("moves a caret inside the replaced range to the end of the insert", () => {
    const state: State = {text: "hello world", entities: [], selection: caret(8)}
    const next = applyChange(state, {from: 6, to: 11, insert: "you"})

    expect(next.text).toBe("hello you")
    expect(next.selection).toEqual(caret(9))
  })

  it("moves a caret past text inserted where it is", () => {
    const state: State = {text: "ab", entities: [], selection: caret(1)}

    expect(applyChange(state, {from: 1, to: 1, insert: "image 1"}).selection).toEqual(caret(8))
  })
})

describe("relabel", () => {
  const state: State = {
    text: "hi @npub1aaaa… and @npub1bbbb… ok",
    entities: [profile(3, 14), profile(19, 30, BOB)],
    selection: caret(33),
  }

  it("rewrites every label and shifts what follows each", () => {
    const next = relabel(state, ["@alice", "@bob"])

    expect(next.text).toBe("hi @alice and @bob ok")
    expect(next.entities).toEqual([profile(3, 9), profile(14, 18, BOB)])
    expect(next.selection).toEqual(caret(21))
  })

  it("moves a caret inside an entity to its end", () => {
    expect(relabel({...state, selection: caret(22)}, ["@alice", "@bob"]).selection).toEqual(
      caret(18),
    )
  })

  it("returns the same state when no label changed", () => {
    expect(relabel(state, ["@npub1aaaa…", "@npub1bbbb…"])).toBe(state)
  })
})
