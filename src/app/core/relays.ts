import {derived, readable, writable} from "svelte/store"
import {ago, assoc, call, dissoc, now, on} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import type {ClientMessage, RelayStatsItem, Socket} from "@welshman/net"
import {
  AuthStateEvent,
  AuthStatus,
  SocketEvent,
  SocketStatus,
  isClientEvent,
  makeSocketPolicyRefusals,
} from "@welshman/net"
import {deriveDeduplicatedByValue} from "@welshman/store"
import {RelayStats, appPolicyBlockRelays} from "@welshman/app"
import {appPolicies, fromApp} from "@app/core/app"
import {BLOCKED_RELAYS, PLATFORM_RELAYS} from "@app/core/env"
import {relaysPendingTrust} from "@app/core/ingest"

export enum RelayAccessStatus {
  Connecting = "connecting",
  Disconnected = "disconnected",
  Unreachable = "unreachable",
  Unresponsive = "unresponsive",
  Authenticating = "authenticating",
  AwaitingSignature = "awaiting-signature",
  SignerFailed = "signer-failed",
  Denied = "denied",
  Untrusted = "untrusted",
  Declined = "declined",
  Connected = "connected",
}

// Whether the app can use a relay, and what to tell the user when it can't.
export type RelayAccess =
  | {status: Exclude<RelayAccessStatus, RelayAccessStatus.Denied>}
  | {status: RelayAccessStatus.Denied; reason: string}

// Relays that refused several requests in a row, with the reason they gave last.
const deniedRelays = writable<Record<string, string>>({})

const loadedAt = now()

// Relays that have served a read since the page loaded, which a relay turning the session away never does.
export const servedRelays = deriveDeduplicatedByValue(
  fromApp($app => $app.use(RelayStats).all.$),
  $stats => $stats.filter(stats => stats.last_served >= loadedAt).map(stats => stats.url),
)

// A socket open for five seconds that was asked something and has heard nothing since it opened isn't answering.
const isUnresponsive = (socket: Socket, stats: Maybe<RelayStatsItem>) =>
  Boolean(
    stats &&
    socket.status === SocketStatus.Open &&
    stats.last_request >= stats.last_open &&
    stats.last_receive < stats.last_open &&
    stats.last_open < ago(5),
  )

const getRelayAccess = (
  socket: Socket,
  denial: Maybe<string>,
  pendingTrust: string[],
  stats: Maybe<RelayStatsItem>,
): RelayAccess => {
  if (socket.status === SocketStatus.Opening) {
    return {status: RelayAccessStatus.Connecting}
  }

  if (socket.status === SocketStatus.Closing || socket.status === SocketStatus.Closed) {
    return {status: RelayAccessStatus.Disconnected}
  }

  if (socket.status === SocketStatus.Error) {
    return {status: RelayAccessStatus.Unreachable}
  }

  if (isUnresponsive(socket, stats)) {
    return {status: RelayAccessStatus.Unresponsive}
  }

  if (socket.auth.status === AuthStatus.PendingSignature) {
    return {status: RelayAccessStatus.AwaitingSignature}
  }

  if (
    socket.auth.status === AuthStatus.Requested ||
    socket.auth.status === AuthStatus.PendingResponse
  ) {
    return {status: RelayAccessStatus.Authenticating}
  }

  // Welshman denies a signature only when the signer fails; a relay refusal is Forbidden.
  if (socket.auth.status === AuthStatus.DeniedSignature) {
    return {status: RelayAccessStatus.SignerFailed}
  }

  if (socket.auth.status === AuthStatus.Forbidden) {
    return {status: RelayAccessStatus.Denied, reason: socket.auth.details || "access denied"}
  }

  if (denial) {
    return {status: RelayAccessStatus.Denied, reason: denial}
  }

  if (pendingTrust.includes(socket.url)) {
    return {status: RelayAccessStatus.Untrusted}
  }

  if (socket.auth.status === AuthStatus.Declined) {
    return {status: RelayAccessStatus.Declined}
  }

  return {status: RelayAccessStatus.Connected}
}

export const deriveSocket = (url: string) =>
  fromApp($app => {
    const socket = $app.pool.get(url)

    return readable(socket, set => {
      const unsubscribers = [
        on(socket, SocketEvent.Status, () => set(socket)),
        on(socket.auth, AuthStateEvent.Status, () => set(socket)),
      ]

      return () => unsubscribers.forEach(call)
    })
  })

// Silence has no event to notify on, so a ticking clock re-reads the stats.
const clock = readable(now(), set => {
  const interval = setInterval(() => set(now()), 1000)

  return () => clearInterval(interval)
})

export const deriveRelayAccess = (url: string) =>
  derived(
    [
      deriveSocket(url),
      deniedRelays,
      relaysPendingTrust,
      fromApp($app => $app.use(RelayStats).one(url)),
      clock,
    ],
    ([$socket, $deniedRelays, $relaysPendingTrust, $stats]) =>
      getRelayAccess($socket, $deniedRelays[url], $relaysPendingTrust, $stats),
  )

// Policies

// A relay outside the platform, or on the deployment's blocklist, is never connected to.
const isOffLimits = (url: string) =>
  (PLATFORM_RELAYS.length > 0 && !PLATFORM_RELAYS.includes(url)) || BLOCKED_RELAYS.includes(url)

const offLimitsPolicy = (socket: Socket) => socket.vetoOpen(() => isOffLimits(socket.url))

// A relay refusing reads and serving nothing has turned the session away, not the request.
const denialPolicy = (socket: Socket) => {
  let denial = ""
  let timeout: Maybe<ReturnType<typeof setTimeout>>

  const allow = () => {
    clearTimeout(timeout)
    timeout = undefined
    deniedRelays.update(dissoc(socket.url))
  }

  // Some relays restrict a few reads and serve the rest, so wait to see whether anything comes back.
  const refuse = (reason: string) => {
    denial = reason

    if (!timeout) {
      timeout = setTimeout(() => deniedRelays.update(assoc(socket.url, denial)), 3000)
    }
  }

  // Only a read refused for access is about the session, since a REQ carries nothing to object to.
  const onRefused = (_socket: Socket, reason: string, message: ClientMessage) => {
    if (!isClientEvent(message)) {
      refuse(reason)
    }
  }

  const unsubscribers = [
    makeSocketPolicyRefusals({onAllowed: allow, onRefused})(socket),
    // Authenticating changes who the relay is judging.
    on(socket.auth, AuthStateEvent.Status, (status: AuthStatus) => {
      if (status === AuthStatus.Ok) {
        allow()
      }
    }),
  ]

  return () => {
    clearTimeout(timeout)
    unsubscribers.forEach(call)
  }
}

export const registerRelays = () => {
  appPolicies.push(
    appPolicyBlockRelays,
    $app => $app.pool.addSocketPolicy(offLimitsPolicy),
    $app => {
      const removePolicy = $app.pool.addSocketPolicy(denialPolicy)

      return () => {
        removePolicy()
        deniedRelays.set({})
      }
    },
  )
}
