import {COMMENT, EventRef, NOTE, getIdAndAddress} from "@welshman/util"
import type {TrustedEvent} from "@welshman/util"
import {Comment, Note, getTargetRef} from "@welshman/domain"
import {reader} from "@app/core/domain"

export const isReplyKind = (event: TrustedEvent) => event.kind === NOTE || event.kind === COMMENT

export type ThreadRefs = {parent?: EventRef; root?: EventRef}

export const getThreadRefs = (event: TrustedEvent): ThreadRefs => {
  if (event.kind === NOTE) {
    const note = reader(Note)(event)

    return {parent: note.parent(), root: note.root()}
  }

  if (event.kind === COMMENT) {
    const comment = reader(Comment)(event)

    return {parent: comment.parent(), root: comment.root()}
  }

  return {}
}

export const getTargetKeys = (event: TrustedEvent) => getTargetRef(event)?.getIdAndAddress() ?? []

export const isReplyTo = (event: TrustedEvent, target: TrustedEvent) => {
  const targetKeys = getIdAndAddress(target)

  return isReplyKind(event) && getTargetKeys(event).some(key => targetKeys.includes(key))
}
