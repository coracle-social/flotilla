<script lang="ts">
  import {navigate} from "@app/navigation/navigate"
  import {page} from "$app/stores"
  import cx from "classnames"
  import Microphone from "@assets/icons/microphone.svg?dataurl"
  import MicrophoneOff from "@assets/icons/microphone-off.svg?dataurl"
  import EndCall from "@assets/icons/end-call-rounded.svg?dataurl"
  import VolumeLoud from "@assets/icons/volume-loud.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Banner from "@app/components/Banner.svelte"
  import RelayLabel from "@app/components/RelayLabel.svelte"
  import {trackSubmit} from "@app/components/flows/submit"
  import {displayRoom} from "@app/areas/spaces/rooms"
  import * as pages from "@app/navigation/pages"
  import {
    CallStatus,
    callState,
    callAudioBlocked,
    deriveIsCallActiveElsewhere,
    isCallConnecting,
    leaveVoiceRoom,
    localCallMedia,
    startCallAudio,
    toggleMute,
  } from "@app/areas/spaces/calls"

  const {relay, h} = $derived($page.params)
  const routeUrl = $derived(relay ? pages.decodeRelay(relay) : undefined)

  // CallControlBar already shows full controls on the call's own room page.
  const isCallActiveElsewhere = $derived(
    deriveIsCallActiveElsewhere(routeUrl, typeof h === "string" ? h : undefined),
  )
  const visible = $derived($isCallActiveElsewhere)

  const activeCall = $derived($callState.status === CallStatus.Idle ? undefined : $callState)

  const roomName = $derived(activeCall ? displayRoom(activeCall.url, activeCall.h) : "")

  const goToRoom = () => {
    if (activeCall) {
      void navigate(pages.room.path({url: activeCall.url, h: activeCall.h}))
    }
  }

  const {submit: onPlayAudioClick} = trackSubmit(
    () => "Could not play the call's audio",
    startCallAudio,
  )

  const {submit: onMuteClick} = trackSubmit(() => "Could not change your microphone", toggleMute)

  const {submit: onLeaveClick} = trackSubmit(() => "Could not leave the call", leaveVoiceRoom)
</script>

{#if visible}
  <Banner>
    <Button
      class="flex min-w-0 flex-1 items-center gap-2 text-left"
      onclick={goToRoom}
      aria-label="Return to call in {roomName}">
      <span
        class={cx("h-2 w-2 shrink-0 rounded-full", {
          "animate-pulse bg-warning": isCallConnecting($callState),
          "bg-success": $callState.status === CallStatus.Connected,
        })}
        aria-hidden="true"></span>
      <span class="min-w-0 truncate text-sm">
        <span class="font-semibold">
          {#if $callState.status === CallStatus.Joining}
            Joining call…
          {:else if $callState.status === CallStatus.Reconnecting}
            Reconnecting…
          {:else}
            Voice connected
          {/if}
        </span>
        {#if activeCall}
          <span class="text-content-muted">
            · {roomName} / <RelayLabel url={activeCall.url} />
          </span>
        {/if}
      </span>
    </Button>
    <div class="flex shrink-0 items-center gap-2">
      {#if $callState.status === CallStatus.Connected}
        {#if $callAudioBlocked}
          <Button
            data-tip="Your browser held back the call's audio until you click"
            aria-label="Play call audio"
            class="button button-circle button-sm button-primary"
            onclick={onPlayAudioClick}>
            <Icon icon={VolumeLoud} size={4} />
          </Button>
        {/if}
        <Button
          aria-label={$localCallMedia.muted ? "Unmute microphone" : "Mute microphone"}
          aria-pressed={!$localCallMedia.muted}
          class={cx(
            "button button-circle button-sm",
            $localCallMedia.muted ? "button-neutral" : "button-primary",
          )}
          onclick={onMuteClick}>
          <Icon icon={$localCallMedia.muted ? MicrophoneOff : Microphone} size={4} />
        </Button>
      {/if}
      <Button
        aria-label={$callState.status === CallStatus.Joining
          ? "Cancel joining voice room"
          : "Leave voice room"}
        class="button button-circle button-sm button-error"
        onclick={onLeaveClick}>
        <Icon icon={EndCall} size={4} />
      </Button>
    </div>
  </Banner>
{/if}
