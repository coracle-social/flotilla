<script module lang="ts">
  import {writable} from "svelte/store"

  // The call the user put away to read the conversation, which the banner then shows instead.
  export const minimizedDirectCallId = writable<string | undefined>()
</script>

<script lang="ts">
  import cx from "classnames"
  import {pluck} from "@welshman/lib"
  import Microphone from "@assets/icons/microphone.svg?dataurl"
  import MicrophoneOff from "@assets/icons/microphone-off.svg?dataurl"
  import VideocameraOff from "@assets/icons/videocamera-off.svg?dataurl"
  import VideocameraRecord from "@assets/icons/videocamera-record.svg?dataurl"
  import Videocamera from "@assets/icons/videocamera.svg?dataurl"
  import PhoneCallingRounded from "@assets/icons/phone-calling-rounded.svg?dataurl"
  import EndCall from "@assets/icons/end-call-rounded.svg?dataurl"
  import MinimizeSquare from "@assets/icons/minimize-square-minimalistic.svg?dataurl"
  import VolumeLoud from "@assets/icons/volume-loud.svg?dataurl"
  import {showStream} from "@lib/html"
  import {isLiveCall} from "@lib/calls"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import ProfileCircle from "@app/components/ProfileCircle.svelte"
  import ProfileCircles from "@app/components/ProfileCircles.svelte"
  import ConversationTitle from "@app/components/ConversationTitle.svelte"
  import DirectCallTile from "@app/components/DirectCallTile.svelte"
  import DirectCallStatus from "@app/components/DirectCallStatus.svelte"
  import DirectCallPrivacy from "@app/components/DirectCallPrivacy.svelte"
  import {isCallAudioBlocked, playCallAudio} from "@app/components/DirectCallAudio.svelte"
  import {trackSubmit} from "@app/components/flows/submit"
  import {
    acceptDirectCall,
    directCallLocalStream,
    directCallState,
    hangupDirectCall,
    isDirectCallCameraOn,
    isDirectCallMuted,
    rejectDirectCall,
    setDirectCallCamera,
    setDirectCallMuted,
  } from "@app/tools/calls"

  const call = $derived(isLiveCall($directCallState) ? $directCallState : undefined)
  const pubkeys = $derived(call ? pluck("pubkey", call.peers) : [])
  const buttonClass = "button button-circle"

  const minimize = () => minimizedDirectCallId.set(call?.id)

  const toggleMuted = () => setDirectCallMuted(!$isDirectCallMuted)

  const {submit: toggleCamera} = trackSubmit(
    () => "Failed to change your camera.",
    () => setDirectCallCamera(!$isDirectCallCameraOn),
  )

  const {submit: hangup} = trackSubmit(() => "Failed to hang up.", hangupDirectCall)

  const {loading: accepting, submit: accept} = trackSubmit(
    () => "Failed to answer the call.",
    acceptDirectCall,
  )

  const {loading: declining, submit: decline} = trackSubmit(
    () => "Failed to decline the call.",
    rejectDirectCall,
  )
</script>

{#if call}
  <section aria-label="Call" class="absolute inset-0 z-nav flex flex-col bg-surface">
    <div class="flex items-center gap-3 p-4">
      {#if pubkeys.length > 1}
        <ProfileCircles {pubkeys} size={6} />
      {:else}
        <ProfileCircle pubkey={pubkeys[0]} size={8} />
      {/if}
      <div class="flex min-w-0 flex-1 flex-col">
        <p class="truncate font-semibold">
          <ConversationTitle {pubkeys} />
        </p>
        <p class="text-sm text-content-muted">
          <DirectCallStatus {call} />
        </p>
      </div>
      <Button
        aria-label="Minimize the call"
        class="button button-ghost button-sm button-circle"
        onclick={minimize}>
        <Icon icon={MinimizeSquare} size={5} />
      </Button>
    </div>
    <div class="@container relative min-h-0 flex-1 px-4">
      <div
        class={cx("grid h-full auto-rows-fr gap-2", {
          "@sm:grid-cols-2": pubkeys.length > 1,
          "@2xl:grid-cols-3": pubkeys.length > 4,
        })}>
        {#each pubkeys as pubkey (pubkey)}
          <DirectCallTile {pubkey} />
        {/each}
      </div>
      {#if $isDirectCallCameraOn && $directCallLocalStream}
        <video
          {@attach showStream($directCallLocalStream)}
          autoplay
          muted
          playsinline
          aria-label="Your camera"
          class="absolute bottom-3 right-7 aspect-video w-28 -scale-x-100 rounded-xl border border-line object-cover shadow-lg @md:w-40"
        ></video>
      {/if}
      <DirectCallPrivacy class="absolute left-6 top-2" />
    </div>
    <div class="flex min-h-20 items-center justify-center gap-3 p-4">
      {#if call.status === "incoming"}
        <Button class="button button-error" disabled={$accepting || $declining} onclick={decline}>
          <Spinner loading={$declining}>
            <Icon icon={EndCall} size={4} />
            Decline
          </Spinner>
        </Button>
        <Button class="button button-primary" disabled={$accepting || $declining} onclick={accept}>
          <Spinner loading={$accepting}>
            {#if call.type === "video"}
              <Icon icon={Videocamera} size={4} />
            {:else}
              <Icon icon={PhoneCallingRounded} size={4} />
            {/if}
            Accept
          </Spinner>
        </Button>
      {:else}
        {#if $isCallAudioBlocked}
          <Button class="button button-primary" onclick={playCallAudio}>
            <Icon icon={VolumeLoud} size={4} />
            Play call audio
          </Button>
        {/if}
        <Button
          aria-label={$isDirectCallMuted ? "Unmute microphone" : "Mute microphone"}
          aria-pressed={!$isDirectCallMuted}
          class={cx(buttonClass, $isDirectCallMuted ? "button-neutral" : "button-primary")}
          onclick={toggleMuted}>
          <Icon icon={$isDirectCallMuted ? MicrophoneOff : Microphone} size={5} />
        </Button>
        <Button
          aria-label={$isDirectCallCameraOn ? "Turn off camera" : "Turn on camera"}
          aria-pressed={$isDirectCallCameraOn}
          class={cx(buttonClass, $isDirectCallCameraOn ? "button-primary" : "button-neutral")}
          onclick={toggleCamera}>
          <Icon icon={$isDirectCallCameraOn ? VideocameraRecord : VideocameraOff} size={5} />
        </Button>
        <Button aria-label="Hang up" class={cx(buttonClass, "button-error")} onclick={hangup}>
          <Icon icon={EndCall} size={5} />
        </Button>
      {/if}
    </div>
  </section>
{/if}
