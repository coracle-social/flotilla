import {derived, get, readable} from "svelte/store"
import type {Readable} from "svelte/store"
import {App} from "@capacitor/app"
import {Capacitor} from "@capacitor/core"
import {ago, noop, remove, uniq} from "@welshman/lib"
import {withGetter} from "@welshman/store"
import {User} from "@welshman/app"
import type {IApp} from "@welshman/app"
import {CALL_KINDS, CALL_SIGNAL_MAX_AGE} from "@welshman/util"
import type {CallType} from "@welshman/util"
import {CallError, MAX_CALL_PEERS, isLiveCall, makeCallEngine} from "@lib/calls"
import type {CallEngine, CallState} from "@lib/calls"
import {app, fromApp} from "@app/core/app"
import {session} from "@app/core/session"
import {user} from "@app/core/user"
import {isNotifyingMessage} from "@app/tools/alerts/stream"
import {endCalls, isInCall} from "@app/tools/calls/exclusive"
import {sendCallSignal} from "@app/tools/calls/signals"
import type {CallSource} from "@app/tools/calls/exclusive"

// Amethyst's STUN servers, which tell each side the address the other can reach it at.
const ICE_SERVERS: RTCIceServer[] = [
  {
    urls: [
      "stun:stun.l.google.com:19302",
      "stun:stun1.l.google.com:19302",
      "stun:stun.cloudflare.com:3478",
    ],
  },
]

// The OS takes the camera from an app in the background, so it goes off there and comes back on when the app returns.
const pauseCameraInBackground = (engine: CallEngine) => {
  let isPaused = false

  const listener = App.addListener("appStateChange", ({isActive}) => {
    if (isActive) {
      if (isPaused) {
        isPaused = false
        engine.setCamera(true).catch(console.error)
      }
    } else if (get(engine.isCameraOn)) {
      isPaused = true
      engine.setCamera(false).catch(console.error)
    }
  })

  return () => listener.then(handle => handle.remove())
}

// The signed-in user's calls, which go with the app, so logging in as someone else ends them.
export class DirectCalls {
  engine: CallEngine

  constructor(app: IApp) {
    const $user = User.require(app)

    this.engine = makeCallEngine({
      pubkey: $user.pubkey,
      sign: template => $user.sign(template),
      send: (event, recipients) => sendCallSignal(app, event, recipients),
      // A call rings where a message would alert, so requests and muted conversations stay quiet
      shouldRing: isNotifyingMessage,
      isBusy: () => isInCall(directCall),
      rtcConfig: {iceServers: ICE_SERVERS},
      // A remote signer would sign every candidate, so the offer and answer carry them instead
      shouldTrickle: () => session.get()?.method === "nip01",
    })

    app.onCleanup(this.engine.reset)

    if (["android", "ios"].includes(Capacitor.getPlatform())) {
      app.onCleanup(pauseCameraInBackground(this.engine))
    }
  }
}

// The engine drops older signals, so the history before them isn't read.
export const syncDirectCalls = () => {
  const $app = app.get()

  if ($app.user) {
    const {engine} = $app.use(DirectCalls)

    return $app.repository.observe({
      filters: [{kinds: CALL_KINDS, since: ago(CALL_SIGNAL_MAX_AGE)}],
      onUpdate: ({added}) => added.forEach(engine.receive),
    })
  }

  return noop
}

const getEngine = () => app.get().use(DirectCalls).engine

// One of the engine's stores for whoever is signed in, holding `fallback` while nobody is.
const fromEngine = <T>(read: (engine: CallEngine) => Readable<T>, fallback: T) =>
  withGetter(fromApp($app => ($app.user ? read($app.use(DirectCalls).engine) : readable(fallback))))

export const directCallState = fromEngine<CallState>(engine => engine.state, {status: "idle"})

export const directCallLocalStream = fromEngine(engine => engine.localStream, undefined)

// The other people's audio and video by pubkey, which the call screen plays, since the engine doesn't.
export const directCallRemoteStreams = fromEngine(
  engine => engine.remoteStreams,
  new Map<string, MediaStream>(),
)

export const isDirectCallMuted = fromEngine(engine => engine.isMuted, false)

export const isDirectCallCameraOn = fromEngine(engine => engine.isCameraOn, false)

// Whether the user is in a direct call or being rung for one.
export const isDirectCallActive = withGetter(derived(directCallState, isLiveCall))

// A conversation can call when the user isn't alone in it and it fits in one call.
export const canCall = (pubkeys: string[]) => {
  const others = remove(user.get().pubkey, uniq(pubkeys))

  return others.length > 0 && others.length <= MAX_CALL_PEERS
}

// Capture fails with an error named for why, which is the user's to fix.
const rethrowMediaError = (error: unknown): never => {
  const isMediaError =
    error instanceof DOMException &&
    ["NotAllowedError", "NotFoundError", "NotReadableError", "OverconstrainedError"].includes(
      error.name,
    )

  if (isMediaError) {
    throw new CallError("Your microphone or camera couldn't be used.", {cause: error})
  }

  throw error
}

export const rejectDirectCall = () => getEngine().reject()

export const hangupDirectCall = () => getEngine().hangup()

// Declines a call that's ringing, and hangs up any other.
export const endDirectCall = async () => {
  if (directCallState.get().status === "incoming") {
    await rejectDirectCall()
  } else {
    await hangupDirectCall()
  }
}

export const directCall: CallSource = {
  isActive: isDirectCallActive,
  isIncoming: derived(directCallState, state => state.status === "incoming"),
  end: endDirectCall,
}

// Starting a call ends the user's call in a voice room, if any.
export const startDirectCall = async (pubkeys: string[], type: CallType) => {
  await endCalls(directCall)
  await getEngine().start(pubkeys, type).catch(rethrowMediaError)
}

export const acceptDirectCall = async () => {
  await endCalls(directCall)
  await getEngine().accept().catch(rethrowMediaError)
}

export const setDirectCallMuted = (isMuted: boolean) => getEngine().setMuted(isMuted)

export const setDirectCallCamera = (isOn: boolean) =>
  getEngine().setCamera(isOn).catch(rethrowMediaError)
