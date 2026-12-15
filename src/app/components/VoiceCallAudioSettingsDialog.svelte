<script lang="ts">
  import {
    RoomEvent,
    Track,
    supportsAudioOutputSelection,
    type Room as LiveKitRoom,
  } from "livekit-client"
  import Button from "@lib/components/Button.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import {listMediaDevices, requestDevicePermission, selectableDevices} from "@lib/audio/devices"
  import MicLevelMeter from "@app/components/MicLevelMeter.svelte"
  import {trackSubmit} from "@app/components/flows/submit"
  import {CallStatus, callState, DeviceKind, switchCallActiveDevice} from "@app/areas/spaces/calls"
  import {popModal} from "@app/navigation/dialogs"

  const selectValueForActiveDevice = (livekit: LiveKitRoom, kind: DeviceKind): string => {
    const livekitDeviceId = livekit.getActiveDevice(kind)
    if (livekitDeviceId === undefined || livekitDeviceId === "" || livekitDeviceId === "default") {
      return ""
    }
    return livekitDeviceId
  }

  let audioInputs = $state<MediaDeviceInfo[]>([])
  let audioOutputs = $state<MediaDeviceInfo[]>([])
  let videoInputs = $state<MediaDeviceInfo[]>([])
  let selectedInput = $state("")
  let selectedOutput = $state("")
  let selectedVideo = $state("")
  let micTrack = $state<MediaStreamTrack | undefined>(undefined)

  const readMicTrack = (livekit: LiveKitRoom): MediaStreamTrack | undefined =>
    livekit.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack

  const loadDevices = async () => {
    let devices = await listMediaDevices()

    // A call joins audio-only, so the camera has to be asked for before one can be picked.
    if (selectableDevices(devices, "videoinput").length === 0) {
      await requestDevicePermission({video: true})

      devices = await listMediaDevices()
    }

    audioInputs = selectableDevices(devices, "audioinput")
    audioOutputs = selectableDevices(devices, "audiooutput")
    videoInputs = selectableDevices(devices, "videoinput")
  }

  $effect(() => {
    loadDevices()
    navigator.mediaDevices?.addEventListener?.("devicechange", loadDevices)
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", loadDevices)
  })

  $effect(() => {
    const state = $callState
    if (state.status !== CallStatus.Connected) {
      popModal()
      return
    }
    const {livekit} = state
    selectedInput = selectValueForActiveDevice(livekit, DeviceKind.AudioInput)
    selectedOutput = selectValueForActiveDevice(livekit, DeviceKind.AudioOutput)
    selectedVideo = selectValueForActiveDevice(livekit, DeviceKind.VideoInput)

    // Mute and unmute publishes or unpublishes the microphone track.
    const refreshMicTrack = () => {
      micTrack = readMicTrack(livekit)
    }
    refreshMicTrack()
    livekit.on(RoomEvent.LocalTrackPublished, refreshMicTrack)
    livekit.on(RoomEvent.LocalTrackUnpublished, refreshMicTrack)
    return () => {
      livekit.off(RoomEvent.LocalTrackPublished, refreshMicTrack)
      livekit.off(RoomEvent.LocalTrackUnpublished, refreshMicTrack)
    }
  })

  const {loading: switching, submit: switchDevice} = trackSubmit(
    () => "Could not change the device",
    switchCallActiveDevice,
  )

  const onInputChange = async () => {
    await switchDevice(DeviceKind.AudioInput, selectedInput)
    // Switching device restarts the LocalAudioTrack in place rather than emitting a publish event.
    if ($callState.status === CallStatus.Connected) {
      micTrack = readMicTrack($callState.livekit)
    }
  }

  const onOutputChange = () => switchDevice(DeviceKind.AudioOutput, selectedOutput)

  const onVideoChange = () => switchDevice(DeviceKind.VideoInput, selectedVideo)

  const onDone = () => {
    popModal()
  }

  // Output not support in Safari
  const canPickOutput = supportsAudioOutputSelection()
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Call settings</ModalTitle>
      <ModalSubtitle>Microphone, speaker, and camera for this call.</ModalSubtitle>
    </ModalHeader>
    <div class="flex flex-col gap-4 pt-2">
      <FieldInline>
        {#snippet label()}
          <p>Microphone</p>
        {/snippet}
        {#snippet input()}
          <select
            class="select input w-full"
            bind:value={selectedInput}
            onchange={onInputChange}
            disabled={$switching}
            aria-label="Microphone">
            <option value="">Default microphone</option>
            {#each audioInputs as d (d.deviceId)}
              <option value={d.deviceId}>
                {d.label || `Microphone ${d.deviceId.slice(0, 8)}…`}
              </option>
            {/each}
          </select>
        {/snippet}
      </FieldInline>
      <MicLevelMeter track={micTrack} offMessage="Microphone is off — unmute to test it" />
      {#if canPickOutput}
        <FieldInline>
          {#snippet label()}
            <p>Speaker</p>
          {/snippet}
          {#snippet input()}
            <select
              class="select input w-full"
              bind:value={selectedOutput}
              onchange={onOutputChange}
              disabled={$switching}
              aria-label="Speaker">
              <option value="">Default speaker</option>
              {#each audioOutputs as d (d.deviceId)}
                <option value={d.deviceId}>
                  {d.label || `Speaker ${d.deviceId.slice(0, 8)}…`}
                </option>
              {/each}
            </select>
          {/snippet}
        </FieldInline>
      {/if}
      <FieldInline>
        {#snippet label()}
          <p>Camera</p>
        {/snippet}
        {#snippet input()}
          <select
            class="select input w-full"
            bind:value={selectedVideo}
            onchange={onVideoChange}
            disabled={$switching}
            aria-label="Camera">
            <option value="">Default camera</option>
            {#each videoInputs as d (d.deviceId)}
              <option value={d.deviceId}>
                {d.label || `Camera ${d.deviceId.slice(0, 8)}…`}
              </option>
            {/each}
          </select>
        {/snippet}
      </FieldInline>
    </div>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-primary button-block" onclick={onDone}>Done</Button>
  </ModalFooter>
</Modal>
