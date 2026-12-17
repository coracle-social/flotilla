package social.flotilla.audio

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "CallService")
class CallServicePlugin : Plugin() {
  // A call can begin before the microphone permission is granted or while the app is in the background, so each return to the app tries again.
  @Volatile private var isCallActive = false

  @PluginMethod
  fun start(call: PluginCall) {
    isCallActive = true
    AudioService.send(context, AudioService.START_CALL)
    call.resolve()
  }

  @PluginMethod
  fun stop(call: PluginCall) {
    isCallActive = false
    AudioService.send(context, AudioService.STOP_CALL)
    call.resolve()
  }

  override fun handleOnResume() {
    if (isCallActive) {
      AudioService.send(context, AudioService.START_CALL)
    }
  }

  // The call runs in the web view, which goes with the activity.
  override fun handleOnDestroy() {
    AudioService.send(context, AudioService.STOP_CALL)
  }
}
