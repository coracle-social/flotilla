import {describe, expect, it} from "vitest"
import {getFocus, snap} from "../selection"
import type {Selection} from "../state"
import {profile} from "./fixtures"

// "hi @alice x", with the mention from 3 to 9.
const alice = profile(3, 9)

const caret = (offset: number): Selection => ({start: offset, end: offset, direction: "none"})

describe("snap", () => {
  it("moves a caret across an entity in the direction it travelled", () => {
    expect(snap(caret(8), [alice], 9)).toEqual({start: 3, end: 3, direction: "forward"})
    expect(snap(caret(4), [alice], 3)).toEqual({start: 9, end: 9, direction: "forward"})
  })

  it("moves a caret that jumped into an entity to the nearer edge", () => {
    expect(snap(caret(5), [alice], 5).start).toBe(3)
    expect(snap(caret(7), [alice], 7).start).toBe(9)
  })

  it("extends a selection to take the whole entity at either end", () => {
    const backward: Selection = {start: 8, end: 9, direction: "backward"}
    const forward: Selection = {start: 5, end: 11, direction: "forward"}

    expect(snap(backward, [alice], 9)).toEqual({start: 3, end: 9, direction: "backward"})
    expect(snap(forward, [alice], 11)).toEqual({start: 3, end: 11, direction: "forward"})
  })

  it("returns the same selection when no end is inside an entity", () => {
    const selection = caret(9)

    expect(snap(selection, [alice], 10)).toBe(selection)
  })
})

describe("getFocus", () => {
  it("is the end that moves", () => {
    expect(getFocus({start: 1, end: 4, direction: "backward"})).toBe(1)
    expect(getFocus({start: 1, end: 4, direction: "forward"})).toBe(4)
  })
})
