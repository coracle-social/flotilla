/** Voice rooms via LiveKit. Voice does not work on localhost in Firefox, where ICE candidate gathering fails. */
import {
  ConnectionState,
  Room as LiveKitRoom,
  RoomEvent,
  Track,
  TrackEvent,
  type CreateLocalTracksOptions,
  type LocalParticipant,
  type LocalTrackPublication,
  type Participant,
  type RoomEventCallbacks,
  type TrackPublication,
} from "livekit-client"
import {App} from "@capacitor/app"
import {Capacitor, type PluginListenerHandle} from "@capacitor/core"
import {get} from "svelte/store"
import {noop, nthEq, reject, sleep, spec, textDecoder, textEncoder} from "@welshman/lib"
import {makeSpeechDetector} from "@lib/audio/speech"
import {ScreenShare, ScreenShareDenied} from "@app/areas/spaces/calls/screenShare"
import type {PickSource} from "@app/areas/spaces/calls/screenShare"
import {pushToast} from "@app/navigation/toast"
import {derivePubkeyMuted} from "@app/tools/people/muting"
import {fetchLivekitToken} from "@app/areas/spaces/calls/endpoint"
import {AbortError, TimeoutError} from "@app/areas/spaces/calls/errors"
import {
  CallStatus,
  DeviceKind,
  callAudioBlocked,
  callState,
  localCallMedia,
  participantMediaState,
  speakingParticipants,
  triggerVideoTrackRevision,
  type ConnectedCall,
  type JoinMedia,
  type ParticipantMediaState,
} from "@app/areas/spaces/calls/state"
import {
  participantFromLiveKitIdentity,
  pubkeyFromLiveKitIdentity,
} from "@app/areas/spaces/calls/participants"
import {
  addCallReaction,
  allowCallReaction,
  clearCallReactions,
} from "@app/areas/spaces/calls/reactions"
import {
  CALL_REACTION_TOPIC,
  encodeCallReaction,
  parseCallReaction,
} from "@app/areas/spaces/calls/payload"
import {resetVideoCallLayout, resetVideoSpotlight} from "@app/areas/spaces/calls/layout"

const LIVEKIT_DEFAULT_DEVICE_ID = "default"
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 16000]

const isMobilePlatform = ["android", "ios"].includes(Capacitor.getPlatform())

const whenAborted = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    const onAborted = () => reject(new AbortError())
    if (signal.aborted) {
      onAborted()
    } else {
      signal.addEventListener("abort", onAborted, {once: true})
    }
  })

// Settles with the promise, or rejects once the time runs out or the signal aborts.
const within = <T>(promise: Promise<T>, ms: number, signal: AbortSignal) => {
  let timeout: ReturnType<typeof setTimeout> | undefined

  const timedOut = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new TimeoutError()), ms)
  })

  return Promise.race([promise, timedOut, whenAborted(signal)]).finally(() => clearTimeout(timeout))
}

// One detector serves every call, so an audio context a click let start keeps running for the next.
const speech = makeSpeechDetector({
  onChange: identities => speakingParticipants.set(identities.map(participantFromLiveKitIdentity)),
})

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
const resyncParticipantMedia = (livekit: LiveKitRoom) => {
  const participants = [livekit.localParticipant, ...livekit.remoteParticipants.values()]

  participantMediaState.set(new Map(participants.map(p => [p.identity, participantMediaFrom(p)])))
  triggerVideoTrackRevision()
}

// LiveKit's setMicrophoneEnabled and setCameraEnabled hold a device granted after a cancel until their publish times out.
const publishDevice = async (
  livekit: LiveKitRoom,
  options: CreateLocalTracksOptions,
  signal: AbortSignal,
) => {
  const {localParticipant} = livekit
  const tracks = await localParticipant.createTracks(options)

  try {
    if (signal.aborted) {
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

const setCamera = async (livekit: LiveKitRoom, cameraOn: boolean) => {
  try {
    await livekit.localParticipant.setCameraEnabled(cameraOn)
  } catch (error) {
    console.error(error)
    pushToast({
      theme: "error",
      message: cameraOn ? "Could not access camera" : "Could not turn off camera",
    })
  }
}

// Turns the camera and screen share off before leaving, so others see them stop.
const hangUp = async ({livekit, url, h, screenShareOn}: ConnectedCall) => {
  const audio = new Audio("/leave-voice-room.mp3")
  audio.play().catch(() => {})

  if (livekit.localParticipant.isCameraEnabled) {
    try {
      await livekit.localParticipant.setCameraEnabled(false)
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Error turning off camera."})
    }
  }

  if (screenShareOn) {
    try {
      await ScreenShare.stop({url, h, participant: livekit.localParticipant})
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Error turning off screen sharing."})
    }
  }

  await livekit.disconnect()
}

let current: CallSession | undefined

// One connection to a room's call, from the join or rejoin that opens it until it ends. When it drops, a new session rejoins.
class CallSession {
  // Aborted once the session ends, which stops whatever it is waiting on.
  private ended = new AbortController()
  private livekit: LiveKitRoom | undefined
  private appStateListener: Promise<PluginListenerHandle> | undefined
  // Going to the background turned the camera off, rather than the user, so coming back turns it on again.
  private cameraOffInBackground = false

  constructor(
    readonly url: string,
    readonly h: string,
  ) {}

  getConnectedCall() {
    const state = get(callState)

    return current === this && state.status === CallStatus.Connected ? state : undefined
  }

  // Joins once the call it replaces has left, and ends the session if the join fails.
  async join(media: JoinMedia, leaving?: Promise<void>) {
    try {
      // Camera and screenshare renegotiation can take ~15s, so a slow leave is bounded.
      if (leaving) {
        await within(leaving, 15_000, this.ended.signal).catch(noop)
      }

      await this.connect(media)
    } catch (e) {
      if (!this.ended.signal.aborted) {
        void this.end()
        throw e
      }
    }
  }

  // Rejoins after a dropped connection with the mic and camera it had, waiting longer before each attempt.
  private async rejoin(media: JoinMedia) {
    for (const [index, delay] of RECONNECT_DELAYS.entries()) {
      callState.set({
        status: CallStatus.Reconnecting,
        url: this.url,
        h: this.h,
        attempt: index + 1,
        media,
      })

      try {
        await Promise.race([sleep(delay), whenAborted(this.ended.signal)])
        await this.connect(media)
      } catch (e) {
        if (this.ended.signal.aborted) {
          return
        }

        console.error(e)
        void this.detachRoom()?.disconnect()
        continue
      }

      // Coming back to the app during the rejoin found no call to turn the camera on in.
      const {isActive} = await App.getState()

      if (isActive) {
        await this.restoreCameraFromBackground()
      }

      return
    }

    pushToast({theme: "error", message: "Voice connection lost."})
    void this.end()
  }

  // The one place a session ends, which resolves once its room is gone.
  async end() {
    const call = this.getConnectedCall()

    this.ended.abort()
    void this.appStateListener?.then(l => l.remove())
    this.appStateListener = undefined

    const livekit = this.detachRoom()

    if (current === this) {
      current = undefined
      resetVideoSpotlight()
      resetVideoCallLayout()
      callState.set({status: CallStatus.Idle})
    }

    // A room LiveKit dropped on its own has nothing left to turn off
    if (call && call.livekit.state !== ConnectionState.Disconnected) {
      await hangUp(call)
    } else {
      await livekit?.disconnect()
    }
  }

  async toggleMute() {
    const call = this.getConnectedCall()

    if (call) {
      const {localParticipant} = call.livekit
      const media = get(localCallMedia)
      const muted = !media.muted

      // Shown from the click, since turning the mic on can wait on a permission prompt and a publish
      participantMediaState.update(m =>
        new Map(m).set(localParticipant.identity, {...media, muted}),
      )

      try {
        await localParticipant.setMicrophoneEnabled(!muted)
      } catch (error) {
        console.error(error)

        if (current === this) {
          syncParticipantMedia(localParticipant)
        }

        pushToast({
          theme: "error",
          message: muted ? "Could not mute microphone" : "Could not access microphone",
        })
      }
    }
  }

  async toggleCamera() {
    const call = this.getConnectedCall()

    if (call) {
      await setCamera(call.livekit, !call.livekit.localParticipant.isCameraEnabled)
    }
  }

  async toggleScreenShare(pickSource: PickSource) {
    const call = this.getConnectedCall()

    if (call) {
      const context = {url: call.url, h: call.h, participant: call.livekit.localParticipant}

      if (call.screenShareOn) {
        try {
          await ScreenShare.stop(context)
          this.setScreenShareOn(false)
        } catch (error) {
          console.error(error)
          pushToast({theme: "error", message: "Could not stop screen sharing"})
        }
      } else {
        try {
          if (await ScreenShare.start(context, pickSource)) {
            if (current === this) {
              this.setScreenShareOn(true)
            } else {
              // The call was replaced while the picker was open, so nothing should go on capturing for it
              ScreenShare.stop(context).catch(console.error)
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
    }
  }

  setScreenShareOn(screenShareOn: boolean) {
    const call = this.getConnectedCall()

    if (call) {
      callState.set({...call, screenShareOn})
    }
  }

  async switchDevice(kind: DeviceKind, targetDeviceId: string) {
    const call = this.getConnectedCall()

    if (call) {
      try {
        await call.livekit.switchActiveDevice(kind, targetDeviceId || LIVEKIT_DEFAULT_DEVICE_ID)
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
  }

  async startAudio() {
    const call = this.getConnectedCall()

    if (call) {
      try {
        await call.livekit.startAudio()
      } catch (error) {
        console.error(error)
        pushToast({theme: "error", message: "Could not play the call's audio"})
      }
    }
  }

  async sendReaction(emoji: string) {
    const call = this.getConnectedCall()

    if (call) {
      const {localParticipant} = call.livekit
      const pubkey = pubkeyFromLiveKitIdentity(localParticipant.identity)

      // Receivers drop reactions over the limit, so the sender doesn't show them either
      if (pubkey && allowCallReaction(pubkey)) {
        // LiveKit doesn't echo data back to its sender.
        addCallReaction(pubkey, emoji)

        try {
          await localParticipant.publishData(textEncoder.encode(encodeCallReaction(emoji)), {
            reliable: true,
            topic: CALL_REACTION_TOPIC,
          })
        } catch (error) {
          console.error(error)
          pushToast({theme: "error", message: "Could not send your reaction"})
        }
      }
    }
  }

  private async connect(media: JoinMedia) {
    const {signal} = this.ended
    const {server_url, participant_token} = await within(
      fetchLivekitToken(this.url, this.h, signal),
      15_000,
      signal,
    )

    const livekit = new LiveKitRoom({adaptiveStream: true, dynacast: true})

    this.livekit = livekit
    this.listen(livekit)

    await within(livekit.connect(server_url, participant_token, {maxRetries: 0}), 15_000, signal)

    resyncParticipantMedia(livekit)

    // A stuck permission prompt joins muted with the camera off rather than hanging the join.
    if (!media.muted) {
      await this.enableDevice(livekit, {audio: {deviceId: media.micDeviceId}}, "microphone")
    }

    if (media.cameraOn) {
      await this.enableDevice(livekit, {video: {deviceId: media.cameraDeviceId}}, "camera")
    }

    if (signal.aborted) {
      throw new AbortError()
    }

    // A room that drops while the devices turn on would otherwise show as a call that isn't there
    if (livekit.state === ConnectionState.Disconnected) {
      throw new Error("Could not connect to voice room. Please try again.")
    }

    callState.set({
      status: CallStatus.Connected,
      url: this.url,
      h: this.h,
      livekit,
      screenShareOn: false,
      canPublishData: livekit.localParticipant.permissions?.canPublishData ?? false,
    })
    this.appStateListener = App.addListener("appStateChange", this.onAppStateChange)
    playJoinSound()
  }

  private listen(livekit: LiveKitRoom) {
    livekit.on(RoomEvent.Disconnected, () => this.onDisconnected(livekit))
    livekit.on(RoomEvent.Reconnected, () => resyncParticipantMedia(livekit))
    livekit.on(RoomEvent.ParticipantConnected, onParticipantConnected)
    livekit.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
    livekit.on(RoomEvent.TrackSubscribed, onTrackSubscribed)
    livekit.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed)
    livekit.on(RoomEvent.LocalTrackUnpublished, this.onLocalTrackUnpublished)
    livekit.on(RoomEvent.LocalTrackPublished, watchLocalMic)
    livekit.on(RoomEvent.LocalTrackUnpublished, unwatchLocalMic)
    livekit.on(RoomEvent.ActiveSpeakersChanged, onActiveSpeakersChanged)
    livekit.on(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackStatusChanged)
    livekit.on(RoomEvent.TrackMuted, onParticipantMediaChanged)
    livekit.on(RoomEvent.TrackUnmuted, onParticipantMediaChanged)
    livekit.on(RoomEvent.TrackPublished, onParticipantMediaChanged)
    livekit.on(RoomEvent.TrackUnpublished, onParticipantMediaChanged)
    livekit.on(RoomEvent.LocalTrackPublished, onParticipantMediaChanged)
    livekit.on(RoomEvent.ParticipantPermissionsChanged, this.onParticipantPermissionsChanged)
    livekit.on(RoomEvent.DataReceived, onDataReceived)
  }

  // Takes the room out of the session, and what it showed out of the call's stores.
  private detachRoom() {
    const {livekit} = this

    this.livekit = undefined
    livekit?.removeAllListeners()

    if (current === this) {
      speech.clear()
      clearCallReactions()
      speakingParticipants.set([])
      participantMediaState.set(new Map())
      callAudioBlocked.set(false)
    }

    return livekit
  }

  // A stuck or refused device joins without it, and only an abort reaches the caller.
  private async enableDevice(
    livekit: LiveKitRoom,
    options: CreateLocalTracksOptions,
    device: string,
  ) {
    try {
      await within(publishDevice(livekit, options, this.ended.signal), 15_000, this.ended.signal)
    } catch (e) {
      if (this.ended.signal.aborted) {
        throw e
      }

      // A prompt can't be withdrawn, so one answered later still turns the device on, which LiveKit's publish event shows.
      if (!(e instanceof TimeoutError)) {
        console.error(e)
        pushToast({theme: "error", message: `Could not access ${device}`})
      }
    }
  }

  // Our own leaves drop the room's listeners first, so this is LiveKit leaving on its own, as on page freeze or when its own reconnect gives up.
  private onDisconnected(livekit: LiveKitRoom) {
    if (this.getConnectedCall()) {
      // LiveKit unpublished the user's tracks before this, but the store still has their last mute state
      const {muted, cameraOn} = get(localCallMedia)
      const media = {
        muted,
        cameraOn,
        micDeviceId: livekit.getActiveDevice(DeviceKind.AudioInput),
        cameraDeviceId: livekit.getActiveDevice(DeviceKind.VideoInput),
      }
      const successor = new CallSession(this.url, this.h)

      successor.cameraOffInBackground = this.cameraOffInBackground
      void this.end()
      current = successor
      void successor.rejoin(media)
    }
  }

  private onParticipantPermissionsChanged: RoomEventCallbacks["participantPermissionsChanged"] = (
    _prevPermissions,
    participant,
  ) => {
    const call = this.getConnectedCall()

    if (call?.livekit.localParticipant === participant) {
      callState.set({...call, canPublishData: participant.permissions?.canPublishData ?? false})
    }
  }

  private onLocalTrackUnpublished = (publication: LocalTrackPublication) => {
    if (publication.source === Track.Source.ScreenShare) {
      this.setScreenShareOn(false)
    }
  }

  /** Locking the screen can suspend mic capture without ending the track, and leaves the camera held. */
  private onAppStateChange = ({isActive}: {isActive: boolean}) => {
    if (isActive) {
      void this.reacquireMicrophone()
      void this.restoreCameraFromBackground()
    } else if (isMobilePlatform) {
      void this.turnOffCameraInBackground()
    }
  }

  private async reacquireMicrophone() {
    const call = this.getConnectedCall()
    const publication = call?.livekit.localParticipant.getTrackPublication(Track.Source.Microphone)
    const track = publication?.audioTrack

    if (track && !track.isMuted && !track.isUserProvided) {
      // A capture device that died silently still reports readyState "live", but flips `muted` on the track.
      const {mediaStreamTrack} = track

      if (
        mediaStreamTrack.readyState !== "live" ||
        mediaStreamTrack.muted ||
        !mediaStreamTrack.enabled
      ) {
        try {
          await track.restartTrack()
        } catch {
          // Mute and unmute or a rejoin recovers the mic if this fails.
        }
      }
    }
  }

  private async turnOffCameraInBackground() {
    const call = this.getConnectedCall()

    if (call?.livekit.localParticipant.isCameraEnabled) {
      await setCamera(call.livekit, false)
      this.cameraOffInBackground = !call.livekit.localParticipant.isCameraEnabled
    }
  }

  private async restoreCameraFromBackground() {
    const call = this.getConnectedCall()

    if (call && this.cameraOffInBackground) {
      this.cameraOffInBackground = false
      await setCamera(call.livekit, true)
    }
  }
}

export const joinVoiceRoom = async (url: string, h: string, media: JoinMedia) => {
  const leaving = current?.end()
  const session = new CallSession(url, h)

  current = session
  callState.set({status: CallStatus.Joining, url, h})

  await session.join(media, leaving)
}

export const leaveVoiceRoom = async () => {
  await current?.end()
}

export const cancelJoinVoiceRoom = async () => {
  if (current && !current.getConnectedCall()) {
    await current.end()
  }
}

export const toggleMute = async () => {
  await current?.toggleMute()
}

export const toggleCamera = async () => {
  await current?.toggleCamera()
}

export const toggleScreenShare = async (pickSource: PickSource) => {
  await current?.toggleScreenShare(pickSource)
}

export const switchCallActiveDevice = async (kind: DeviceKind, targetDeviceId: string) => {
  await current?.switchDevice(kind, targetDeviceId)
}

// A browser that blocks autoplay lets the call's audio play only from a click, which calls this.
export const startCallAudio = async () => {
  await current?.startAudio()
}

export const sendCallReaction = async (emoji: string) => {
  await current?.sendReaction(emoji)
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

// The server announces a participant who isn't publishing up to 3s late, and until then their data has no participant
const onDataReceived: RoomEventCallbacks["dataReceived"] = (payload, participant, _kind, topic) => {
  if (participant && topic === CALL_REACTION_TOPIC) {
    const pubkey = pubkeyFromLiveKitIdentity(participant.identity)
    const emoji = parseCallReaction(textDecoder.decode(payload))

    if (pubkey && emoji && !get(derivePubkeyMuted(pubkey)) && allowCallReaction(pubkey)) {
      addCallReaction(pubkey, emoji)
    }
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

ScreenShare.onStopped(() => current?.setScreenShareOn(false))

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

export const getVideoTiles = ({livekit, screenShareOn}: ConnectedCall) => {
  const videoTiles: VideoTile[] = []
  const user = livekit.localParticipant

  if (user.isCameraEnabled) {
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
