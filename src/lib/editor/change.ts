// One replacement, in the coordinates of the text before it.
export type Change = {from: number; to: number; insert: string}

// The caret ends up at the end of the inserted text, which settles where an edit inside a run of repeated characters happened.
export const diff = (before: string, after: string, caret: number): Change | undefined => {
  if (before !== after) {
    let from = 0
    while (from < before.length && from < after.length && before[from] === after[from]) {
      from++
    }

    let toBefore = before.length
    let toAfter = after.length
    while (toBefore > from && toAfter > from && before[toBefore - 1] === after[toAfter - 1]) {
      toBefore--
      toAfter--
    }

    while (from > 0 && toAfter > caret && before[toBefore - 1] === after[toAfter - 1]) {
      from--
      toBefore--
      toAfter--
    }

    return {from, to: toBefore, insert: after.slice(from, toAfter)}
  }
}

// Changes made as one step, each in the coordinates of the text before any of them, and the selection after them, which otherwise follows the text.
export type Patch = {changes: Change[]; selection?: {start: number; end: number}}
