<script lang="ts">
  import {call} from "@welshman/lib"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Volume from "@assets/icons/volume.svg?dataurl"
  import Button from "@lib/components/Button.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ToggleInput from "@lib/components/ToggleInput.svelte"
  import {listMediaDevices, selectableDevices} from "@lib/audio/devices"
  import MicLevelMeter from "@app/components/MicLevelMeter.svelte"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import RelayLabel from "@app/components/RelayLabel.svelte"
  import {displayRoom} from "@app/areas/spaces/rooms"
  import {
    AbortError,
    TimeoutError,
    deriveCallParticipants,
    joinVoiceRoom,
    loadCallParticipants,
  } from "@app/areas/spaces/calls"
  import {popModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"

  type Props = {
    url: string
    h: string
  }

  const {url, h}: Props = $props()

  const participants = deriveCallParticipants(url, h)
  const participantPubkeys = $derived($participants.flatMap(p => (p.pubkey ? [p.pubkey] : [])))

  const loadDevices = async () => {
    const devices = await listMediaDevices()

    audioInputs = selectableDevices(devices, "audioinput")
    videoInputs = selectableDevices(devices, "videoinput")
  }

  // Opens a stream on the device being previewed, and returns what closes it.
  const preview = (
    constraints: MediaStreamConstraints,
    onTrack: (track: MediaStreamTrack | undefined) => void,
    onError: () => void,
  ) => {
    let stream: MediaStream | undefined
    let closed = false

    call(async () => {
      try {
        const granted = await navigator.mediaDevices.getUserMedia(constraints)

        if (closed) {
          granted.getTracks().forEach(t => t.stop())
        } else {
          stream = granted
          onTrack(granted.getTracks()[0])

          // Devices stay anonymous until access to their kind is granted.
          void loadDevices()
        }
      } catch {
        if (!closed) {
          onError()
        }
      }
    })

    return () => {
      closed = true
      stream?.getTracks().forEach(t => t.stop())
      onTrack(undefined)
    }
  }

  const showPreview = (track: MediaStreamTrack) => (video: HTMLVideoElement) => {
    video.srcObject = new MediaStream([track])
  }

  const cancel = () => {
    closing = true
    history.back()
  }

  const handleJoinError = (e: unknown) => {
    if (e instanceof AbortError) {
      return
    }
    console.error("Failed to join voice room", e)
    let message = "Failed to join voice room"
    if (e instanceof TimeoutError) {
      message = "Connection timed out. Please check your network and try again."
    } else if (e instanceof Error) {
      message = e.message
    }
    pushToast({theme: "error", message})
  }

  const join = async () => {
    closing = true
    popModal()
    await joinVoiceRoom(url, h, {
      muted: !micOn,
      micDeviceId: micDeviceId || undefined,
      cameraOn,
      cameraDeviceId: cameraDeviceId || undefined,
    }).catch(handleJoinError)
  }

  let micOn = $state(false)
  let cameraOn = $state(false)
  let closing = $state(false)
  let audioInputs = $state<MediaDeviceInfo[]>([])
  let videoInputs = $state<MediaDeviceInfo[]>([])
  let micDeviceId = $state("")
  let cameraDeviceId = $state("")
  let micTrack = $state<MediaStreamTrack | undefined>()
  let cameraTrack = $state<MediaStreamTrack | undefined>()
  let micError = $state(false)
  let cameraError = $state(false)

  $effect(() => {
    void loadCallParticipants(url, h)
    void loadDevices()
  })

  $effect(() => {
    micError = false

    if (micOn && !closing) {
      return preview(
        {audio: micDeviceId ? {deviceId: {exact: micDeviceId}} : true},
        track => {
          micTrack = track
        },
        () => {
          micError = true
        },
      )
    }
  })

  $effect(() => {
    cameraError = false

    if (cameraOn && !closing) {
      return preview(
        {video: cameraDeviceId ? {deviceId: {exact: cameraDeviceId}} : true},
        track => {
          cameraTrack = track
        },
        () => {
          cameraError = true
        },
      )
    }
  })
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Join call</ModalTitle>
      <ModalSubtitle>
        <span class="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
          <Icon icon={Volume} size={4} class="shrink-0" />
          <span class="truncate min-w-0">{displayRoom(url, h)}</span>
          <span>·</span>
          <RelayLabel {url} />
        </span>
      </ModalSubtitle>
    </ModalHeader>
    {#if participantPubkeys.length > 0}
      <div class="flex justify-center py-2">
        <ProfileCircles pubkeys={participantPubkeys} size={5} limit={3} />
      </div>
    {/if}
    <FieldInline>
      {#snippet label()}
        <p>Microphone</p>
      {/snippet}
      {#snippet input()}
        <span class="text-sm text-content-muted">{micOn ? "On" : "Off"}</span>
        <ToggleInput bind:checked={micOn} aria-label="Join with microphone on" />
      {/snippet}
    </FieldInline>
    <select class="select input w-full" bind:value={micDeviceId} aria-label="Microphone">
      <option value="">Default microphone</option>
      {#each audioInputs as d (d.deviceId)}
        <option value={d.deviceId}>
          {d.label || `Microphone ${d.deviceId.slice(0, 8)}…`}
        </option>
      {/each}
    </select>
    <MicLevelMeter
      track={micTrack}
      error={micError ? "Could not access this microphone." : undefined} />
    <FieldInline>
      {#snippet label()}
        <p>Camera</p>
      {/snippet}
      {#snippet input()}
        <span class="text-sm text-content-muted">{cameraOn ? "On" : "Off"}</span>
        <ToggleInput bind:checked={cameraOn} aria-label="Join with camera on" />
      {/snippet}
    </FieldInline>
    <select class="select input w-full" bind:value={cameraDeviceId} aria-label="Camera">
      <option value="">Default camera</option>
      {#each videoInputs as d (d.deviceId)}
        <option value={d.deviceId}>
          {d.label || `Camera ${d.deviceId.slice(0, 8)}…`}
        </option>
      {/each}
    </select>
    <div
      class="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl bg-surface-more text-sm text-content-muted">
      {#if cameraError}
        <p class="text-error">Could not access this camera.</p>
      {:else if cameraTrack}
        <video
          {@attach showPreview(cameraTrack)}
          autoplay
          muted
          playsinline
          class="absolute inset-0 h-full w-full -scale-x-100 object-cover"></video>
      {:else if cameraOn}
        <p>Starting camera…</p>
      {:else}
        <p>Camera is off</p>
      {/if}
    </div>
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={cancel}>
      <Icon icon={AltArrowLeft} />
      Cancel
    </Button>
    <Button class="button button-primary" onclick={join}>Join call</Button>
  </ModalFooter>
</Modal>
