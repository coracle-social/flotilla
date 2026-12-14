import {describe, expect, it} from "vitest"
import {diff} from "../change"

describe("diff", () => {
  it("places an insertion into a run of repeated characters at the caret", () => {
    expect(diff("aa", "aaa", 2)).toEqual({from: 1, to: 1, insert: "a"})
    expect(diff("aa", "aaa", 3)).toEqual({from: 2, to: 2, insert: "a"})
  })

  it("places a deletion from a run of repeated characters at the caret", () => {
    expect(diff("abb", "ab", 1)).toEqual({from: 1, to: 2, insert: ""})
  })

  it("finds the smallest change when the caret isn't at the end of it", () => {
    expect(diff("dont @alice ", "don't @alice ", 13)).toEqual({from: 3, to: 3, insert: "'"})
  })

  it("finds a replacement", () => {
    expect(diff("hello world", "hello there", 11)).toEqual({from: 6, to: 11, insert: "there"})
  })

  it("finds no change between equal texts", () => {
    expect(diff("same", "same", 2)).toBeUndefined()
  })
})
