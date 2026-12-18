import {describe, expect, it} from "vitest"
import {createComposer} from "../composer"
import {fromEvent, toEvent} from "../event"
import type {Names} from "../labels"
import {embedImage, readMarkdown} from "../markdown"
import {ALICE, profile} from "./fixtures"

const names: Names = {profile: () => "alice", room: () => undefined}

describe("patch", () => {
  it("makes several changes at once, keeping an entity between them whole", () => {
    const composer = createComposer({
      names,
      draft: {text: "hi @alice there", entities: [profile(3, 9, ALICE)], attachments: []},
    })

    const isPatched = composer.patch(() => ({
      changes: [
        {from: 15, to: 15, insert: "**"},
        {from: 0, to: 0, insert: "**"},
      ],
    }))

    expect(isPatched).toBe(true)
    expect(composer.getDraft()).toMatchObject({
      text: "**hi @alice there**",
      entities: [profile(5, 11, ALICE)],
    })
    expect(composer.patch(() => undefined)).toBe(false)
  })

  it("makes no edit from a patch without changes, and leaves the selection where it was", () => {
    const composer = createComposer({names, draft: {text: "hello", entities: [], attachments: []}})

    expect(composer.patch(() => ({changes: []}))).toBe(false)
    expect(composer.patch(() => ({changes: [], selection: {start: 1, end: 3}}))).toBe(false)
    expect(composer.getDraft().text).toBe("hello")

    const isPatched = composer.patch(({selection}) => ({
      changes: [{from: selection.start, to: selection.start, insert: "!"}],
    }))

    expect(isPatched).toBe(true)
    expect(composer.getDraft().text).toBe("hello!")
  })
})

describe("options", () => {
  it("embeds an image in markdown, and takes the embedding out with the file", () => {
    const composer = createComposer({names, embed: embedImage})

    composer.addAttachment({id: "1", name: "sunset.png", mime: "image/png"})
    composer.addAttachment({id: "2", name: "notes.pdf", mime: "application/pdf"})

    expect(composer.getDraft().text).toBe("![](sunset.png) notes.pdf")

    composer.remove({type: "attachment", value: {id: "1"}, start: 4, end: 14})

    expect(composer.getDraft().text).toBe(" notes.pdf")
  })

  // EDT-4: "![](a.png)![](b.png)" reads as one URL, so editing the article loses both images
  it.fails("keeps images added together apart, so editing the article finds both", () => {
    const composer = createComposer({names, embed: embedImage})
    const files = ["a", "b"].map(id => ({id, name: `${id}.png`, mime: "image/png"}))

    files.forEach(composer.addAttachment)
    files.forEach(file =>
      composer.updateAttachment({...file, imeta: ["imeta", `url https://x.example/${file.name}`]}),
    )

    const event = toEvent(composer.getDraft(), readMarkdown)
    const edited = fromEvent(event)

    expect(edited.attachments).toHaveLength(2)
    expect(toEvent(edited, readMarkdown)).toEqual(event)
  })
})

describe("line breaks", () => {
  it("opens a draft with every line break as a textarea reads it, keeping entities on their labels", () => {
    const composer = createComposer({
      names,
      draft: {text: "a\r\nb\r@alice", entities: [profile(5, 11, ALICE)], attachments: []},
    })

    expect(composer.getDraft()).toMatchObject({
      text: "a\nb\n@alice",
      entities: [profile(4, 10, ALICE)],
    })
  })

  it("inserts text with every line break as a textarea reads it, keeping entities on their labels", () => {
    const composer = createComposer({names})

    composer.insert("a\r\n@alice", [profile(3, 9, ALICE)])

    expect(composer.getDraft()).toMatchObject({
      text: "a\n@alice",
      entities: [profile(2, 8, ALICE)],
    })
  })
})
