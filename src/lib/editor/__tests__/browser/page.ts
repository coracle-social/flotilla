import {call} from "@welshman/lib"
import type {EventContent} from "@welshman/util"
import {
  breakContent,
  breakMarkdown,
  createComposer,
  createSuggestions,
  drawOverlay,
  embedImage,
  fitHeight,
  formatOnKeys,
  highlightContent,
  highlightMarkdown,
  hasFailedUpload,
  isUploading,
  locate,
  submitOnEnter,
  submitOnModEnter,
  takeEnter,
  type Attachment,
  type Draft,
  type Entity,
  type Query,
  type Snapshot,
  type Suggestions,
} from "../../index"

// The app a browser test drives: a composer on a textarea, with fake names, search, uploads and clock, and a popup and cards drawn as the app will draw them.

export type Profile = {name: string; pubkey: string; relays: string[]}

export type Item = {name: string; entity: Entity}

export type Log = {
  queries: string[]
  aborts: string[]
  sent: EventContent[]
  files: string[]
  secrets: number
}

// An article is a form that writes markdown.
export type MountOptions = {
  mode?: "chat" | "form" | "article"
  draft?: Draft
  // A held search finishes only when a test calls finishSearches, and a timed one after 50ms.
  searches?: "timed" | "held"
  fieldSizing?: "content" | "fixed"
}

export const RELAY = "wss://relay.example/"

const toPubkey = (seed: string) =>
  [...seed.padEnd(32, seed)]
    .slice(0, 32)
    .map(char => char.charCodeAt(0).toString(16).padStart(2, "0"))
    .join("")

export const directory: Profile[] = [
  {name: "alice", pubkey: toPubkey("alice"), relays: ["wss://relay.alice.example/"]},
  {name: "alfred", pubkey: toPubkey("alfred"), relays: ["wss://nos.lol/"]},
  {name: "albert", pubkey: toPubkey("albert"), relays: []},
  {name: "Alice Wonder", pubkey: toPubkey("wonder"), relays: ["wss://relay.damus.io/"]},
  {name: "bob", pubkey: toPubkey("bob"), relays: ["wss://relay.bob.example/"]},
  {name: "carol", pubkey: toPubkey("carol"), relays: []},
  {name: "יעל", pubkey: toPubkey("yael"), relays: []},
]

// Profiles whose names load only when a test calls load.
export const remote: Profile[] = [
  {name: "dave", pubkey: toPubkey("dave"), relays: []},
  {name: "erin", pubkey: toPubkey("erin"), relays: []},
]

const rooms: Item[] = [
  {name: "General", entity: {type: "room", value: {url: RELAY, room: "general"}, start: 0, end: 0}},
  {name: "Random", entity: {type: "room", value: {url: RELAY, room: "random"}, start: 0, end: 0}},
]

const commands: Item[] = [
  {name: "roll", entity: {type: "command", value: {command: "roll"}, start: 0, end: 0}},
]

const STYLE = `
  body { font-family: system-ui, sans-serif; margin: 0; }
  main { max-width: 640px; margin: 0 auto; padding: 16px; }
  .field { position: relative; }
  .text {
    box-sizing: border-box; margin: 0; border: 1px solid transparent; padding: 6px 8px;
    font: 15px/1.45 system-ui, sans-serif; letter-spacing: normal; word-spacing: normal; tab-size: 4;
    white-space: pre-wrap; overflow-wrap: break-word; word-break: normal; text-align: start; unicode-bidi: plaintext;
  }
  textarea.text {
    position: relative; z-index: 1; display: block; width: 100%; resize: none; outline: none;
    background: transparent; color: inherit; min-height: calc(1.45em + 14px); max-height: 160px; overflow-y: auto;
  }
  .overlay { position: absolute; z-index: 0; color: transparent; overflow: hidden; pointer-events: none; }
  .overlay mark { color: transparent; background: #e0e7ff; border-radius: 4px; }
  .popup { position: fixed; z-index: 10; margin: 0; padding: 4px; list-style: none; min-width: 180px; background: white; border: 1px solid #ccc; }
  .popup li[aria-selected="true"] { background: #eef2ff; }
  .card { display: inline-flex; gap: 4px; border: 1px solid #ddd; padding: 4px; }
  .article textarea.text { color: transparent; caret-color: black; max-height: none; min-height: 200px; }
  .article .overlay, .article .overlay mark { color: #111; }
  .overlay .content-code { background: #f1f3f7; border-radius: 3px; }
  .overlay .content-codeblock, .overlay .md-fenced { display: block; background: #f1f3f7; border-radius: 3px; }
  .overlay .content-topic, .overlay .md-topic { background: #e0f2fe; border-radius: 3px; }
  .overlay .md-mark { opacity: 0.45; }
  .overlay .md-link, .overlay .md-url, .overlay .md-list-mark { color: #2563eb; }
  .overlay .md-heading, .overlay .md-strong { -webkit-text-stroke: 0.04em currentColor; }
  .overlay .md-em { color: #0f766e; }
  .overlay .md-code { background: #f1f3f7; border-radius: 3px; }
  .overlay .md-quote { color: #6b7280; }
`

const HTML = `
  <main>
    <h1>Composer</h1>
    <div class="strip"></div>
    <div class="field">
      <div class="text overlay" aria-hidden="true"></div>
      <textarea class="text" dir="auto" rows="1" aria-label="Message"></textarea>
    </div>
    <ul class="popup" role="listbox" hidden></ul>
  </main>
`

const find = <T extends Element>(selector: string, type: {new (): T}) => {
  const element = document.querySelector(selector)

  if (element instanceof type) {
    return element
  }

  throw new Error(`No ${selector}`)
}

export const mount = ({
  mode = "chat",
  draft,
  searches = "timed",
  fieldSizing = "content",
}: MountOptions) => {
  // Edits join an undo step by when they're made, so the clock stands still until a test calls pause.
  let time = Date.now()

  Date.now = () => time

  const pause = (duration: number) => {
    time += duration
  }

  const style = document.createElement("style")

  style.textContent = STYLE
  document.head.append(style)
  document.body.innerHTML = HTML

  const textarea = find("textarea", HTMLTextAreaElement)

  textarea.style.setProperty("field-sizing", fieldSizing)

  const overlay = find(".overlay", HTMLElement)
  const popup = find(".popup", HTMLElement)
  const strip = find(".strip", HTMLElement)
  const loaded = new Map(directory.map(profile => [profile.pubkey, profile]))
  const pendingUploads = new Set<() => void>()
  const heldSearches = new Set<() => void>()
  const log: Log = {queries: [], aborts: [], sent: [], files: [], secrets: 0}
  const isArticle = mode === "article"

  let snapshot: Snapshot | undefined
  let suggestions: Suggestions<Item> | undefined
  let drawnCards = ""
  let uploadCount = 0

  const search = (query: Query, signal: AbortSignal) =>
    new Promise<Item[]>((resolve, reject) => {
      const term = query.term.toLowerCase()
      const finish = () => {
        if (query.trigger === "@") {
          resolve(
            [...loaded.values()]
              .filter(profile => profile.name.toLowerCase().includes(term))
              .map(({name, pubkey, relays}) => ({
                name,
                entity: {type: "profile", value: {pubkey, relays}, start: 0, end: 0},
              })),
          )
        } else if (query.trigger === "~") {
          resolve(rooms.filter(room => room.name.toLowerCase().includes(term)))
        } else {
          resolve(commands.filter(command => command.name.includes(term)))
        }
      }

      let timer: ReturnType<typeof setTimeout> | undefined

      if (searches === "held") {
        heldSearches.add(finish)
      } else {
        timer = setTimeout(finish, 50)
      }

      log.queries.push(query.trigger + query.term)
      signal.addEventListener("abort", () => {
        clearTimeout(timer)
        heldSearches.delete(finish)
        log.aborts.push(query.trigger + query.term)
        reject(new DOMException("aborted", "AbortError"))
      })
    })

  const finishSearches = () => {
    heldSearches.forEach(call)
    heldSearches.clear()
  }

  const getCardDetail = ({entity}: {entity: Entity}) => {
    if (entity.type === "event") {
      return `Note ${entity.value.id.slice(0, 8)}`
    }

    if (entity.type === "attachment") {
      const attachment = snapshot?.attachments.find(({id}) => id === entity.value.id)
      const status = attachment?.error ?? (attachment?.imeta ? "ready" : "uploading")

      return `${attachment?.name}: ${status}`
    }

    return ""
  }

  // Redrawing the cards on every key would replace a × between its mousedown and its click.
  const drawCards = () => {
    const cards = snapshot?.cards ?? []
    const key = JSON.stringify(cards.map(card => [card.label, getCardDetail(card)]))

    if (key !== drawnCards) {
      drawnCards = key
      strip.replaceChildren(
        ...cards.map(card => {
          const element = document.createElement("div")
          const button = document.createElement("button")

          button.textContent = "×"
          button.addEventListener("click", () => composer.remove(card.entity))
          element.className = "card"
          element.append(card.label, getCardDetail(card), button)

          return element
        }),
      )
    }
  }

  const onFiles = (files: File[]) => {
    for (const file of files) {
      const attachment: Attachment = {id: String(++uploadCount), name: file.name, mime: file.type}
      const url = `https://blossom.example/${attachment.id}.${file.name.split(".").pop()}`

      log.files.push(file.name)
      composer.addAttachment(attachment)
      pendingUploads.add(() => {
        if (file.name.includes("fail")) {
          composer.updateAttachment({...attachment, error: "refused"})
        } else {
          composer.updateAttachment({
            ...attachment,
            imeta: ["imeta", `url ${url}`, `m ${file.type}`, `size ${file.size}`],
          })
        }
      })
    }
  }

  const finishUploads = () => {
    pendingUploads.forEach(call)
    pendingUploads.clear()
  }

  const composer = createComposer({
    draft,
    embed: isArticle ? embedImage : undefined,
    onFiles,
    names: {
      profile: pubkey => loaded.get(pubkey)?.name,
      room: ({room}) =>
        rooms.find(({entity}) => entity.type === "room" && entity.value.room === room)?.name,
    },
    onSecret: () => {
      log.secrets++
    },
  })

  const suggest = createSuggestions({
    source: composer,
    triggers: ["@", "~", "/"],
    search,
    onPick: (item: Item, query: Query) => {
      const label = query.trigger + item.name

      composer.insert(label, [{...item.entity, start: 0, end: label.length}], query)
    },
  })

  const submit = () => {
    const event = composer.getEvent()

    const draft = composer.getDraft()

    if (event.content && !isUploading(draft) && !hasFailedUpload(draft)) {
      log.sent.push(event)
    }
  }

  // Loads a remote profile's name, as the app does when a profile arrives.
  const load = (pubkey: string) => {
    const profile = remote.find(profile => profile.pubkey === pubkey)

    if (profile) {
      loaded.set(pubkey, profile)
      composer.relabel()
    }
  }

  composer.subscribe(next => {
    snapshot = next
    drawCards()
  })

  suggest.subscribe(next => {
    const {query, items, index} = next

    suggestions = next
    popup.hidden = items.length === 0
    popup.replaceChildren(
      ...items.map((item, i) => {
        const option = document.createElement("li")

        option.role = "option"
        option.ariaSelected = String(i === index)
        option.textContent = item.name
        option.addEventListener("mousedown", event => event.preventDefault())
        option.addEventListener("click", () => suggest.pick(i))

        return option
      }),
    )

    const rect = query && locate(overlay, query.start)

    if (rect) {
      popup.style.left = `${rect.left}px`
      popup.style.top = `${rect.bottom + 4}px`
    }
  })

  composer.attach(textarea)
  fitHeight(composer)(textarea)
  drawOverlay(overlay, composer, isArticle ? highlightMarkdown : highlightContent)(textarea)
  suggest.attach(textarea)
  takeEnter(() => composer.patch(isArticle ? breakMarkdown : breakContent))(textarea)

  if (mode === "chat") {
    submitOnEnter(submit)(textarea)
  }

  if (isArticle) {
    document.body.classList.add("article")
    formatOnKeys(composer)(textarea)
  }

  submitOnModEnter(submit)(textarea)

  return {
    composer,
    suggest,
    textarea,
    overlay,
    popup,
    log,
    load,
    pause,
    finishSearches,
    finishUploads,
    getSnapshot: () => snapshot,
    getSuggestions: () => suggestions,
  }
}

export type Api = ReturnType<typeof mount>
