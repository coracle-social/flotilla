import {clamp, throttle} from "@welshman/lib"
import {get, writable, type Readable} from "@welshman/store"
import {findQuery, type Query} from "./query"
import type {State} from "./state"

// The popup's contents: the query at the caret, its results, and the highlighted one.
export type Suggestions<T> = {query?: Query; items: T[]; index: number}

export type SuggestionsOptions<T> = {
  source: Readable<State>
  triggers: string[]
  search: (query: Query, signal: AbortSignal) => Promise<T[]>
  onPick: (item: T, query: Query) => void
}

const isSameQuery = (a: Query | undefined, b: Query) =>
  a?.trigger === b.trigger && a.term === b.term && a.start === b.start

// Searches for the query at the caret and takes the popup's keys while it has a query. It draws nothing; the app draws from the store and calls pick for a click.
export const createSuggestions = <T>({source, triggers, search, onPick}: SuggestionsOptions<T>) => {
  const store = writable<Suggestions<T>>({items: [], index: 0})

  let controller: AbortController | undefined
  let isSearching = false
  let isPickPending = false
  let dismissedStart: number | undefined

  const close = () => {
    controller?.abort()
    isSearching = false
    isPickPending = false
    store.set({items: [], index: 0})
  }

  const pick = (index: number) => {
    const {query, items} = get(store)
    const item = items[index]

    close()

    if (query && item) {
      // A plain-text pick such as a topic leaves its query at the caret, so the query is dismissed before onPick's insert reaches update.
      dismissedStart = query.start
      onPick(item, query)
    }
  }

  const run = (query: Query) => {
    if (isSameQuery(get(store).query, query)) {
      controller?.abort()
      controller = new AbortController()

      const {signal} = controller

      search(query, signal).then(
        results => {
          if (!signal.aborted) {
            isSearching = false
            store.set({query, items: results.slice(0, 5), index: 0})

            if (isPickPending) {
              pick(0)
            }
          }
        },
        error => {
          if (!signal.aborted) {
            isSearching = false
            console.error(error)
          }
        },
      )
    }
  }

  const request = throttle(100, run)

  // Searches the query at the caret again, for a search whose index has grown since it ran.
  const refresh = () => {
    const {query} = get(store)

    if (query) {
      request(query)
    }
  }

  const update = ({text, entities, selection}: State) => {
    const found =
      selection.start === selection.end
        ? findQuery(text, selection.end, entities, triggers)
        : undefined

    if (!found) {
      dismissedStart = undefined
    }

    const current = get(store)

    if (found && found.start !== dismissedStart) {
      if (!isSameQuery(current.query, found)) {
        controller?.abort()
        isSearching = true
        store.set({...current, query: found})
        request(found)
      }
    } else if (current.query) {
      close()
    }
  }

  // Enter and Tab pick the highlighted item, or the first result of a search that hasn't settled.
  const accept = (event: KeyboardEvent) => {
    const {items, index} = get(store)

    if (items.length > 0) {
      event.preventDefault()
      pick(index)
    } else if (isSearching) {
      event.preventDefault()
      isPickPending = true
      request.flush()
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const {query, items, index} = get(store)

    if (query && !event.isComposing && event.keyCode !== 229) {
      if (event.key === "Enter" || event.key === "Tab") {
        accept(event)
      } else if (items.length > 0 && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        const step = event.key === "ArrowDown" ? 1 : -1

        event.preventDefault()
        store.set({query, items, index: clamp([0, items.length - 1], index + step)})
      } else if (items.length > 0 && event.key === "Escape") {
        event.preventDefault()
        dismissedStart = query.start
        close()
      }
    }
  }

  // Chrome fires blur while it removes a focused textarea, inside the render doing it, where a store update throws.
  const onBlur = () => queueMicrotask(close)

  const attach = (textarea: HTMLTextAreaElement) => {
    // A name that loads after the textarea lost focus mustn't open the popup again.
    const unsubscribe = source.subscribe(state => {
      if (document.activeElement === textarea) {
        update(state)
      }
    })

    textarea.addEventListener("keydown", onKeyDown)
    textarea.addEventListener("blur", onBlur)

    return () => {
      unsubscribe()
      textarea.removeEventListener("keydown", onKeyDown)
      textarea.removeEventListener("blur", onBlur)
      close()
    }
  }

  return {subscribe: store.subscribe, attach, pick, close, refresh}
}
