export const CALL_REACTION_TOPIC = "nostr.reaction"

// ZWJ, VS16, keycaps, skin tones and flag tags are all Emoji_Component
export const isSingleEmoji = (value: string) =>
  value.length <= 32 &&
  /^[\p{Emoji}\p{Emoji_Component}]+$/u.test(value) &&
  Array.from(new Intl.Segmenter().segment(value)).length === 1
