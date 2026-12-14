import {equals, sortBy, spec, uniqBy} from "@welshman/lib"
import {writable} from "@welshman/store"
import {diff, type Change, type Patch} from "./change"
import {emptyDraft, type Attachment, type Draft} from "./draft"
import {insertEntities, widen, type Entity} from "./entities"
import {fromEvent, toEvent, toWire} from "./event"
import {emptyHistory, mapHistory, record, redo, seal, undo, type EditKind} from "./history"
import {isMac} from "./keys"
import {labelEntities, type Names} from "./labels"
import {getFocus, snap} from "./selection"
import {applyChange, relabel, type Selection, type State} from "./state"

// A quote or an attachment in the text, which the app shows above it with the label the text shows.
export type Card = {entity: Entity; label: string}

// What the app draws.
export type Snapshot = State & Pick<Draft, "attachments"> & {cards: Card[]}

export type ComposerOptions = {
  draft?: Draft
  names: Names
  // The text around an attachment's label, such as markdown's image syntax.
  embed?: (attachment: Attachment) => [string, string]
  onFiles?: (files: File[]) => void
  onSecret?: () => void
}

const SECRET = /(?:nostr:)?nsec1[02-9ac-hj-np-z]{58}/gi

// The keys of CodeMirror's historyKeymap. Browsers fire no beforeinput for them while their own stack is empty.
const getHistoryCommand = (event: KeyboardEvent) => {
  const key = event.key.toLowerCase()
  const isMod = isMac() ? event.metaKey : event.ctrlKey

  if (isMod && !event.altKey && key === "z") {
    return event.shiftKey ? "redo" : "undo"
  }

  if (!isMac() && event.ctrlKey && !event.shiftKey && !event.altKey && key === "y") {
    return "redo"
  }
}

// Typing and deleting continue a step. Paste, cut, drop and autocorrect are steps of their own.
const getKind = (inputType: string): EditKind => {
  if (["insertText", "insertLineBreak", "insertParagraph"].includes(inputType)) {
    return "insert"
  }

  if (inputType.startsWith("delete") && !inputType.startsWith("deleteBy")) {
    return "delete"
  }

  return "other"
}

// The entity that one Backspace or Delete at the caret would cut into.
const getDeleted = (entities: Entity[], inputType: string, caret: number) => {
  if (inputType === "deleteContentBackward") {
    return entities.find(entity => entity.start < caret && caret <= entity.end)
  }

  if (inputType === "deleteContentForward") {
    return entities.find(entity => entity.start <= caret && caret < entity.end)
  }
}

// A note quoted twice has one card.
const getCards = ({text, entities}: State) =>
  uniqBy(
    card => JSON.stringify(card.entity.value),
    entities
      .filter(({type}) => type === "event" || type === "address" || type === "attachment")
      .map(entity => ({entity, label: text.slice(entity.start, entity.end)})),
  )

// The composer holds line breaks as a textarea reads them.
const normalizeLineBreaks = (state: State) => {
  let next = state

  for (const match of [...state.text.matchAll(/\r\n?/g)].reverse()) {
    next = applyChange(next, {from: match.index, to: match.index + match[0].length, insert: "\n"})
  }

  return next
}

// Owns the text, its entities, the selection, undo and the attachments, and is the only thing that writes to the textarea it's attached to.
export const createComposer = ({
  draft = emptyDraft,
  names,
  embed = () => ["", ""],
  onFiles,
  onSecret,
}: ComposerOptions) => {
  const label = (next: State) => relabel(next, labelEntities(next.entities, attachments, names))

  let textarea: HTMLTextAreaElement | undefined
  let attachments = draft.attachments
  let state = label(
    normalizeLineBreaks({
      text: draft.text,
      entities: draft.entities,
      selection: {start: draft.text.length, end: draft.text.length, direction: "none"},
    }),
  )
  let history = emptyHistory
  let lastFocus = getFocus(state.selection)
  let composing = false
  let isRelabelPending = false

  const getSnapshot = (): Snapshot => ({...state, attachments, cards: getCards(state)})

  const store = writable(getSnapshot())

  const getSelection = (): Selection => {
    if (textarea) {
      const {selectionStart, selectionEnd, selectionDirection} = textarea

      return {start: selectionStart, end: selectionEnd, direction: selectionDirection}
    }

    return state.selection
  }

  const getCurrent = () => ({...state, selection: getSelection()})

  // Shows a state, writing only the part of the text that differs. History doesn't see it.
  const commit = (next: State) => {
    state = next

    if (textarea) {
      const change = diff(textarea.value, state.text, state.selection.end)
      const {start, end, direction} = state.selection

      if (change) {
        textarea.setRangeText(change.insert, change.from, change.to)
      }

      if (textarea.selectionStart !== start || textarea.selectionEnd !== end) {
        textarea.setSelectionRange(start, end, direction)
      }

      lastFocus = getFocus(state.selection)
    }

    store.set(getSnapshot())
  }

  // One undo step of changes in the coordinates of the text before them, each grown to take any entity it cuts into. Added entities are placed relative to the first change's insert, and the selection follows the text unless one is given.
  const apply = (
    changes: Change[],
    added: Entity[],
    kind: EditKind,
    selection?: Patch["selection"],
  ) => {
    const before = getCurrent()
    const widened = sortBy(
      change => change.from,
      changes.map(change => grow(change, before)),
    )
    const changed = widened.reduceRight(applyChange, before)
    const from = widened[0].from
    const to = widened[widened.length - 1].to
    const insert = changed.text.slice(from, changed.text.length - (before.text.length - to))
    const shifted = added.map(entity => ({
      ...entity,
      start: entity.start + from,
      end: entity.end + from,
    }))

    history = record(history, before, {from, to, insert, kind, at: Date.now()})
    commit(
      label({
        ...changed,
        entities: insertEntities(changed.entities, shifted),
        selection: selection ? {...selection, direction: "none"} : changed.selection,
      }),
    )
  }

  const restore = (result: ReturnType<typeof undo>) => {
    if (result) {
      history = result.history
      commit(result.state)
    }
  }

  const undoStep = () => {
    if (!composing) {
      restore(undo(history, getCurrent()))
    }
  }

  const redoStep = () => {
    if (!composing) {
      restore(redo(history, getCurrent()))
    }
  }

  // Names that loaded change labels in every state, so undo and redo never bring an old label back. A composition holds the change until it ends.
  const relabelAll = () => {
    if (composing) {
      isRelabelPending = true
      store.set(getSnapshot())
    } else {
      history = mapHistory(history, label)
      commit(label(getCurrent()))
    }
  }

  // Chrome drops a composition that script edits without a compositionend, while blur ends it cleanly.
  const endComposition = () => {
    if (textarea && composing) {
      textarea.blur()
      textarea.focus({preventScroll: true})
    }
  }

  // Puts text at the selection, or in place of a range such as a query, as one undo step. An entity at either end of the text is kept apart from a word it would touch.
  const insert = (
    text: string,
    entities: Entity[] = [],
    range?: Pick<Selection, "start" | "end">,
  ) => {
    endComposition()

    // Ending a composition can move the text, so the selection is read after it.
    const {start, end} = range ?? getSelection()
    const inserted = normalizeLineBreaks({
      text,
      entities,
      selection: {start: 0, end: 0, direction: "none"},
    })
    const isEntityFirst = inserted.entities.some(entity => entity.start === 0)
    const isEntityLast = inserted.entities.some(entity => entity.end === inserted.text.length)
    const lead = isEntityFirst && /\S/.test(state.text[start - 1] ?? " ") ? " " : ""
    const trail = isEntityLast && /\S/.test(state.text[end] ?? " ") ? " " : ""
    const shifted = inserted.entities.map(entity => ({
      ...entity,
      start: entity.start + lead.length,
      end: entity.end + lead.length,
    }))

    apply([{from: start, to: end, insert: lead + inserted.text + trail}], shifted, "other")
  }

  // Puts an attachment's label at the caret, in the text embed gives for it. Its imeta, or the error of an upload that failed, comes later through updateAttachment.
  const addAttachment = (attachment: Attachment) => {
    const {id, name} = attachment
    const [before, after] = embed(attachment)
    const start = before.length

    attachments = [...attachments, attachment]
    insert(before + name + after, [
      {type: "attachment", value: {id}, start, end: start + name.length},
    ])
  }

  // An entity's range, with the text embed put around an attachment's label while it's still there.
  const getEmbedded = (text: string, entity: Entity, attachment?: Attachment) => {
    const [before, after] = attachment ? embed(attachment) : ["", ""]
    const isEmbedded =
      text.slice(entity.start - before.length, entity.start) === before &&
      text.slice(entity.end, entity.end + after.length) === after

    if (isEmbedded) {
      return {start: entity.start - before.length, end: entity.end + after.length}
    }

    return entity
  }

  // A change grown to take any entity it cuts into. A deletion that takes an attachment whole takes the text embed put around it too, so removing an image leaves none of its syntax.
  const grow = (change: Change, {text, entities}: State): Change => {
    const widened = widen(change, entities)

    let {from, to} = widened

    for (const entity of entities) {
      if (
        entity.type === "attachment" &&
        !widened.insert &&
        from <= entity.start &&
        entity.end <= to
      ) {
        const embedded = getEmbedded(text, entity, attachments.find(spec({id: entity.value.id})))

        from = Math.min(from, embedded.start)
        to = Math.max(to, embedded.end)
      }
    }

    return {from, to, insert: widened.insert}
  }

  const updateAttachment = (attachment: Attachment) => {
    attachments = attachments.map(other => (other.id === attachment.id ? attachment : other))
    relabelAll()
  }

  // Removes every mention of what an entity stands for, as one undo step. An attachment stays, so undo can bring it back.
  const remove = (entity: Entity) => {
    endComposition()

    const before = getCurrent()
    const removed = before.entities.filter(
      other => other.type === entity.type && equals(other.value, entity.value),
    )
    const attachment =
      entity.type === "attachment" ? attachments.find(spec({id: entity.value.id})) : undefined
    const [first] = removed

    if (first) {
      let next = before

      for (const {start, end} of removed
        .map(other => getEmbedded(before.text, other, attachment))
        .reverse()) {
        next = applyChange(next, {from: start, to: end, insert: ""})
      }

      history = record(history, before, {
        from: first.start,
        to: first.end,
        insert: "",
        kind: "other",
        at: Date.now(),
      })
      commit(label(next))
    }
  }

  // Applies an edit to what the composer holds as one undo step, and says whether it made one.
  const patch = (edit: (state: State) => Patch | undefined) => {
    endComposition()

    // Ending a composition can move the text, so the edit reads it after.
    const result = edit(getCurrent())

    if (result?.changes.length) {
      apply(result.changes, [], "other", result.selection)

      return true
    }

    return false
  }

  // Replaces everything the composer holds, as after sending, and starts its history again.
  const setDraft = (next: Draft) => {
    endComposition()
    attachments = next.attachments
    history = emptyHistory
    commit(
      label(
        normalizeLineBreaks({
          text: next.text,
          entities: next.entities,
          selection: {start: next.text.length, end: next.text.length, direction: "none"},
        }),
      ),
    )
  }

  const getDraft = (): Draft => ({text: state.text, entities: state.entities, attachments})

  const getEvent = () => toEvent(getDraft())

  const attach = (element: HTMLTextAreaElement) => {
    const controller = new AbortController()
    const {signal} = controller

    let compositionBefore = state
    let isPointerDown = false
    let snapFrame = 0

    // Takes in an edit the browser made since a state, grown to take any entity it cut into, as one undo step.
    const sync = (before: State, kind: EditKind) => {
      const change = diff(before.text, element.value, element.selectionEnd)

      if (change) {
        const widened = grow(change, before)
        const changed = applyChange(before, widened)
        const isWidened = widened.from !== change.from || widened.to !== change.to

        history = record(history, before, {...widened, kind, at: Date.now()})
        commit(label({...changed, selection: isWidened ? changed.selection : getSelection()}))
      } else {
        commit({...before, selection: getSelection()})
      }
    }

    // Keeps the caret and selection ends out of entities. A caret that left where typing put it ends the typing step.
    const onFrame = () => {
      snapFrame = 0

      if (!composing && !isPointerDown && document.activeElement === element) {
        const read = getSelection()
        const selection = snap(read, state.entities, lastFocus)
        const {last} = history
        const isTyping =
          last &&
          selection.start === selection.end &&
          selection.end === last.from + last.insert.length

        if (selection !== read) {
          element.setSelectionRange(selection.start, selection.end, selection.direction)
        }

        if (!isTyping) {
          history = seal(history)
        }

        lastFocus = getFocus(selection)

        if (!equals(selection, state.selection)) {
          state = {...state, selection}
          store.set(getSnapshot())
        }
      }
    }

    // Chrome fires selectionchange up to a frame after a key and drops some, so keys snap in the next frame too.
    const scheduleSnap = () => {
      if (!snapFrame) {
        snapFrame = requestAnimationFrame(onFrame)
      }
    }

    const onSelectionChange = () => {
      if (document.activeElement === element) {
        scheduleSnap()
      }
    }

    const onPointerDown = () => {
      isPointerDown = true
    }

    // A touch pan ends a press with pointercancel, and a release in another window ends it with only a window blur.
    const onPointerEnd = () => {
      if (isPointerDown) {
        isPointerDown = false
        scheduleSnap()
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const command =
        event.isComposing || event.keyCode === 229 ? undefined : getHistoryCommand(event)

      scheduleSnap()

      if (command) {
        event.preventDefault()

        if (command === "undo") {
          undoStep()
        } else {
          redoStep()
        }
      }
    }

    const onBeforeInput = (event: InputEvent) => {
      const selection = getSelection()
      const {start, end} = selection

      if (event.inputType === "historyUndo") {
        event.preventDefault()
        undoStep()
      } else if (event.inputType === "historyRedo") {
        event.preventDefault()
        redoStep()
      } else if (!composing && !event.isComposing) {
        const deleted =
          start === end ? getDeleted(state.entities, event.inputType, start) : undefined

        state = {...state, selection}

        if (deleted) {
          const value = element.value

          event.preventDefault()

          // Chrome on Android can ignore preventDefault here, as CodeMirror reports. A task runs after its edit would have, and sync took that edit in.
          setTimeout(() => {
            if (element.value === value) {
              apply([{from: deleted.start, to: deleted.end, insert: ""}], [], "delete")
            }
          })
        }
      }
    }

    const onInput = (event: Event) => {
      const inputType = event instanceof InputEvent ? event.inputType : ""

      if (inputType === "historyUndo" || inputType === "historyRedo") {
        // A native undo that skipped beforeinput, as execCommand("undo") does. Our state goes back, and our own step is taken instead.
        commit(state)

        if (inputType === "historyUndo") {
          undoStep()
        } else {
          redoStep()
        }
      } else if (composing) {
        const change = diff(state.text, element.value, element.selectionEnd)

        if (change) {
          state = {...applyChange(state, change), selection: getSelection()}
          store.set(getSnapshot())
        }
      } else {
        sync(state, getKind(inputType))
      }
    }

    const onCompositionStart = () => {
      composing = true
      compositionBefore = getCurrent()
      history = seal(history)
    }

    // A composition is taken in as one step when it ends, since writing during one would break it.
    const onCompositionEnd = () => {
      composing = false
      sync(compositionBefore, "composition")

      if (isRelabelPending) {
        isRelabelPending = false
        relabelAll()
      }
    }

    // Pasted files go to the app. Pasted text with NIP-19 entities in it becomes entities, and a secret key is left out.
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])]
      const pasted = event.clipboardData?.getData("text/plain").replace(/\r\n?/g, "\n") ?? ""
      const text = pasted.replace(SECRET, "")
      const entities = fromEvent({content: text, tags: []}).entities.filter(
        ({type}) => type === "profile" || type === "event" || type === "address",
      )
      const {start, end} = getSelection()

      if (files.length > 0 && onFiles) {
        event.preventDefault()
        onFiles(files)
      } else if (text !== pasted || entities.length > 0) {
        event.preventDefault()
        apply([{from: start, to: end, insert: text}], entities, "other")

        if (text !== pasted) {
          onSecret?.()
        }
      }
    }

    // Copy and cut write what the selection stands for, so a paste into a composer gets the entities back.
    const onCopy = (event: ClipboardEvent) => {
      const {start, end} = getSelection()
      const {from, to} = grow({from: start, to: end, insert: ""}, state)

      if (from < to) {
        event.preventDefault()
        event.clipboardData?.setData("text/plain", toWire(getDraft(), from, to))

        if (event.type === "cut") {
          apply([{from, to, insert: ""}], [], "other")
        }
      }
    }

    // A dragged entity would land as plain text, so entities move by cut and paste instead.
    const onDragStart = (event: DragEvent) => {
      const {start, end} = getSelection()

      if (state.entities.some(entity => entity.start < end && start < entity.end)) {
        event.preventDefault()
      }
    }

    // A browser opens a file dropped on the page, so dropped files go to the app, as pasted ones do.
    const onDrop = (event: DragEvent) => {
      const files = [...(event.dataTransfer?.files ?? [])]

      if (files.length > 0 && onFiles) {
        event.preventDefault()
        onFiles(files)
      }
    }

    textarea = element
    commit(state)

    element.addEventListener("keydown", onKeyDown, {signal})
    element.addEventListener("beforeinput", onBeforeInput, {signal})
    element.addEventListener("input", onInput, {signal})
    element.addEventListener("compositionstart", onCompositionStart, {signal})
    element.addEventListener("compositionend", onCompositionEnd, {signal})
    element.addEventListener("paste", onPaste, {signal})
    element.addEventListener("copy", onCopy, {signal})
    element.addEventListener("cut", onCopy, {signal})
    element.addEventListener("dragstart", onDragStart, {signal})
    element.addEventListener("drop", onDrop, {signal})
    element.addEventListener("pointerdown", onPointerDown, {signal})
    window.addEventListener("pointerup", onPointerEnd, {signal})
    window.addEventListener("pointercancel", onPointerEnd, {signal})
    window.addEventListener("blur", onPointerEnd, {signal})
    document.addEventListener("selectionchange", onSelectionChange, {signal})

    return () => {
      controller.abort()
      cancelAnimationFrame(snapFrame)
      textarea = undefined
      composing = false
    }
  }

  return {
    subscribe: store.subscribe,
    attach,
    getDraft,
    getEvent,
    insert,
    addAttachment,
    updateAttachment,
    remove,
    patch,
    relabel: relabelAll,
    setDraft,
  }
}

export type Composer = ReturnType<typeof createComposer>
