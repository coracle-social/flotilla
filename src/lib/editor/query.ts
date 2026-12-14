import type {Entity} from "./entities"

// A trigger such as @ and the term typed after it, from the trigger at start to the caret at end.
export type Query = {trigger: string; term: string; start: number; end: number}

// A trigger follows whitespace or starts the text, and / only starts it. No query starts inside an entity.
export const findQuery = (
  text: string,
  caret: number,
  entities: Entity[],
  triggers: string[],
): Query | undefined => {
  const term = text.slice(Math.max(0, caret - 64), caret).match(/[\p{L}\p{N}_.-]*$/u)?.[0] ?? ""
  const start = caret - term.length - 1
  const trigger = text[start]
  const isStart = start === 0 || (trigger !== "/" && /\s/.test(text[start - 1] ?? ""))
  const isInEntity = entities.some(entity => entity.start <= start && start < entity.end)

  if (triggers.includes(trigger) && isStart && !isInEntity) {
    return {trigger, term, start, end: caret}
  }
}
