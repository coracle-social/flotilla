import {call} from "@welshman/lib"

const listeners = new Set<() => void>()

// The user chose the nav item of the page that's already open.
export const reselect = () => listeners.forEach(call)

export const onReselect = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}
