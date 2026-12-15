import {UserError} from "@lib/util"

export class AbortError extends Error {
  constructor() {
    super("Aborted")
    this.name = "AbortError"
  }
}

export class CallError extends UserError {
  constructor(message: string) {
    super(message)
    this.name = "CallError"
  }
}

export class TimeoutError extends CallError {
  constructor() {
    super("Connection timed out. Please check your network and try again.")
    this.name = "TimeoutError"
  }
}
