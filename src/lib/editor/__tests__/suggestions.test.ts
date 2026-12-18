import {sleep} from "@welshman/lib"
import {expect, it, vi} from "vitest"
import {createComposer} from "../composer"
import {createSuggestions, type Suggestions} from "../suggestions"

it("keeps a query closed once a plain-text pick leaves it at the caret, and opens the next", async () => {
  const textarea = new EventTarget() as HTMLTextAreaElement
  const composer = createComposer({
    names: {profile: () => undefined, room: () => undefined},
    draft: {text: "loving #bit", entities: [], attachments: []},
  })
  const suggest = createSuggestions<string>({
    source: composer,
    triggers: ["#"],
    search: async () => ["bitcoin"],
    onPick: (name, query) => composer.insert("#" + name, [], query),
  })

  let popup: Suggestions<string> | undefined

  vi.stubGlobal("document", {activeElement: textarea})
  suggest.subscribe(next => {
    popup = next
  })
  suggest.attach(textarea)
  await sleep(150)
  suggest.pick(0)
  await sleep(150)

  expect(composer.getDraft().text).toBe("loving #bitcoin")
  expect(popup).toEqual({items: [], index: 0})

  composer.insert(" #b")
  await sleep(150)

  expect(popup).toMatchObject({query: {start: 16, term: "b"}, items: ["bitcoin"]})
})

it("searches the open query again when asked, so a match that arrives later shows", async () => {
  const textarea = new EventTarget() as HTMLTextAreaElement
  const composer = createComposer({
    names: {profile: () => undefined, room: () => undefined},
    draft: {text: "hi @bo", entities: [], attachments: []},
  })
  const profiles: string[] = []
  const suggest = createSuggestions<string>({
    source: composer,
    triggers: ["@"],
    search: async () => [...profiles],
    onPick: () => undefined,
  })

  let popup: Suggestions<string> | undefined

  vi.stubGlobal("document", {activeElement: textarea})
  suggest.subscribe(next => {
    popup = next
  })
  suggest.attach(textarea)
  await sleep(150)

  expect(popup?.items).toEqual([])

  profiles.push("bob")
  suggest.refresh()
  await sleep(150)

  expect(popup).toMatchObject({query: {term: "bo"}, items: ["bob"]})
})
