<script lang="ts">
  import {onMount} from "svelte"
  import {noop} from "@welshman/lib"
  import {onCallEvent, type CallEvent} from "@app/areas/spaces/calls"
  import {pushToast} from "@app/navigation/toast"

  const play = (src: string) => {
    new Audio(src).play().catch(noop)
  }

  const onEvent = (event: CallEvent) => {
    if (event.type === "joined" || event.type === "participant-joined") {
      play("/join-voice-room.mp3")
    } else if (event.type === "left") {
      play("/leave-voice-room.mp3")
    } else if (event.type === "lost") {
      pushToast({theme: "error", message: "Voice connection lost."})
    }
  }

  onMount(() => onCallEvent(onEvent))
</script>
