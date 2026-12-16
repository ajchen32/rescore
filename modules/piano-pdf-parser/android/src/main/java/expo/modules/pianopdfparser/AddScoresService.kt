package expo.modules.pianopdfparser

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.ResultReceiver
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.os.bundleOf
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Adds PDFs to the library without opening Rescore (Moose's "Add to Rescore"). Takes the same intent as
 * MainActivity's ADD_SCORES, plus EXTRA_RESULT: a ResultReceiver told what was added when it's done.
 * The work runs in JS (the "RescoreAddScores" task in lib/backgroundAdd.ts) under a notification.
 */
class AddScoresService : HeadlessJsTaskService() {

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val receiver = intent?.let { resultReceiver(it) }
    try {
      val count = intent?.getStringArrayListExtra(PianoPdfParserModule.EXTRA_TITLES)?.size ?: 0
      ServiceCompat.startForeground(
        this, NOTIFICATION_ID, notification(count),
        if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0,
      )
    } catch (e: Exception) {
      // Android didn't allow it in the background; the sender opens Rescore instead.
      receiver?.send(RESULT_NOT_STARTED, null)
      stopSelf(startId)
      return START_NOT_STICKY
    }
    super.onStartCommand(intent, flags, startId)
    if (pending.isEmpty()) {
      stopSelf(startId)
    }
    // A restart would have lost the sender's read access to the files.
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    intent ?: return null
    val receiver = resultReceiver(intent)
    val files = runCatching { copySharedFiles(this, intent) }.getOrDefault(emptyList())
    if (files.isEmpty()) {
      receiver?.send(RESULT_DONE, bundleOf("added" to arrayListOf<String>(), "failed" to arrayListOf("the music")))
      return null
    }
    val token = UUID.randomUUID().toString()
    pending[token] = Pending(receiver, files.map { (it["title"] ?: it["name"]).toString() })
    val data = Arguments.makeNativeMap(mapOf("token" to token, "files" to files))
    return HeadlessJsTaskConfig(TASK, data, TIMEOUT_MS, true)
  }

  override fun onDestroy() {
    // Tasks that ended without reporting (an error or the timeout) count as failed.
    for (token in pending.keys.toList()) {
      finish(token, emptyList(), pending[token]?.titles ?: emptyList())
    }
    super.onDestroy()
  }

  private fun notification(count: Int): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL) == null) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Adding scores", NotificationManager.IMPORTANCE_LOW)
      )
    }
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle(if (count > 1) "Adding $count scores to your library" else "Adding a score to your library")
      .setProgress(0, 0, true)
      .setOngoing(true)
      .setSilent(true)
      .build()
  }

  private class Pending(val receiver: ResultReceiver?, val titles: List<String>)

  companion object {
    const val TASK = "RescoreAddScores"
    const val EXTRA_RESULT = "com.pianopdfparser.app.extra.RESULT"
    /** Sent to EXTRA_RESULT when done, with "added" and "failed" (score titles). */
    const val RESULT_DONE = 1
    /** Sent when the service couldn't run in the background; nothing was added. */
    const val RESULT_NOT_STARTED = 2
    private const val CHANNEL = "adding-scores"
    private const val NOTIFICATION_ID = 4107
    private const val TIMEOUT_MS = 30L * 60 * 1000

    private val pending = ConcurrentHashMap<String, Pending>()

    @Suppress("DEPRECATION")
    private fun resultReceiver(intent: Intent): ResultReceiver? = runCatching {
      if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(EXTRA_RESULT, ResultReceiver::class.java)
      else intent.getParcelableExtra<ResultReceiver>(EXTRA_RESULT)
    }.getOrNull()

    /** Called from JS when a background add ends. */
    fun finish(token: String, added: List<String>, failed: List<String>) {
      val done = pending.remove(token) ?: return
      runCatching {
        done.receiver?.send(RESULT_DONE, bundleOf("added" to ArrayList(added), "failed" to ArrayList(failed)))
      }
    }
  }
}
