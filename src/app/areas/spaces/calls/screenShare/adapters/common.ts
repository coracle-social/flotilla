import type {LocalParticipant} from "livekit-client"
import {CallError} from "@app/areas/spaces/calls/errors"

export type ScreenShareContext = {
  url: string
  h: string
  participant: LocalParticipant
}

export type ScreenShareSource = {
  id: string
  name: string
  type: "screen" | "window"
  thumbnail: string
}

// Asks the user which screen or window to share, resolving undefined when they dismiss the choice.
export type PickSource = (sources: ScreenShareSource[]) => Promise<ScreenShareSource | undefined>

/** Thrown when the OS or the browser refuses capture. */
export class ScreenShareDenied extends CallError {
  constructor(message: string) {
    super(message)
    this.name = "ScreenShareDenied"
  }
}

export interface IScreenShareAdapter {
  isSupported: () => boolean
  start: (context: ScreenShareContext, pickSource: PickSource) => Promise<boolean>
  stop: (context: ScreenShareContext) => Promise<void>
  onStopped: (handler: () => void) => () => void
}

export const errorCode = (error: unknown) => String(Object(error).code ?? "")
