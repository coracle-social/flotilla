/** Voice rooms via LiveKit. Voice does not work on localhost in Firefox, where ICE candidate gathering fails. */
import {
  ConnectionState,
  DisconnectReason,
  Room as LiveKitRoom,
  RoomEvent,
  Track,
  TrackEvent,
  type CreateLocalTracksOptions,
  type LocalParticipant,
  type LocalTrackPublication,
  type Participant,
  type TextStreamHandler,
  type TrackPublication,
} from "livekit-client"
import {App} from "@capacitor/app"
import {Capacitor, type PluginListenerHandle} from "@capacitor/core"
import {get} from "svelte/store"
import {not, nthEq, reject, spec} from "@welshman/lib"
import {makeRoomKey} from "@welshman/app"
import {makeSpeechDetector} from "@lib/audio/speech"
import {ScreenShare, ScreenShareDenied} from "@app/areas/spaces/calls/screenShare"
import type {PickSource} from "@app/areas/spaces/calls/screenShare"
import {pushToast} from "@app/navigation/toast"
import {fetchLivekitToken} from "@app/areas/spaces/calls/endpoint"
import {AbortError, TimeoutError} from "@app/areas/spaces/calls/errors"
import {
  CallState,
  DeviceKind,
  callAudioBlocked,
  callMicMuted,
  callState,
  callTargetRoom,
  currentCallSession,
  participantMediaState,
  speakingParticipants,
  triggerVideoTrackRevision,
  type CallSession,
  type JoinMedia,
  type ParticipantMediaState,
} from "@app/areas/spaces/calls/state"
import {participantFromLiveKitIdentity} from "@app/areas/spaces/calls/participants"
import {addCallReaction, clearCallReactions} from "@app/areas/spaces/calls/reactions"
import {resetVideoCallLayout, resetVideoSpotlight} from "@app/areas/spaces/calls/layout"

const LIVEKIT_DEFAULT_DEVICE_ID = "default"
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 16000]

const whenAborted = (signal?: AbortSignal) => {
  if (!signal) {
    return new Promise<never>(() => {})
  }

  return new Promise<never>((_, reject) => {
    const onAborted = () => reject(new AbortError())
    if (signal.aborted) {
      onAborted()
    } else {
      signal.addEventListener("abort", onAborted, {once: true})
    }
  })
}

const whenTimeout = (ms: number, opts: {message?: string; signal?: AbortSignal} = {}) => {
  return new Promise<never>((_, reject) => {
    const timeout = setTimeout(() => reject(new TimeoutError(opts.message)), ms)
    opts.signal?.addEventListener("abort", () => clearTimeout(timeout), {once: true})
  })
}

const screenShareContext = (session: CallSession) => ({
  url: session.url,
  h: session.h,
  participant: session.livekit.localParticipant,
})

export const joinVoiceRoom = async (url: string, h: string, media: JoinMedia): Promise<void> => {
  abortJoinVoiceRoom()

  callTargetRoom.set({url, h, id: makeRoomKey(url, h)})
  callState.set(CallState.Joining)

  const controller = new AbortController()
  joinAbortController = controller
  const signal = controller.signal
  const isActive = () => joinAbortController === controller

  // Aborted in finally, so whenTimeout and whenAborted clear their timers once the races settle.
  const settle = new AbortController()

  try {
    // Camera and screenshare renegotiation can take ~15s, so a slow leave is bounded.
    if (get(currentCallSession)) {
      await Promise.race([
        leaveVoiceRoom(),
        whenTimeout(15_000, {message: "Leaving previous call timed out.", signal: settle.signal}),
        whenAborted(signal),
      ]).catch(e => {
        if (e instanceof AbortError) {
          throw e
        }
      })

      // leaveVoiceRoom flips callState to Disconnected; re-assert Joining.
      callState.set(CallState.Joining)
    }

    if (signal.aborted) {
      throw new AbortError()
    }

    const {server_url, participant_token} = await Promise.race([
      fetchLivekitToken(url, h, signal),
      whenTimeout(15_000, {
        message: "Connection timed out. Please check your network and try again.",
        signal: settle.signal,
      }),
      whenAborted(signal),
    ])

    if (signal.aborted) {
      throw new AbortError()
    }

    const liveKitRoom = new LiveKitRoom({adaptiveStream: true, dynacast: true})
    activeRoom = liveKitRoom

    liveKitRoom.on(RoomEvent.Disconnected, makeOnRoomDisconnected(liveKitRoom))
    liveKitRoom.on(RoomEvent.Reconnected, makeOnRoomReconnected(liveKitRoom))
    liveKitRoom.on(RoomEvent.ParticipantConnected, onParticipantConnected)
    liveKitRoom.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
    liveKitRoom.on(RoomEvent.TrackSubscribed, onTrackSubscribed)
    liveKitRoom.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed)
    liveKitRoom.on(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished)
    liveKitRoom.on(RoomEvent.LocalTrackPublished, watchLocalMic)
    liveKitRoom.on(RoomEvent.LocalTrackUnpublished, unwatchLocalMic)
    liveKitRoom.on(RoomEvent.ActiveSpeakersChanged, onActiveSpeakersChanged)
    liveKitRoom.on(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackStatusChanged)
    liveKitRoom.on(RoomEvent.TrackMuted, onParticipantMediaChanged)
    liveKitRoom.on(RoomEvent.TrackUnmuted, onParticipantMediaChanged)
    liveKitRoom.on(RoomEvent.TrackPublished, onParticipantMediaChanged)
    liveKitRoom.on(RoomEvent.TrackUnpublished, onParticipantMediaChanged)
    liveKitRoom.on(RoomEvent.LocalTrackPublished, onParticipantMediaChanged)
    liveKitRoom.registerTextStreamHandler(REACTION_TOPIC, onReactionStream)

    try {
      await Promise.race([
        liveKitRoom.connect(server_url, participant_token, {maxRetries: 0}),
        whenTimeout(15_000, {
          message: "Connection timed out. Please check your network and try again.",
          signal: settle.signal,
        }),
        whenAborted(signal),
      ])
    } catch (e) {
      teardownRoom(liveKitRoom)
      throw e
    }

    participantMediaState.set(new Map())
    syncParticipantMedia(liveKitRoom.localParticipant)
    for (const p of liveKitRoom.remoteParticipants.values()) {
      syncParticipantMedia(p)
    }

    // A stuck permission prompt joins muted with the camera off rather than hanging the join.
    try {
      await setUpMicrophone(media.muted, media.micDeviceId, liveKitRoom, signal, settle.signal)
      await setUpCamera(media.cameraOn, media.cameraDeviceId, liveKitRoom, signal, settle.signal)

      if (signal.aborted) {
        throw new AbortError()
      }
    } catch (e) {
      teardownRoom(liveKitRoom)
      throw e
    }

    callMicMuted.set(!liveKitRoom.localParticipant.isMicrophoneEnabled)
    currentCallSession.set({
      url,
      h,
      livekit: liveKitRoom,
      cameraOn: liveKitRoom.localParticipant.isCameraEnabled,
      screenShareOn: false,
      cameraOffInBackground: false,
    })
    callState.set(CallState.Connected)
    clearReconnectSchedule()
    playJoinSound()
  } catch (e) {
    if (isActive()) {
      callState.set(CallState.Disconnected)
    }
    if (e instanceof AbortError) {
      clearReconnectSchedule()
      return
    }
    throw e
  } finally {
    settle.abort()
    if (isActive()) {
      joinAbortController = undefined
    }
  }
}

// LocalTrackUnpublished replaces the store value with a new object, so a session is known by its LiveKit room.
const isCurrentSession = (session: CallSession) =>
  get(currentCallSession)?.livekit === session.livekit

// A change meant for a session that a rejoin has since replaced is dropped.
const updateSession = (session: CallSession, update: (current: CallSession) => CallSession) =>
  currentCallSession.update(s => (s?.livekit === session.livekit ? update(s) : s))

export const leaveVoiceRoom = async () => {
  clearReconnectSchedule()
  const session = get(currentCallSession)
  if (!session) {
    return
  }

  const audio = new Audio("/leave-voice-room.mp3")
  audio.play().catch(() => {})

  if (session.cameraOn) {
    try {
      await session.livekit.localParticipant.setCameraEnabled(false)
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Error turning off camera."})
    }
  }

  if (session.screenShareOn) {
    try {
      await ScreenShare.stop(screenShareContext(session))
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Error turning off screen sharing."})
    }
  }

  // Always tear down this room's connection and listeners.
  teardownRoom(session.livekit)

  if (isCurrentSession(session)) {
    callState.set(CallState.Disconnected)
    callMicMuted.set(true)
    currentCallSession.set(undefined)
  }
}

export const cancelJoinVoiceRoom = () => {
  clearReconnectSchedule()
  abortJoinVoiceRoom()
}

// leaveVoiceRoom no-ops during Joining, so cancel the in-flight join instead.
export const endCall = async () => {
  if (get(callState) === CallState.Joining) {
    cancelJoinVoiceRoom()
  } else {
    await leaveVoiceRoom()
  }
}

export const toggleMute = async () => {
  const session = get(currentCallSession)
  if (!session) {
    return
  }

  callMicMuted.update(not)

  const muted = get(callMicMuted)
  try {
    await session.livekit.localParticipant.setMicrophoneEnabled(!muted)
  } catch (error) {
    console.error(error)
    callMicMuted.set(!muted)
    pushToast({
      theme: "error",
      message: muted ? "Could not mute microphone" : "Could not access microphone",
    })
  }
}

const setCamera = async (session: CallSession, cameraOn: boolean) => {
  try {
    await session.livekit.localParticipant.setCameraEnabled(cameraOn)
    updateSession(session, s => ({...s, cameraOn}))
  } catch (error) {
    console.error(error)
    pushToast({
      theme: "error",
      message: cameraOn ? "Could not access camera" : "Could not turn off camera",
    })
  }
}

export const toggleCamera = async () => {
  const session = get(currentCallSession)
  if (!session) {
    return
  }

  await setCamera(session, !session.cameraOn)
}

const stopScreenShare = async (session: CallSession) => {
  try {
    await ScreenShare.stop(screenShareContext(session))
    updateSession(session, s => ({...s, screenShareOn: false}))
  } catch (error) {
    console.error(error)
    pushToast({theme: "error", message: "Could not stop screen sharing"})
  }
}

export const toggleScreenShare = async (pickSource: PickSource) => {
  const session = get(currentCallSession)
  if (!session) {
    return
  }

  if (session.screenShareOn) {
    await stopScreenShare(session)
    return
  }

  try {
    if (await ScreenShare.start(screenShareContext(session), pickSource)) {
      if (isCurrentSession(session)) {
        updateSession(session, s => ({...s, screenShareOn: true}))
      } else {
        // The call was replaced while the picker was open, so nothing should go on capturing for it
        ScreenShare.stop(screenShareContext(session)).catch(console.error)
      }
    }
  } catch (error) {
    if (error instanceof ScreenShareDenied) {
      pushToast({theme: "error", message: error.message})
    } else {
      console.error(error)
      pushToast({theme: "error", message: "Could not start screen sharing"})
    }
  }
}

export const switchCallActiveDevice = async (
  kind: DeviceKind,
  targetDeviceId: string,
): Promise<void> => {
  const session = get(currentCallSession)
  if (!session) {
    return
  }
  const id = targetDeviceId === "" ? LIVEKIT_DEFAULT_DEVICE_ID : targetDeviceId
  try {
    await session.livekit.switchActiveDevice(kind, id)
  } catch (error) {
    console.error(error)
    let label: string
    switch (kind) {
      case DeviceKind.AudioInput:
        label = "microphone"
        break
      case DeviceKind.AudioOutput:
        label = "speaker"
        break
      case DeviceKind.VideoInput:
        label = "camera"
        break
    }
    pushToast({theme: "error", message: `Error changing ${label}`})
  }
}

// A browser that blocks autoplay lets the call's audio play only from a click, which calls this.
export const startCallAudio = async () => {
  const session = get(currentCallSession)

  if (session) {
    try {
      await session.livekit.startAudio()
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Could not play the call's audio"})
    }
  }
}

// Measured in the browser, since LiveKit's speaker updates arrive a few hundred milliseconds late.
const speech = makeSpeechDetector({
  onChange: identities => speakingParticipants.set(identities.map(participantFromLiveKitIdentity)),
})

// Reactions travel as text streams on this topic, which reach only the call and carry the sender the server stamped.
const REACTION_TOPIC = "reaction"

export const sendCallReaction = async (emoji: string) => {
  const session = get(currentCallSession)

  if (session) {
    const {localParticipant} = session.livekit

    // LiveKit doesn't echo a stream back to its sender.
    addCallReaction(localParticipant.identity, emoji)

    try {
      await localParticipant.sendText(emoji, {topic: REACTION_TOPIC})
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Could not send your reaction"})
    }
  }
}

// The room whose events may mutate shared state, so an abandoned one cannot clobber it.
let activeRoom: LiveKitRoom | undefined
let reconnectTimeout: ReturnType<typeof setTimeout> | undefined
let reconnectAttempt = 0
// What a full rejoin restores, unlike LiveKit's reconnect, which reuses its tracks: the mic and camera, and whether the camera waits for the app to come back.
let reconnect: {media: JoinMedia; cameraOffInBackground: boolean} = {
  media: {muted: true, cameraOn: false},
  cameraOffInBackground: false,
}
let joinAbortController: AbortController | undefined
let hadCallSession = false
let appStateListener: Promise<PluginListenerHandle> | undefined

const isMobilePlatform = ["android", "ios"].includes(Capacitor.getPlatform())

/** Locking the screen can suspend mic capture without ending the track, and leaves the camera held. */
currentCallSession.subscribe(session => {
  if (session) {
    hadCallSession = true
    appStateListener ??= App.addListener("appStateChange", ({isActive}) => {
      if (isActive) {
        void reacquireMicrophoneIfNeeded()
        void restoreCameraFromBackground()
      } else if (isMobilePlatform) {
        void turnOffCameraInBackground()
      }
    })
    return
  }
  if (!hadCallSession) {
    return
  }
  hadCallSession = false
  void appStateListener?.then(l => l.remove())
  appStateListener = undefined
  resetVideoSpotlight()
  resetVideoCallLayout()
})

const teardownRoom = (livekit: LiveKitRoom) => {
  if (activeRoom === livekit) {
    activeRoom = undefined
    speech.clear()
    clearCallReactions()
    speakingParticipants.set([])
    participantMediaState.set(new Map())
    callAudioBlocked.set(false)
  }

  livekit.removeAllListeners()
  livekit.disconnect()
}

const participantMediaFrom = (participant: Participant): ParticipantMediaState => ({
  muted: !participant.isMicrophoneEnabled,
  cameraOn: participant.isCameraEnabled,
})

const deleteParticipant = (liveKitIdentity: string) => {
  participantMediaState.update(m => new Map(reject(nthEq(0, liveKitIdentity), [...m])))
}

const syncParticipantMedia = (participant: Participant) => {
  const state = participantMediaFrom(participant)
  participantMediaState.update(m => {
    const prev = m.get(participant.identity)
    if (prev?.muted === state.muted && prev?.cameraOn === state.cameraOn) {
      return m
    }
    const next = new Map(m)
    next.set(participant.identity, state)
    return next
  })
}

// LiveKit does not emit ParticipantConnected/Disconnected during reconnect.
const resyncAfterReconnect = (livekit: LiveKitRoom) => {
  if (livekit !== activeRoom) {
    return
  }

  const next = new Map<string, ParticipantMediaState>()
  for (const p of [livekit.localParticipant, ...livekit.remoteParticipants.values()]) {
    next.set(p.identity, participantMediaFrom(p))
  }
  participantMediaState.set(next)

  syncLocalMedia(livekit)
  triggerVideoTrackRevision()
}

// Shows the user's own mic and camera as LiveKit has them, when they changed without a toggle.
const syncLocalMedia = (livekit: LiveKitRoom) => {
  const session = get(currentCallSession)

  if (session?.livekit === livekit) {
    const {localParticipant} = livekit

    callMicMuted.set(!localParticipant.isMicrophoneEnabled)
    currentCallSession.set({
      ...session,
      cameraOn: localParticipant.isCameraEnabled,
      screenShareOn: localParticipant.isScreenShareEnabled,
    })
  }
}

// LiveKit's setMicrophoneEnabled and setCameraEnabled hold a device granted after a cancel until their publish times out.
const publishDevice = async (
  livekit: LiveKitRoom,
  options: CreateLocalTracksOptions,
  signal?: AbortSignal,
) => {
  const {localParticipant} = livekit
  const tracks = await localParticipant.createTracks(options)

  try {
    if (signal?.aborted) {
      throw new AbortError()
    }

    for (const track of tracks) {
      // A grant that outlived the call, or that the user overtook by turning the device on, is dropped
      if (
        livekit.state === ConnectionState.Disconnected ||
        localParticipant.getTrackPublication(track.source)
      ) {
        track.stop()
      } else {
        await localParticipant.publishTrack(track)
      }
    }
  } catch (e) {
    for (const track of tracks) {
      track.stop()
    }
    throw e
  }
}

// A timeout or a refused microphone joins muted, and only a genuine abort reaches the caller.
const setUpMicrophone = async (
  startMuted: boolean,
  preferredMicId: string | undefined,
  livekit: LiveKitRoom,
  signal?: AbortSignal,
  settleSignal?: AbortSignal,
) => {
  if (!startMuted) {
    const enabling = publishDevice(livekit, {audio: {deviceId: preferredMicId}}, signal)

    try {
      await Promise.race([
        enabling,
        whenTimeout(15_000, {message: "Microphone access timed out.", signal: settleSignal}),
        whenAborted(signal),
      ])
    } catch (e) {
      if (e instanceof AbortError) {
        throw e
      }
      if (e instanceof TimeoutError) {
        // A prompt can't be withdrawn, so one answered later still turns the mic on.
        enabling.then(() => syncLocalMedia(livekit)).catch(() => {})
      } else {
        console.error(e)
        pushToast({theme: "error", message: "Could not access microphone"})
      }
    }
  }
}

// A stuck or refused camera joins with the camera off, and only a genuine abort reaches the caller.
const setUpCamera = async (
  cameraOn: boolean,
  deviceId: string | undefined,
  livekit: LiveKitRoom,
  signal?: AbortSignal,
  settleSignal?: AbortSignal,
) => {
  if (cameraOn) {
    const enabling = publishDevice(livekit, {video: {deviceId}}, signal)

    try {
      await Promise.race([
        enabling,
        whenTimeout(15_000, {message: "Camera access timed out.", signal: settleSignal}),
        whenAborted(signal),
      ])
    } catch (e) {
      if (e instanceof AbortError) {
        throw e
      }
      if (e instanceof TimeoutError) {
        // A prompt can't be withdrawn, so one answered later still turns the camera on.
        enabling.then(() => syncLocalMedia(livekit)).catch(() => {})
      } else {
        console.error(e)
        pushToast({theme: "error", message: "Could not access camera"})
      }
    }
  }
}

const reacquireMicrophoneIfNeeded = async () => {
  const session = get(currentCallSession)
  if (!session || get(callMicMuted)) {
    return
  }

  const track = session.livekit.localParticipant.getTrackPublication(
    Track.Source.Microphone,
  )?.audioTrack
  if (!track || track.isMuted || track.isUserProvided) {
    return
  }

  // A capture device that died silently still reports readyState "live", but flips `muted` on the track.
  const {mediaStreamTrack} = track
  const needsReacquisition =
    mediaStreamTrack.readyState !== "live" || mediaStreamTrack.muted || !mediaStreamTrack.enabled
  if (!needsReacquisition) {
    return
  }

  try {
    await track.restartTrack()
  } catch {
    // Mute and unmute or a rejoin recovers the mic if this fails.
  }
}

const turnOffCameraInBackground = async () => {
  const session = get(currentCallSession)

  if (session?.cameraOn) {
    await setCamera(session, false)
    updateSession(session, s => (s.cameraOn ? s : {...s, cameraOffInBackground: true}))
  }
}

const restoreCameraFromBackground = async () => {
  const session = get(currentCallSession)

  if (session?.cameraOffInBackground) {
    currentCallSession.set({...session, cameraOffInBackground: false})
    await setCamera(session, true)
  }
}

const clearReconnectSchedule = () => {
  if (reconnectTimeout !== undefined) {
    clearTimeout(reconnectTimeout)
    reconnectTimeout = undefined
  }
  reconnectAttempt = 0
}

const attemptReconnect = async () => {
  const target = get(callTargetRoom)
  if (!target) {
    return
  }

  try {
    await joinVoiceRoom(target.url, target.h, reconnect.media)
  } catch (error) {
    console.error(error)

    if (reconnectAttempt >= RECONNECT_DELAYS.length) {
      pushToast({theme: "error", message: "Voice connection lost."})
      clearReconnectSchedule()
    } else {
      scheduleReconnect()
    }

    return
  }

  currentCallSession.update(
    s => s && {...s, cameraOffInBackground: reconnect.cameraOffInBackground},
  )

  // Coming back to the app during the rejoin found no session to turn the camera on in.
  const {isActive} = await App.getState()

  if (isActive) {
    await restoreCameraFromBackground()
  }
}

const scheduleReconnect = () => {
  if (reconnectTimeout !== undefined) {
    return
  }
  if (!get(callTargetRoom)) {
    return
  }
  if (reconnectAttempt >= RECONNECT_DELAYS.length) {
    pushToast({theme: "error", message: "Voice connection lost."})
    return
  }

  const delay = RECONNECT_DELAYS[reconnectAttempt]!
  reconnectAttempt++
  reconnectTimeout = setTimeout(() => {
    reconnectTimeout = undefined
    void attemptReconnect()
  }, delay)
}

const makeOnRoomReconnected = (livekit: LiveKitRoom) => () => {
  if (livekit !== activeRoom) {
    return
  }
  resyncAfterReconnect(livekit)
}

const makeOnRoomDisconnected = (livekit: LiveKitRoom) => (reason?: DisconnectReason) => {
  // Ignore disconnects from rooms that are no longer the active session.
  if (livekit !== activeRoom) {
    return
  }

  // Livekit unsubscribes remote tracks before Disconnected, so their audio elements are already gone.
  activeRoom = undefined
  speech.clear()
  clearCallReactions()
  livekit.removeAllListeners()

  // Captured before the reset, so a full rejoin comes back as it was rather than muted with the camera off.
  reconnect = {
    media: {
      muted: get(callMicMuted),
      micDeviceId: livekit.getActiveDevice(DeviceKind.AudioInput),
      cameraOn: get(currentCallSession)?.cameraOn ?? false,
      cameraDeviceId: livekit.getActiveDevice(DeviceKind.VideoInput),
    },
    cameraOffInBackground: get(currentCallSession)?.cameraOffInBackground ?? false,
  }

  callMicMuted.set(true)
  currentCallSession.set(undefined)
  // Our own leaves drop these listeners first, so a CLIENT_INITIATED here is LiveKit leaving on its own, as on freeze
  if (reason !== undefined) {
    callState.set(CallState.Disconnected)
    if (reason === DisconnectReason.JOIN_FAILURE) {
      pushToast({theme: "error", message: "Could not connect to voice room. Please try again."})
    } else if (get(callTargetRoom)) {
      clearReconnectSchedule()
      scheduleReconnect()
    } else {
      pushToast({theme: "error", message: "Voice connection lost."})
    }
  }
  speakingParticipants.set([])
  participantMediaState.set(new Map())
  callAudioBlocked.set(false)
}

const onParticipantMediaChanged = (publication: TrackPublication, participant: Participant) => {
  syncParticipantMedia(participant)

  // A screenshare's mute changes no participant state, so tiles are told about video changes directly
  if (publication.kind === Track.Kind.Video) {
    triggerVideoTrackRevision()
  }
}

const onTrackSubscribed = (
  track: Track,
  publication: TrackPublication,
  participant: Participant,
) => {
  if (track.kind === Track.Kind.Audio) {
    // LiveKit detaches a track's elements itself, before it reports the track unsubscribed
    track.on(TrackEvent.ElementDetached, element => element.remove())

    const element = track.attach()
    element.style.display = "none"
    document.body.appendChild(element)
  } else if (track.kind === Track.Kind.Video) {
    triggerVideoTrackRevision()
  }

  if (publication.source === Track.Source.Microphone) {
    speech.watch(participant.identity, track.mediaStreamTrack)
  }
}

const onTrackUnsubscribed = (
  track: Track,
  publication: TrackPublication,
  participant: Participant,
) => {
  if (track.kind === Track.Kind.Video) {
    triggerVideoTrackRevision()
  }

  if (publication.source === Track.Source.Microphone) {
    speech.unwatch(participant.identity)
  }
}

// A mic is measured again when its track restarts, as it does on a new device.
const watchLocalMic = (publication: LocalTrackPublication, participant: LocalParticipant) => {
  const {track} = publication

  if (track && publication.source === Track.Source.Microphone) {
    const watch = () => speech.watch(participant.identity, track.mediaStreamTrack)

    track.on(TrackEvent.Restarted, watch)
    watch()
  }
}

const unwatchLocalMic = (publication: LocalTrackPublication, participant: LocalParticipant) => {
  if (publication.source === Track.Source.Microphone) {
    speech.unwatch(participant.identity)
  }
}

// Only where the browser won't run the speech detector's AudioContext.
const onActiveSpeakersChanged = (participants: {identity: string}[]) => {
  if (!speech.isRunning()) {
    speakingParticipants.set(participants.map(p => participantFromLiveKitIdentity(p.identity)))
  }
}

const onAudioPlaybackStatusChanged = (playing: boolean) => {
  callAudioBlocked.set(!playing)
}

// The identity is the one the server stamped, so it holds even for a sender this client hasn't heard about yet.
const onReactionStream: TextStreamHandler = async (reader, {identity}) => {
  try {
    const emoji = await reader.readAll()

    // A reaction is one emoji, however many code points it takes
    if (Array.from(new Intl.Segmenter().segment(emoji)).length === 1) {
      addCallReaction(identity, emoji)
    }
  } catch (error) {
    // A stream breaks off when its sender leaves partway through
    console.warn("Dropped a call reaction", error)
  }
}

const playJoinSound = () => {
  const audio = new Audio("/join-voice-room.mp3")
  audio.play().catch(() => {})
}

const onParticipantConnected = (participant: Participant) => {
  syncParticipantMedia(participant)
  playJoinSound()
}

const onParticipantDisconnected = (participant: {identity: string}) => {
  deleteParticipant(participant.identity)
}

ScreenShare.onStopped(() => currentCallSession.update(s => s && {...s, screenShareOn: false}))

const onLocalTrackUnpublished = (
  publication: LocalTrackPublication,
  participant: LocalParticipant,
) => {
  if (publication.source !== Track.Source.ScreenShare) {
    return
  }
  const session = get(currentCallSession)
  if (!session || participant.identity !== session.livekit.localParticipant.identity) {
    return
  }
  if (!session.screenShareOn) {
    return
  }
  currentCallSession.set({...session, screenShareOn: false})
}

const abortJoinVoiceRoom = () => {
  joinAbortController?.abort()
}

export type VideoTile = {
  liveKitIdentity: string
  isLocal: boolean
  trackSid: string
  track: Track | undefined
  source: Track.Source.Camera | Track.Source.ScreenShare
  paused: boolean
}

// LiveKit can change trackSid after publish, so a tile is keyed by identity and source.
export const getVideoTileKey = (tile: VideoTile) => `${tile.liveKitIdentity}\x1f${tile.source}`

export const getVideoTiles = ({livekit, cameraOn, screenShareOn}: CallSession) => {
  const videoTiles: VideoTile[] = []
  const user = livekit.localParticipant

  if (cameraOn) {
    const localPub = user.getTrackPublication(Track.Source.Camera)
    videoTiles.push({
      liveKitIdentity: user.identity,
      isLocal: true,
      trackSid: localPub?.trackSid ?? "local-camera",
      track: localPub?.track,
      source: Track.Source.Camera,
      paused: false,
    })
  }

  // A native share is published from a second connection, so it arrives as a remote tile.
  const localScreenPub = user.getTrackPublication(Track.Source.ScreenShare)
  if (screenShareOn && localScreenPub) {
    videoTiles.push({
      liveKitIdentity: user.identity,
      isLocal: true,
      trackSid: localScreenPub.trackSid,
      track: localScreenPub.track,
      source: Track.Source.ScreenShare,
      paused: false,
    })
  }

  for (const rp of livekit.remoteParticipants.values()) {
    const camPub = rp.getTrackPublication(Track.Source.Camera)
    // Camera off mutes the publication rather than unsubscribing; still render avatar.
    if (camPub?.isSubscribed && camPub.track && !camPub.isMuted) {
      videoTiles.push({
        liveKitIdentity: rp.identity,
        isLocal: false,
        trackSid: camPub.trackSid,
        track: camPub.track,
        source: Track.Source.Camera,
        paused: false,
      })
    }
    const screenPub = rp.getTrackPublication(Track.Source.ScreenShare)
    // A share is muted while its capture stops producing frames, as a minimized window does
    if (screenPub?.isSubscribed && screenPub.track) {
      videoTiles.push({
        liveKitIdentity: rp.identity,
        isLocal: false,
        trackSid: screenPub.trackSid,
        track: screenPub.track,
        source: Track.Source.ScreenShare,
        paused: screenPub.isMuted,
      })
    }
    if (!videoTiles.some(spec({liveKitIdentity: rp.identity}))) {
      videoTiles.push({
        liveKitIdentity: rp.identity,
        isLocal: false,
        trackSid: `avatar-${rp.identity}`,
        track: undefined,
        source: Track.Source.Camera,
        paused: false,
      })
    }
  }

  if (!videoTiles.some(spec({liveKitIdentity: user.identity}))) {
    videoTiles.push({
      liveKitIdentity: user.identity,
      isLocal: true,
      trackSid: "local-avatar",
      track: undefined,
      source: Track.Source.Camera,
      paused: false,
    })
  }

  return videoTiles
}
