package social.flotilla.audio

import android.content.Intent
import androidx.core.content.ContextCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "AudioPlayback")
class AudioPlaybackPlugin : Plugin() {
  @PluginMethod
  fun start(call: PluginCall) {
    try {
      ContextCompat.startForegroundService(
        context,
        Intent(context, AudioService::class.java).setAction(AudioService.START_PLAYBACK),
      )
      call.resolve()
    } catch (error: IllegalStateException) {
      // Android refuses a foreground service to an app that is already in the background.
      call.reject("The app cannot hold a foreground service right now", error)
    }
  }

  @PluginMethod
  fun stop(call: PluginCall) {
    AudioService.send(context, AudioService.STOP_PLAYBACK)
    call.resolve()
  }

  // Playback runs in the web view, which goes with the activity.
  override fun handleOnDestroy() {
    AudioService.send(context, AudioService.STOP_PLAYBACK)
  }
}
