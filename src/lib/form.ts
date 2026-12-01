import {writable} from "svelte/store"
import type {Readable, Writable} from "svelte/store"
import {equals} from "@welshman/lib"

// A form's values, which follow their source for as long as nobody has edited them.
export const createForm = <T extends object>(source: Readable<T> & {get: () => T}): Writable<T> => {
  let current = {...source.get()}
  let baseline = source.get()

  const store = writable(current, set =>
    source.subscribe(value => {
      if (value !== baseline) {
        if (equals(current, baseline)) {
          current = {...value}
          set(current)
        }

        baseline = value
      }
    }),
  )

  return {
    subscribe: store.subscribe,
    set(value) {
      current = value
      store.set(value)
    },
    update(fn) {
      current = fn(current)
      store.set(current)
    },
  }
}
