import type {Unsubscriber} from "svelte/store"

// What happens in the user's call that no caller waits on, for the UI to present.
export type CallEvent =
  | {type: "joined"}
  | {type: "left"}
  | {type: "participant-joined"}
  | {type: "lost"}
  | {type: "reaction"; pubkey: string; emoji: string}

type Subscriber = (event: CallEvent) => void

const subscribers = new Set<Subscriber>()

export const emitCallEvent = (event: CallEvent) => {
  for (const subscriber of subscribers) {
    subscriber(event)
  }
}

export const onCallEvent = (subscriber: Subscriber): Unsubscriber => {
  subscribers.add(subscriber)

  return () => {
    subscribers.delete(subscriber)
  }
}
