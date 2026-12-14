import {describe, expect, it} from "vitest"
import {insertEntities, mapEntities, widen} from "../entities"
import {profile, quote} from "./fixtures"

const text = "hi @alice ok"

const alice = profile(3, 9)

const map = (from: number, to: number, insert: string) =>
  mapEntities([alice], {from, to, insert}, text)

describe("mapEntities", () => {
  it("shifts an entity after an edit before it", () => {
    expect(map(0, 0, "X")).toEqual([profile(4, 10)])
  })

  it("keeps an entity before an edit", () => {
    expect(map(12, 12, "!")).toEqual([alice])
  })

  it("keeps text typed against either edge outside the entity", () => {
    expect(map(9, 9, "x")).toEqual([alice])
    expect(map(3, 3, "x")).toEqual([profile(4, 10)])
  })

  it("keeps an entity when a change around it leaves its label in place", () => {
    expect(map(0, 12, "yo @alice!!")).toEqual([alice])
  })

  it("drops an entity the change rewrote", () => {
    expect(map(3, 9, "@alicia")).toEqual([])
    expect(map(5, 5, "x")).toEqual([])
  })
})

describe("widen", () => {
  it("grows a deletion that cuts into an entity to take all of it", () => {
    expect(widen({from: 8, to: 9, insert: ""}, [alice])).toEqual({from: 3, to: 9, insert: ""})
    expect(widen({from: 0, to: 5, insert: ""}, [alice])).toEqual({from: 0, to: 9, insert: ""})
  })

  it("grows a replacement that cuts into entities on both sides", () => {
    const bob = profile(13, 17)

    expect(widen({from: 5, to: 15, insert: "x"}, [alice, bob])).toEqual({
      from: 3,
      to: 17,
      insert: "x",
    })
  })

  it("leaves an insertion and a change that doesn't cut into an entity alone", () => {
    expect(widen({from: 5, to: 5, insert: "x"}, [alice])).toEqual({from: 5, to: 5, insert: "x"})
    expect(widen({from: 9, to: 12, insert: ""}, [alice])).toEqual({from: 9, to: 12, insert: ""})
  })
})

describe("insertEntities", () => {
  it("keeps entities in order", () => {
    expect(insertEntities([profile(0, 2), profile(10, 12)], [profile(4, 6)])).toEqual([
      profile(0, 2),
      profile(4, 6),
      profile(10, 12),
    ])
  })

  it("replaces an entity the added one overlaps", () => {
    expect(insertEntities([profile(0, 6), profile(8, 10)], [quote(3, 9)])).toEqual([quote(3, 9)])
  })
})
