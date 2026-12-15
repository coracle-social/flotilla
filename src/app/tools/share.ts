import {writable} from "svelte/store"
import type {Maybe} from "@welshman/lib"
import type {TrustedEvent} from "@welshman/util"

export type Share =
  | {type: "event"; value: TrustedEvent}
  | {type: "text"; value: string}
  | {type: "file"; value: File}

export const pendingShare = writable<Maybe<{path: string; share: Share}>>(undefined)
