import {describe, expect, it} from "vitest"
import {naddrEncode, neventEncode, noteEncode, nprofileEncode, npubEncode} from "nostr-tools/nip19"
import {isProfile, parse, ParsedType} from "@welshman/content"
import {parseMarkdown} from "@welshman/content/markdown"
import type {Attachment, Draft} from "../draft"
import type {Entity} from "../entities"
import {fromEvent, toEvent, toWire} from "../event"
import {labelEntities} from "../labels"
import {readMarkdown} from "../markdown"
import {relabel} from "../state"
import {ALICE, BOB, NOTE, RELAY, attachment, profile, quote} from "./fixtures"

const draft = (text: string, entities: Entity[] = [], attachments: Attachment[] = []): Draft => ({
  text,
  entities,
  attachments,
})

const nprofile = nprofileEncode({pubkey: ALICE, relays: [RELAY]})

const nevent = neventEncode({id: NOTE, relays: [RELAY], author: BOB})

const naddr = naddrEncode({kind: 30023, pubkey: BOB, identifier: "post", relays: [RELAY]})

const IMAGE = "https://blossom.example/abc.png"

const IMETA = ["imeta", `url ${IMAGE}`, "m image/png", "x abc"]

const sunset: Attachment = {id: "1", name: "sunset.png", mime: "image/png", imeta: IMETA}

const room: Entity = {type: "room", value: {url: RELAY, room: "general"}, start: 0, end: 8}

describe("toEvent", () => {
  it("writes entities in place of their labels, with their tags", () => {
    const event = toEvent(
      draft("hi @alice see quote 1 here", [profile(3, 9, ALICE, [RELAY]), quote(14, 21)]),
    )

    expect(event).toEqual({
      content: `hi nostr:${nprofile} see nostr:${nevent} here`,
      tags: [
        ["p", ALICE, RELAY],
        ["q", NOTE, RELAY, BOB],
      ],
    })
  })

  it("writes a profile without relays as an npub, and tags a person once", () => {
    const event = toEvent(draft("@alice @alice", [profile(0, 6), profile(7, 13)]))

    expect(event).toEqual({
      content: `nostr:${npubEncode(ALICE)} nostr:${npubEncode(ALICE)}`,
      tags: [["p", ALICE, ""]],
    })
  })

  it("tags each topic once, in lower case", () => {
    expect(toEvent(draft("#Nostr and #nostr")).tags).toEqual([["t", "nostr"]])
  })

  it("tags an entity that's only text, and none inside code", () => {
    expect(toEvent(draft(`see nostr:${noteEncode(NOTE)}`)).tags).toEqual([["q", NOTE, ""]])
    expect(toEvent(draft("```\nnostr:" + npubEncode(ALICE) + "\n```")).tags).toEqual([])
  })

  it("writes an attachment's URL and imeta tag while it's in the text", () => {
    expect(toEvent(draft("look sunset.png", [attachment(5, 15, "1")], [sunset]))).toEqual({
      content: `look ${IMAGE}`,
      tags: [IMETA],
    })
    expect(toEvent(draft("look", [], [sunset])).tags).toEqual([])
  })

  it("tags a file once when two uploads of it share a URL", () => {
    const again = {...sunset, id: "2"}
    const twice = [attachment(0, 10, "1"), attachment(11, 21, "2")]

    expect(toEvent(draft("sunset.png sunset.png", twice, [sunset, again]))).toEqual({
      content: `${IMAGE} ${IMAGE}`,
      tags: [IMETA],
    })
    expect(toEvent(draft("sunset.png", [attachment(0, 10, "2")], [sunset, again])).tags).toEqual([
      IMETA,
    ])
  })

  it("keeps text typed against an entity from running into it", () => {
    const attachments = [sunset]

    expect(toEvent(draft("sunset.png?", [attachment(0, 10, "1")], attachments))).toEqual({
      content: `${IMAGE} ?`,
      tags: [IMETA],
    })
    expect(toEvent(draft("~Generals", [room])).content).toBe(`${RELAY}'general s`)
    expect(
      toEvent(draft("/ping,", [{type: "command", value: {command: "ping"}, start: 0, end: 5}]))
        .content,
    ).toBe("/ping ,")
    expect(
      toEvent(draft("/ping@", [{type: "command", value: {command: "ping"}, start: 0, end: 5}]))
        .content,
    ).toBe("/ping@")
    expect(toEvent(draft("@alice2", [profile(0, 6)])).tags).toEqual([["p", ALICE, ""]])
    expect(toEvent(draft("#nostr@alice", [profile(6, 12)])).tags).toEqual([
      ["p", ALICE, ""],
      ["t", "nostr"],
    ])
  })

  it("writes an image in markdown's syntax with its URL against the closing parenthesis", () => {
    const content = `![](${IMAGE})`

    expect(toEvent(draft("![](sunset.png)", [attachment(4, 14, "1")], [sunset]))).toEqual({
      content,
      tags: [IMETA],
    })
    expect(fromEvent({content, tags: [IMETA]}).entities).toEqual([
      attachment(4, 4 + IMAGE.length, IMAGE),
    ])
  })

  it("leaves punctuation that doesn't run into an entity where it is", () => {
    expect(toEvent(draft("@alice, hi", [profile(0, 6)])).content).toBe(
      `nostr:${npubEncode(ALICE)}, hi`,
    )
  })

  // EDT-2: toWire pads the mention against "_", and "_ nostr:npub1… _" isn't emphasis
  it.fails("keeps a mention that Mod+I wraps in underscores inside the article's emphasis", () => {
    const {content} = toEvent(draft("_@alice_", [profile(1, 7)]), readMarkdown)
    const [paragraph] = parseMarkdown({content}).children

    expect(paragraph).toMatchObject({
      children: [
        {type: "em", children: [{type: "mark"}, {type: ParsedType.Profile}, {type: "mark"}]},
      ],
    })
  })

  it("keeps a mention against an underscore whole in a note, whose parser reads _nostr as a word", () => {
    const {content} = toEvent(draft("_@alice_", [profile(1, 7)]))
    const mention = parse({content}).find(isProfile)

    expect(mention?.raw).toBe(`nostr:${npubEncode(ALICE)}`)
  })

  it("writes rooms and commands without tags", () => {
    const command: Entity = {
      type: "command",
      value: {command: "roll", pubkey: BOB},
      start: 0,
      end: 5,
    }

    expect(toEvent(draft("/roll ~General", [command, {...room, start: 6, end: 14}]))).toEqual({
      content: `/roll@${npubEncode(BOB)} ${RELAY}'general`,
      tags: [],
    })
  })
})

describe("toWire", () => {
  it("writes the entities inside a range, and keeps the label of a file that's still uploading", () => {
    const uploading: Attachment = {id: "2", name: "clip.mov", mime: "video/quicktime"}
    const entities = [profile(0, 6), attachment(7, 15, "2"), attachment(16, 26, "1")]
    const text = "@alice clip.mov sunset.png"

    expect(toWire(draft(text, entities, [sunset, uploading]), 7, 26)).toBe(`clip.mov ${IMAGE}`)
  })
})

describe("fromEvent", () => {
  it("finds entities after leading whitespace and keeps a quote inside its line", () => {
    const content = `  see nostr:${nevent} and nostr:${nprofile}`
    const seeded = fromEvent({content, tags: []})
    const quoteEnd = 12 + nevent.length

    expect(seeded.text).toBe(content)
    expect(seeded.entities).toEqual([
      quote(6, quoteEnd),
      profile(quoteEnd + 5, content.length, ALICE, [RELAY]),
    ])
    expect(toEvent(seeded).content).toBe(content.trim())
  })

  // EDT-4: the note parser reads ")text" into the URL, so the image loses its imeta tag
  it.fails("finds an image in markdown's syntax with text against its closing parenthesis", () => {
    expect(fromEvent({content: `![](${IMAGE})text`, tags: [IMETA]}).entities).toEqual([
      attachment(4, 4 + IMAGE.length, IMAGE),
    ])
  })

  it("finds nothing in blank content, though the parser would read the alt tag", () => {
    expect(
      fromEvent({content: " ", tags: [["alt", `nostr:${npubEncode(ALICE)}`]]}).entities,
    ).toEqual([])
  })

  it("keeps the imeta tag of media in the event", () => {
    const event = {content: `look ${IMAGE}`, tags: [IMETA]}
    const seeded = fromEvent(event)

    expect(seeded.attachments).toEqual([
      {id: IMAGE, name: "abc.png", mime: "image/png", imeta: IMETA},
    ])
    expect(toEvent(seeded)).toEqual(event)
  })

  it("survives labelling, so editing an event and saving it unchanged gives the same event", () => {
    const content = `hi nostr:${nprofile} read nostr:${naddr} in ${RELAY}'general #Nostr`
    const seeded = fromEvent({content, tags: []})
    const labels = labelEntities(seeded.entities, seeded.attachments, {
      profile: () => "alice",
      room: () => "General",
    })
    const state = relabel({...seeded, selection: {start: 0, end: 0, direction: "none"}}, labels)

    expect(state.text).toBe(`hi @alice read naddr1…${naddr.slice(-4)} in ~General #Nostr`)
    expect(toEvent({...seeded, ...state})).toEqual({
      content,
      tags: [
        ["p", ALICE, RELAY],
        ["a", `30023:${BOB}:post`, RELAY],
        ["t", "nostr"],
      ],
    })
  })
})
