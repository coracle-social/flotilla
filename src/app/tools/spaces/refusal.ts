import type {Maybe} from "@welshman/lib"
import {readJoinRefusal} from "@welshman/domain"
import type {JoinRefusal as RelayJoinRefusal} from "@welshman/domain"

// How a space answered a request to join it, or why the request never reached it.
export type JoinRefusal =
  | RelayJoinRefusal
  | {kind: "unreachable"; message: string}
  | {kind: "cancelled"}

export const parseRefusal = (error: string): JoinRefusal => {
  const refusal = readJoinRefusal(error)

  if (refusal.kind === "other" && /failed to connect|timed out|timeout|network/i.test(error)) {
    return {kind: "unreachable", message: refusal.message}
  }

  return refusal
}

export const isInviteRefusal = (refusal: Maybe<JoinRefusal>) =>
  refusal?.kind === "claim" || refusal?.kind === "rejected"

export const displayRefusal = (refusal: JoinRefusal) => {
  switch (refusal.kind) {
    case "claim":
      return "This space requires an invite code"
    case "rejected":
      return "join request rejected"
    case "payment":
      return "This space requires a paid membership"
    case "muted":
      return "The space ignored the request to join"
    case "no-membership":
      return "This relay doesn't hold space memberships"
    case "cancelled":
      return "Signing was cancelled"
    default:
      return refusal.message
  }
}
