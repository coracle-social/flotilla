<script lang="ts">
  import {fade} from "svelte/transition"
  import cx from "classnames"
  import Microphone from "@assets/icons/microphone.svg?dataurl"
  import MicrophoneOff from "@assets/icons/microphone-off.svg?dataurl"
  import VideocameraOff from "@assets/icons/videocamera-off.svg?dataurl"
  import VideocameraRecord from "@assets/icons/videocamera-record.svg?dataurl"
  import Monitor from "@assets/icons/monitor.svg?dataurl"
  import EndCall from "@assets/icons/end-call-rounded.svg?dataurl"
  import PhoneCallingRounded from "@assets/icons/phone-calling-rounded.svg?dataurl"
  import ChatRound from "@assets/icons/chat-round.svg?dataurl"
  import CloseCircle from "@assets/icons/close-circle.svg?dataurl"
  import Settings from "@assets/icons/settings.svg?dataurl"
  import VolumeLoud from "@assets/icons/volume-loud.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import VoiceCallAudioSettingsDialog from "@app/components/VoiceCallAudioSettingsDialog.svelte"
  import VoiceRoomJoinDialog from "@app/components/VoiceRoomJoinDialog.svelte"
  import ScreenSharePicker from "@app/components/ScreenSharePicker.svelte"
  import CallReactionButton from "@app/components/CallReactionButton.svelte"
  import {rooms} from "@app/core/plugins"
  import {ScreenShare} from "@app/areas/spaces/calls/screenShare"
  import type {PickSource} from "@app/areas/spaces/calls/screenShare"
  import {RoomType, getRoomType} from "@app/areas/spaces/rooms"
  import {pushModal} from "@app/navigation/dialogs"
  import {unreadDots} from "@app/tools/activity"
  import * as pages from "@app/navigation/pages"
  import {
    VideoCallLayout,
    videoCallLayout,
    CallState,
    currentCallSession,
    callAudioBlocked,
    callMicMuted,
    deriveRoomCallState,
    cancelJoinVoiceRoom,
    leaveVoiceRoom,
    startCallAudio,
    toggleCamera,
    toggleMute,
    toggleScreenShare,
  } from "@app/areas/spaces/calls"

  type Props = {
    url: string
    h: string
  }

  const {url, h}: Props = $props()

  const roomStore = $derived($rooms.forRoom(url, h))
  const room = $derived($roomStore)
  const isVoiceRoom = $derived(room !== undefined && getRoomType(room) === RoomType.Voice)

  const roomCallState = $derived(deriveRoomCallState(url, h))
  const joiningHere = $derived($roomCallState === CallState.Joining)
  const connectedHere = $derived($roomCallState === CallState.Connected)
  // callTargetRoom isn't cleared on cancel or leave, so it can still point at this room.
  const showJoin = $derived(isVoiceRoom && !joiningHere && !connectedHere)

  const openJoinDialog = () => pushModal(VoiceRoomJoinDialog, {url, h})
  const openCallSettings = () => pushModal(VoiceCallAudioSettingsDialog)

  const pickScreenShareSource: PickSource = sources =>
    new Promise(resolve => {
      pushModal(ScreenSharePicker, {sources, onSelect: resolve}, {size: "large"})
    })

  const onScreenShareClick = () => toggleScreenShare(pickScreenShareSource)

  const roomPath = $derived(pages.room.path({url, h}))
  const chatUnread = $derived($unreadDots.has(roomPath))
  const isChatPanelActive = $derived($videoCallLayout === VideoCallLayout.Split)

  const canShareScreen = ScreenShare.isSupported()

  const buttonClass = "button button-circle max-md:h-9 max-md:w-9"

  const onChatToggle = () => {
    videoCallLayout.update(p =>
      p === VideoCallLayout.Split ? VideoCallLayout.Video : VideoCallLayout.Split,
    )
  }
</script>

{#if joiningHere || connectedHere || showJoin}
  <!-- every state shares this grid cell so switching between them cross-fades in
       place instead of pushing/jumping past each other as flex siblings. -->
  <div class="grid items-center justify-center">
    {#if joiningHere}
      <div
        in:fade={{duration: 160}}
        out:fade={{duration: 120}}
        class="col-start-1 row-start-1 flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface/95 px-1.5 shadow-xl backdrop-blur-md">
        <span
          data-tip="Joining call…"
          role="status"
          aria-label="Joining call"
          class="spinner spinner-sm mx-1.5 shrink-0"></span>
        <Button
          data-tip="Cancel"
          aria-label="Cancel joining voice room"
          class="button button-circle button-sm button-neutral"
          onclick={cancelJoinVoiceRoom}>
          <Icon icon={CloseCircle} size={4} />
        </Button>
      </div>
    {/if}
    {#if connectedHere}
      <div
        in:fade={{duration: 160}}
        out:fade={{duration: 120}}
        class="relative col-start-1 row-start-1 flex items-center gap-1.5 rounded-full border border-line bg-surface/95 p-1.5 shadow-xl backdrop-blur-md md:gap-2 md:p-2">
        {#if $callAudioBlocked}
          <Button
            data-tip="Your browser held back the call's audio until you click"
            class="button button-sm button-primary absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full shadow-xl"
            onclick={startCallAudio}>
            <Icon icon={VolumeLoud} size={4} />
            Play call audio
          </Button>
        {/if}
        <Button
          data-tip={$callMicMuted ? "Unmute" : "Mute"}
          aria-label={$callMicMuted ? "Unmute microphone" : "Mute microphone"}
          aria-pressed={!$callMicMuted}
          class={cx(buttonClass, $callMicMuted ? "button-neutral" : "button-primary")}
          onclick={toggleMute}>
          <Icon icon={$callMicMuted ? MicrophoneOff : Microphone} size={4.5} />
        </Button>
        {#if $currentCallSession}
          <Button
            data-tip={$currentCallSession.cameraOn ? "Stop camera" : "Start camera"}
            aria-label={$currentCallSession.cameraOn ? "Turn off camera" : "Turn on camera"}
            aria-pressed={$currentCallSession.cameraOn}
            class={cx(
              buttonClass,
              $currentCallSession.cameraOn ? "button-primary" : "button-neutral",
            )}
            onclick={toggleCamera}>
            <Icon
              icon={$currentCallSession.cameraOn ? VideocameraRecord : VideocameraOff}
              size={4.5} />
          </Button>
          {#if canShareScreen}
            <Button
              data-tip={$currentCallSession.screenShareOn ? "Stop sharing" : "Share screen"}
              aria-label={$currentCallSession.screenShareOn
                ? "Stop sharing screen"
                : "Share screen"}
              aria-pressed={$currentCallSession.screenShareOn}
              class={cx(
                buttonClass,
                $currentCallSession.screenShareOn ? "button-primary" : "button-neutral",
              )}
              onclick={onScreenShareClick}>
              <Icon icon={Monitor} size={4.5} />
            </Button>
          {/if}
        {/if}
        <CallReactionButton class={cx(buttonClass, "button-neutral")} />
        <Button
          data-tip="Call settings"
          aria-label="Call settings"
          class={cx(buttonClass, "button-neutral")}
          onclick={openCallSettings}>
          <Icon icon={Settings} size={4.5} />
        </Button>
        <Button
          data-tip="Toggle chat"
          aria-label="Toggle chat panel"
          aria-pressed={isChatPanelActive}
          class={cx(
            buttonClass,
            "relative",
            isChatPanelActive ? "button-primary" : "button-neutral",
          )}
          onclick={onChatToggle}>
          <Icon icon={ChatRound} size={4.5} />
          {#if chatUnread}
            <span
              class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-surface"
              aria-hidden="true"></span>
          {/if}
        </Button>
        <div class="mx-0.5 h-6 w-px shrink-0 bg-line" aria-hidden="true"></div>
        <Button
          data-tip="Leave call"
          aria-label="Leave voice room"
          class={cx(buttonClass, "button-error")}
          onclick={leaveVoiceRoom}>
          <Icon icon={EndCall} size={5} />
        </Button>
      </div>
    {/if}
    {#if showJoin}
      <div in:fade={{duration: 160}} out:fade={{duration: 120}} class="col-start-1 row-start-1">
        <Button
          data-tip="Join call"
          aria-label="Join voice room"
          class="button button-ghost button-circle"
          onclick={openJoinDialog}>
          <Icon icon={PhoneCallingRounded} size={4.5} />
        </Button>
      </div>
    {/if}
  </div>
{/if}
