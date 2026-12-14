import {describe, expect, it} from "vitest"
import type {Entity} from "../entities"
import {findQuery} from "../query"
import {profile} from "./fixtures"

const find = (text: string, caret = text.length, entities: Entity[] = []) =>
  findQuery(text, caret, entities, ["@", "~", "/"])

describe("findQuery", () => {
  it("finds the trigger and the term up to the caret", () => {
    expect(find("hi @al")).toEqual({trigger: "@", term: "al", start: 3, end: 6})
    expect(find("hi @alice", 6)).toEqual({trigger: "@", term: "al", start: 3, end: 6})
    expect(find("~gen")).toEqual({trigger: "~", term: "gen", start: 0, end: 4})
    expect(find("hi\n@")).toEqual({trigger: "@", term: "", start: 3, end: 4})
  })

  it("needs whitespace or the start of the text before a trigger", () => {
    expect(find("me@al")).toBeUndefined()
    expect(find("hi @al x")).toBeUndefined()
  })

  it("finds / only at the start of the text", () => {
    expect(find("/ro")).toEqual({trigger: "/", term: "ro", start: 0, end: 3})
    expect(find("hi /ro")).toBeUndefined()
  })

  it("finds no query that starts inside an entity", () => {
    expect(find("@alicex", 7, [profile(0, 6)])).toBeUndefined()
    expect(find("@alice @", 8, [profile(0, 6)])).toEqual({
      trigger: "@",
      term: "",
      start: 7,
      end: 8,
    })
  })

  it("finds only the triggers it was given", () => {
    expect(findQuery("~gen", 4, [], ["@"])).toBeUndefined()
  })
})
