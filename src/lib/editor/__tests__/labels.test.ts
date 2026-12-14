import {describe, expect, it} from "vitest"
import {naddrEncode, neventEncode, npubEncode} from "nostr-tools/nip19"
import type {Attachment} from "../draft"
import type {Entity} from "../entities"
import {labelEntities, type Names} from "../labels"
import {ALICE, BOB, NOTE, RELAY, attachment, profile, quote} from "./fixtures"

const names: Names = {
  profile: pubkey => (pubkey === ALICE ? "alice" : undefined),
  room: room => (room.room === "general" ? "General" : undefined),
}

const file = (id: string, name: string, mime = "image/png"): Attachment => ({id, name, mime})

const label = (entities: Entity[], attachments: Attachment[] = []) =>
  labelEntities(entities, attachments, names)

const each = (attachments: Attachment[]) => attachments.map(({id}, i) => attachment(i, i + 1, id))

describe("labelEntities", () => {
  it("names a loaded profile, and shortens the npub of one that isn't", () => {
    expect(label([profile(0, 1), profile(1, 2, BOB)])).toEqual([
      "@alice",
      "@" + npubEncode(BOB).slice(0, 10) + "…",
    ])
  })

  it("shows a quote's NIP-19 string by its prefix and its last characters", () => {
    const address: Entity = {
      type: "address",
      value: {kind: 30023, pubkey: BOB, identifier: "post"},
      start: 1,
      end: 2,
    }
    const nevent = neventEncode({id: NOTE, relays: [RELAY], author: BOB})
    const naddr = naddrEncode(address.value)

    expect(label([quote(0, 1), address])).toEqual([
      "nevent1…" + nevent.slice(-4),
      "naddr1…" + naddr.slice(-4),
    ])
  })

  it("names a file by its name, kept short with its extension, or by its kind", () => {
    const attachments = [
      file("1", "sunset.png"),
      file("2", "a3f9e2".repeat(8) + ".png"),
      file("3", "Screenshot 2026-12-09 at 8.44.33 AM.png"),
      file("4", "", "video/mp4"),
    ]

    expect(label(each(attachments), attachments)).toEqual([
      "sunset.png",
      "a3f9e2a3f9e2a3f9…" + ".png",
      "Screenshot 2026-…" + ".png",
      "video",
    ])
  })

  it("labels rooms and commands", () => {
    const room = (h: string): Entity => ({
      type: "room",
      value: {url: "wss://relay.example/", room: h},
      start: 0,
      end: 1,
    })
    const command: Entity = {type: "command", value: {command: "roll"}, start: 0, end: 1}

    expect(label([room("general"), room("x1"), command])).toEqual(["~General", "~x1", "/roll"])
  })
})
