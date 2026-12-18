import {inspect} from "node:util"
import type {BrowserContext, ConsoleMessage} from "@playwright/test"

// A CSP refusal reaches the console and nothing else, so a policy that has rotted is invisible (#535).
const isRefusal = (text: string) => text.includes("Content Security Policy")

// Recreating the container between tests aborts route chunks in flight, until #529 stops the churn. Firefox and webkit also report the ones a navigation cuts off, each in its own words.
const isChunkLoss = (text: string) =>
  [
    "Failed to fetch dynamically imported module",
    "error loading dynamically imported module",
    "Importing a module script failed",
  ].some(message => text.includes(message))

// The app closes its database as the page unloads, which rejects whatever the page still had in flight.
const isCloseOnUnload = (text: string) => text.includes("The sqlite connection is closed")

// Chrome carries a failed request's url nowhere but the message's location.
const locate = (message: ConsoleMessage) => {
  const text = message.text()
  const {url} = message.location()

  return url && !text.includes(url) ? `${text} ${url}` : text
}

// A page that throws something other than an Error leaves playwright neither message nor stack.
const describe = (error: Error) => error.stack || error.message || inspect(error)

export type FaultWatch = {
  // Everything either side said, for the account attached to a failing test.
  log: string[]
  // The subset of it that means the app broke rather than the box being noisy.
  found: string[]
  observe(context: BrowserContext, who: string): void
  // A document swap drops every open dialog and says nothing in the console, so the account says it.
  loaded(who: string): void
  // Throws on an uncaught exception or code the browser refused to run, not on a failed request.
  assertNone(): void
}

export const watchFaults = (): FaultWatch => {
  const log: string[] = []
  const found: string[] = []

  const record = (line: string, fault: boolean) => {
    log.push(line)

    if (fault) {
      found.push(line)
    }
  }

  return {
    log,
    found,
    observe(context, who) {
      context.on("console", message => {
        const type = message.type()
        const text = locate(message)

        if (["error", "warning"].includes(type)) {
          record(`[${who}] ${type}: ${text}`, type === "error" && isRefusal(text))
        }
      })

      context.on("weberror", error => {
        const text = describe(error.error())

        record(`[${who}] uncaught: ${text}`, !isChunkLoss(text) && !isCloseOnUnload(text))
      })
    },
    loaded(who) {
      record(`[${who}] reloaded: a document swap drops every open dialog`, false)
    },
    assertNone() {
      if (found.length > 0) {
        throw new Error(
          [
            "The app broke while the test ran, so nothing it asserted means anything:",
            ...found.map(fault => `  ${fault}`),
          ].join("\n"),
        )
      }
    },
  }
}
