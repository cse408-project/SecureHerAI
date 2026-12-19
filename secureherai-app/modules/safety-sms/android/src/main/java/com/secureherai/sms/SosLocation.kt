package com.secureherai.sms

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.*
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONArray
import org.json.JSONObject

// Independent of Safety Mode. Only continue alerts confirmed while the app was visible.
class SosLocation : Service(), LocationListener {
  private data class Session(val api: String, val token: String, val ids: Set<String>, val bn: Boolean)
  private val manager by lazy { getSystemService(LocationManager::class.java) }
  private val worker = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private val busy = AtomicBoolean()
  private var started = false
  private var lastFix = 0L
  private var lastCheck = 0L
  @Volatile private var closed = false

  companion object {
    @Volatile private var session: Session? = null
    @Volatile var foreground = true
    @Volatile var running = false
      private set

    fun configure(c: Context, api: String, token: String, ids: List<String>, bn: Boolean) {
      if (ids.isEmpty()) {
        session = null
        c.stopService(Intent(c,SosLocation::class.java))
        return
      }
      val next = Session(api,token,ids.toSet(),bn)
      if (next == session && running) return
      session = next
      ContextCompat.startForegroundService(c,Intent(c,SosLocation::class.java))
    }
  }

  override fun onBind(intent: Intent?) = null

  @Suppress("MissingPermission")
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val config = session ?: run { stopSelf(); return START_NOT_STICKY }
    try {
      val channel = "sos-location"
      val notifications = getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) notifications.createNotificationChannel(
        NotificationChannel(channel,"SOS location",NotificationManager.IMPORTANCE_LOW))
      val note = NotificationCompat.Builder(this,channel).setSmallIcon(android.R.drawable.ic_menu_mylocation)
        .setOngoing(true).setOnlyAlertOnce(true).setContentTitle("SecureHerAI · SOS")
        .setContentText(if (config.bn) "এসওএসের জন্য লোকেশন শেয়ার করা হচ্ছে" else "Sharing location during active SOS")
      packageManager.getLaunchIntentForPackage(packageName)?.let {
        note.setContentIntent(PendingIntent.getActivity(this,0,it,PendingIntent.FLAG_IMMUTABLE))
      }
      if (Build.VERSION.SDK_INT >= 29) startForeground(604086,note.build(),ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
      else startForeground(604086,note.build())
      if (!started) {
        val available = manager.allProviders
        val sources = if ("fused" in available) listOf("fused")
          else listOf(LocationManager.NETWORK_PROVIDER,LocationManager.GPS_PROVIDER).filter { it in available }
        check(sources.isNotEmpty())
        sources.forEach { manager.requestLocationUpdates(it,30000L,0f,this,Looper.getMainLooper()) }
        started = true
        running = true
        main.postDelayed(checkStatus,45000L)
      }
    } catch (_: Exception) { stopSelf() }
    return START_NOT_STICKY
  }

  private val checkStatus = object : Runnable {
    override fun run() {
      if (closed) return
      if (!foreground && SystemClock.elapsedRealtime()-lastCheck >= 40000) send(null)
      main.postDelayed(this,45000L)
    }
  }

  override fun onLocationChanged(fix: Location) {
    if (closed || foreground || !fix.hasAccuracy() || fix.accuracy !in 0f..250f ||
        System.currentTimeMillis()-fix.time !in -10000L..30000L || fix.time-lastFix < 25000) return
    lastFix = fix.time
    send(fix)
  }

  private fun send(fix: Location?) {
    val current = session ?: return
    if (!busy.compareAndSet(false,true)) return
    lastCheck = SystemClock.elapsedRealtime()
    worker.execute {
      try {
        if (closed || current !== session) return@execute
        val keep = current.ids.toMutableSet()
        if (fix == null) {
          request(current,"/sos/alerts/live",null) { response ->
            val live = JSONArray(response)
            keep.retainAll((0 until live.length()).map { live.getJSONObject(it).getString("id") }.toSet())
          }
        } else {
          val body = JSONObject().put("latitude",fix.latitude).put("longitude",fix.longitude)
            .put("observedAt",Instant.ofEpochMilli(fix.time).toString()).put("accuracyMeters",fix.accuracy.toDouble())
          for (id in current.ids) {
            if (closed || current !== session) break
            if (request(current,"/sos/alerts/$id/location",body) {} == 404) keep.remove(id)
          }
        }
        main.post {
          if (!closed && current === session && keep != current.ids) {
            session = current.copy(ids=keep)
            if (keep.isEmpty()) stopSelf()
          }
        }
      } catch (_: java.io.IOException) {
        // Wait for the next fresh fix. Do not replay stale coordinates.
      } catch (_: org.json.JSONException) {
        // Retry the status check on the next interval.
      } finally { busy.set(false) }
    }
  }

  private fun request(s: Session, path: String, body: JSONObject?, read: (String) -> Unit): Int {
    val connection = URL(s.api+path).openConnection() as HttpURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 5000
      connection.readTimeout = 7000
      connection.setRequestProperty("Authorization","Bearer "+s.token)
      if (body != null) {
        connection.requestMethod = "PUT"
        connection.doOutput = true
        connection.setRequestProperty("Content-Type","application/json")
        connection.outputStream.use { it.write(body.toString().toByteArray()) }
      }
      val code = connection.responseCode
      if (code == 401 || code == 403) main.post { if (s === session) stopSelf() }
      if (code in 200..299) connection.inputStream.bufferedReader().use { read(it.readText()) }
      return code
    } finally { connection.disconnect() }
  }

  override fun onProviderDisabled(provider: String) {}
  override fun onProviderEnabled(provider: String) {}
  @Deprecated("Legacy location callback")
  override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

  override fun onDestroy() {
    closed = true
    running = false
    main.removeCallbacksAndMessages(null)
    runCatching { manager.removeUpdates(this) }
    worker.shutdownNow()
    super.onDestroy()
  }
}
