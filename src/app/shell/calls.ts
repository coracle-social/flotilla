import {noop} from "@welshman/lib"
import {Capacitor, registerPlugin} from "@capacitor/core"
import {isAnyCallActive} from "@app/tools/calls"

type CallServicePlugin = {
  start(): Promise<void>
  stop(): Promise<void>
}

const CallService = registerPlugin<CallServicePlugin>("CallService")

// Android silences the microphone of an app in the background, so a foreground service holds it while any call is on.
export const syncCallService = () => {
  if (Capacitor.getPlatform() === "android") {
    return isAnyCallActive.subscribe(isActive => {
      if (isActive) {
        CallService.start().catch(console.error)
      } else {
        CallService.stop().catch(console.error)
      }
    })
  }

  return noop
}
