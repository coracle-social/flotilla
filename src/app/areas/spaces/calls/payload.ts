import {parseJson} from "@welshman/lib"

export const CALL_REACTION_TOPIC = "nostr.reaction"

type CallReactionMessage = {t?: unknown; e?: unknown; custom?: unknown}

// ZWJ, VS16, keycaps, skin tones and flag tags are all Emoji_Component
const isSingleEmoji = (value: string) =>
  value.length <= 32 &&
  /^[\p{Emoji}\p{Emoji_Component}]+$/u.test(value) &&
  Array.from(new Intl.Segmenter().segment(value)).length === 1

export const encodeCallReaction = (emoji: string) => JSON.stringify({t: "react", e: emoji})

// Custom emoji aren't rendered yet, which the spec lets a client drop
export const parseCallReaction = (text: string) => {
  const message = parseJson<CallReactionMessage>(text)

  if (
    message?.t === "react" &&
    message.custom === undefined &&
    typeof message.e === "string" &&
    isSingleEmoji(message.e)
  ) {
    return message.e
  }
}
