import type {Entity} from "../entities"

export const ALICE = "a".repeat(64)

export const BOB = "b".repeat(64)

export const NOTE = "c".repeat(64)

export const RELAY = "wss://relay.example/"

export const profile = (
  start: number,
  end: number,
  pubkey = ALICE,
  relays: string[] = [],
): Entity => ({
  type: "profile",
  value: {pubkey, relays},
  start,
  end,
})

export const quote = (start: number, end: number, id = NOTE): Entity => ({
  type: "event",
  value: {id, relays: [RELAY], author: BOB},
  start,
  end,
})

export const attachment = (start: number, end: number, id: string): Entity => ({
  type: "attachment",
  value: {id},
  start,
  end,
})
