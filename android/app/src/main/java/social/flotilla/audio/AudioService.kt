package social.flotilla.audio

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import social.flotilla.MainActivity
import social.flotilla.R

// Android freezes an app in the background, and the web view's audio and microphone with it, so this holds the app up while something plays or a call is on.
class AudioService : Service() {
  private var isPlaying = false
  private var isCallActive = false
  private var isForeground = false
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      START_PLAYBACK -> isPlaying = true
      STOP_PLAYBACK -> isPlaying = false
      START_CALL -> isCallActive = true
      STOP_CALL -> isCallActive = false
    }

    if (isPlaying || isCallActive) {
      hold(startId)
    } else {
      stopSelf(startId)
    }

    return START_NOT_STICKY
  }

  override fun onDestroy() {
    wakeLock?.release()
    wakeLock = null

    super.onDestroy()
  }

  private fun hold(startId: Int) {
    val notification = buildNotification()
    val isHeld = enterForeground(notification, getForegroundType())

    // Playback started with startForegroundService must reach the foreground, so it goes on without a refused microphone.
    if (!isHeld && isPlaying && isCallActive) {
      enterForeground(notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    }

    // A refused change keeps what the service already holds, and a call that holds nothing waits for the plugin to retry on resume.
    if (isForeground) {
      holdWakeLock()
    } else {
      stopSelf(startId)
    }
  }

  private fun enterForeground(notification: Notification, type: Int): Boolean =
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
      isForeground = true
      true
    } catch (error: IllegalStateException) {
      // Android 12 and later refuse a foreground service to an app that has gone to the background.
      Log.w(TAG, "The app cannot hold a foreground service right now", error)
      false
    } catch (error: SecurityException) {
      // Android 14 and later refuse a microphone service until the permission is granted and the app is in front.
      Log.w(TAG, "The app cannot hold the microphone right now", error)
      false
    }

  private fun getForegroundType(): Int {
    var type = 0

    if (isPlaying) {
      type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
    }

    if (isCallActive) {
      type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
    }

    return type
  }

  // The web view draws nothing with the screen off, so without this the cpu sleeps between buffers and starves the audio and the call's connection.
  private fun holdWakeLock() {
    if (wakeLock == null) {
      val power = getSystemService(PowerManager::class.java)

      wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "flotilla:audio").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
  }

  private fun buildNotification(): Notification {
    val builder = if (isCallActive) {
      createChannel(CALL_CHANNEL_ID, "Ongoing calls")
      NotificationCompat.Builder(this, CALL_CHANNEL_ID)
        .setContentTitle("Call in progress")
        .setContentText("Tap to return to ${applicationInfo.loadLabel(packageManager)}")
    } else {
      createChannel(PLAYBACK_CHANNEL_ID, "Audio playback")
      NotificationCompat.Builder(this, PLAYBACK_CHANNEL_ID)
        .setContentTitle("Playing audio")
    }

    val open = PendingIntent.getActivity(
      this,
      0,
      Intent(this, MainActivity::class.java),
      PendingIntent.FLAG_IMMUTABLE,
    )

    return builder
      .setSmallIcon(R.drawable.ic_stat_notify)
      .setContentIntent(open)
      .setOngoing(true)
      .setSilent(true)
      .build()
  }

  private fun createChannel(id: String, name: String) {
    NotificationManagerCompat.from(this).createNotificationChannel(
      NotificationChannelCompat.Builder(id, NotificationManagerCompat.IMPORTANCE_LOW)
        .setName(name)
        .build(),
    )
  }

  companion object {
    const val START_PLAYBACK = "social.flotilla.audio.START_PLAYBACK"
    const val STOP_PLAYBACK = "social.flotilla.audio.STOP_PLAYBACK"
    const val START_CALL = "social.flotilla.audio.START_CALL"
    const val STOP_CALL = "social.flotilla.audio.STOP_CALL"
    private const val TAG = "AudioService"
    private const val PLAYBACK_CHANNEL_ID = "audio_playback"
    private const val CALL_CHANNEL_ID = "ongoing_call"
    private const val NOTIFICATION_ID = 1

    // A plain start, unlike startForegroundService, lets the service give up without Android crashing the app for it.
    fun send(context: Context, action: String) {
      try {
        context.startService(Intent(context, AudioService::class.java).setAction(action))
      } catch (error: IllegalStateException) {
        // Android refuses this from the background while no foreground service runs: a stop has nothing to stop, and a call retries on resume.
        Log.w(TAG, "The app cannot start a service from the background", error)
      }
    }
  }
}
