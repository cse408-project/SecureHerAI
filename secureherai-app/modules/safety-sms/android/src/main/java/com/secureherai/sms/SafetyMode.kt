package com.secureherai.sms

import android.app.*
import android.content.*
import android.graphics.Color
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.*
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.*
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.*

internal class SafetyMode(private val service: VoiceWatch, config: JSONObject) : LocationListener {
  val id = config.getString("id")
  val owner = config.getString("owner")
  val endsAt = config.getLong("endsAt")
  private val untilStopped = config.optBoolean("untilStopped")
  private val bn = config.optBoolean("bn")
  private val api = config.getString("api")
  @Volatile var liveAlert: String? = null
  private val token = config.getString("token")
  private val manager = service.getSystemService(LocationManager::class.java)
  private val notifications = service.getSystemService(NotificationManager::class.java)
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private val checking = AtomicBoolean()
  private val zone = ZoneState()
  private val channel = "safety-mode"
  private val warningChannel = "secureher-trip-warnings"
  private val warningId = 604085
  private var presence: String? = null
  private var presenceAt = 0L
  private var presenceEnd = 0L
  private var cache: JSONObject? = null
  private var cacheUntil = 0L
  private var centerLat = 0
  private var centerLng = 0
  @Volatile private var paused = false
  @Volatile private var version = 0L
  @Volatile private var closed = false
  @Volatile var voice = false
  @Volatile var tilt = false
  @Volatile var result = ""
  @Volatile var issue = false
  @Volatile private var source = ""
  @Volatile private var texts = ""

  fun resetAlert() {
    liveAlert = null
    source = ""
    texts = ""
    result = ""
    refresh()
  }

  fun delivery(job: JSONObject) {
    if (closed || job.optString("owner") != owner || job.optString("safetyId") != id) return
    if (job.has("alert")) liveAlert = job.getString("alert")
    val body = job.getJSONObject("body")
    source = if (body.has("motionAt")) tr("Motion","মোশন") else tr("Voice","কণ্ঠ")
    val total = body.getJSONArray("deviceSmsRecipients").length()
    val results = job.getJSONObject("results")
    val sent = results.keys().asSequence().count { results.optString(it) == "DEVICE_SENT" }
    texts = when {
      total == 0 -> tr("No direct SMS","সিম থেকে এসএমএস যায়নি")
      results.length() < total -> tr("Sending SMS","এসএমএস যাচ্ছে") + " $sent/$total"
      else -> tr("SMS sent","এসএমএস পাঠানো হয়েছে") + " $sent/$total"
    }
    if (result == "pending" && job.has("alert")) result = "sent"
    refresh()
  }
  private val expires = Runnable { if (!closed) service.endMode(id) }
  private val tick = object : Runnable {
    override fun run() {
      if (closed) return
      if (System.currentTimeMillis() >= endsAt) { service.endMode(id); return }
      if (zone.updated > 0 && System.currentTimeMillis() - zone.updated > 180000) {
        zone.reset()
        paused = true
        worker.execute { forgetPresence() }
      }
      refresh()
      main.postDelayed(this, 15000)
    }
  }

  private fun tr(en: String, bangla: String) = if (bn) bangla else en

  fun note(): Notification {
    if (Build.VERSION.SDK_INT >= 26) {
      notifications.createNotificationChannel(NotificationChannel(channel,"Safety Mode",NotificationManager.IMPORTANCE_LOW))
      notifications.createNotificationChannel(NotificationChannel(warningChannel,"Nearby activity warnings",NotificationManager.IMPORTANCE_HIGH))
    }
    val (label, color) = when (zone.level) {
      "RED" -> tr("High activity","বেশি ঘটনা") to "#D12B4A"
      "YELLOW" -> tr("Elevated activity","বাড়তি ঘটনা") to "#E7A318"
      "GREEN" -> tr("Lower activity","কম ঘটনা") to "#208257"
      else -> tr("Zone unknown","এলাকার তথ্য নেই") to "#716B82"
    }
    val status = when (result) {
      "pending" -> tr("SOS pending","SOS অপেক্ষায়")
      "sent" -> tr("SOS recorded","SOS নথিভুক্ত")
      "expired" -> tr("SOS expired","SOS-এর সময় শেষ")
      "active" -> tr("SOS active","SOS সক্রিয়")
      "failed" -> tr("SOS unconfirmed. Open the app.","SOS নিশ্চিত নয়। অ্যাপ খুলুন।")
      "disarmed" -> tr("Triggers off","সংকেত বন্ধ")
      else -> ""
    }
    val details = listOfNotNull(
      status.ifBlank { null },
      source.ifBlank { null },
      texts.ifBlank { null },
      if (voice) tr("Listening","শুনছি") else null,
      if (tilt) tr("Tilt on","মোশন চালু") else null,
      if (issue) tr("Check detectors","সেন্সর পরীক্ষা করুন") else null,
      if (paused) tr("Location paused","অবস্থান স্থগিত") else null,
      if (zone.generated) tr("Includes generated reports","কৃত্রিম রিপোর্টসহ") else null,
      if (untilStopped) tr("Until stopped","বন্ধ করা পর্যন্ত") else tr("Until ","শেষ ") + android.text.format.DateFormat.getTimeFormat(service).format(Date(endsAt))
    ).joinToString(" · ")
    val stop = Intent(service,VoiceWatch::class.java).setAction("stop").putExtra("id",id)
    return builder(channel).setContentTitle(tr("Safety Mode","সেফটি মোড") + " · " + label)
      .setColor(Color.parseColor(color)).setColorized(true).setOngoing(true).setOnlyAlertOnce(true)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentText(details).setStyle(NotificationCompat.BigTextStyle().bigText(details))
      .addAction(0,tr("Stop monitoring","পর্যবেক্ষণ বন্ধ"),PendingIntent.getService(service,id.hashCode(),stop,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)).build()
  }

  private fun builder(channelId: String): NotificationCompat.Builder {
    val b = NotificationCompat.Builder(service,channelId).setSmallIcon(android.R.drawable.ic_dialog_map)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setShowWhen(false)
    service.packageManager.getLaunchIntentForPackage(service.packageName)?.let {
      b.setContentIntent(PendingIntent.getActivity(service,0,it,PendingIntent.FLAG_IMMUTABLE))
    }
    return b
  }

  fun refresh() {
    main.post { if (!closed) runCatching { notifications.notify(VoiceWatch.voiceId,note()) } }
  }

  @Synchronized fun snapshot(): JSONObject = JSONObject().put("id",id).put("owner",owner).put("endsAt",endsAt)
    .put("untilStopped",untilStopped).put("background",true).put("level",zone.level).put("generated",zone.generated).put("lastUpdate",zone.updated)
    .put("lastNotification",zone.lastWarning).put("locationPaused",paused).put("voice",voice).put("tilt",tilt)
    .put("result",result).put("issue",issue)

  @Suppress("MissingPermission")
  fun begin() {
    if (Build.VERSION.SDK_INT >= 26) check(notifications.getNotificationChannel(channel).importance != NotificationManager.IMPORTANCE_NONE)
    val providers = manager.getProviders(true)
    val sources = if ("fused" in providers) listOf("fused") else listOf(LocationManager.NETWORK_PROVIDER,LocationManager.GPS_PROVIDER).filter { it in providers }
    check(sources.isNotEmpty())
    sources.forEach { manager.requestLocationUpdates(it,30000,0f,this,Looper.getMainLooper()) }
    sources.mapNotNull { manager.getLastKnownLocation(it) }.maxByOrNull { it.time }?.let { onLocationChanged(it) }
    if (!untilStopped) main.postDelayed(expires, (endsAt - System.currentTimeMillis()).coerceAtLeast(0))
    main.post(tick)
  }

  fun close() {
    if (closed) return
    closed = true
    main.removeCallbacksAndMessages(null)
    runCatching { manager.removeUpdates(this) }
    notifications.cancel(warningId)
    worker.execute { forgetPresence() }
    worker.shutdown()
  }

  override fun onProviderDisabled(provider: String) {
    if (closed) return
    paused = true
    version++
    zone.reset()
    worker.execute { forgetPresence() }
    refresh()
  }
  override fun onProviderEnabled(provider: String) {}
  @Deprecated("Legacy location callback")
  override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

  override fun onLocationChanged(fix: Location) {
    if (closed) return
    if (System.currentTimeMillis() >= endsAt) { service.endMode(id); return }
    if (!fix.hasAccuracy() || fix.accuracy !in 0f..250f || System.currentTimeMillis()-fix.time !in -10000L..30000L) return
    if (!checking.compareAndSet(false,true)) return
    val sample = version
    val lat = min(8999,floor(fix.latitude*100).toInt())
    val lng = min(17999,floor(fix.longitude*100).toInt())
    worker.execute {
      try {
        liveAlert?.let { alert ->
          if (!closed && version == sample && !SosLocation.running) runCatching {
            request("/sos/alerts/$alert/location","PUT",JSONObject().put("latitude",fix.latitude)
              .put("longitude",fix.longitude).put("accuracyMeters",fix.accuracy.toDouble())
              .put("observedAt",java.time.Instant.ofEpochMilli(fix.time).toString()))
          }
        }
        val cell = runCatching { area(lat,lng) }.getOrNull()
        main.post {
          if (closed || version != sample || System.currentTimeMillis() >= endsAt) return@post
          paused = false
          val warn = zone.observe(fix.time,System.currentTimeMillis(),cell?.optString("level") ?: "UNKNOWN",
            cell?.optDouble("score") ?: Double.NaN,cell?.optBoolean("generated") == true)
          refresh()
          if (warn) {
            val title = if (zone.level=="RED") tr("High reported activity","এলাকায় বেশি ঘটনা") else tr("Elevated reported activity","এলাকায় বাড়তি ঘটনা")
            val body = if (zone.generated) tr("Includes generated reports","কৃত্রিম রিপোর্টসহ") else tr("Based on recent public reports","সাম্প্রতিক প্রকাশ্য রিপোর্ট অনুযায়ী")
            notifications.notify(warningId,builder(warningChannel).setContentTitle(title).setContentText(body).setAutoCancel(true).build())
          }
        }
        if (!closed && version == sample && System.currentTimeMillis()-fix.time <= 30000) runCatching { nearby(fix,lat,lng) }
      } finally { checking.set(false) }
    }
  }

  private fun area(lat: Int, lng: Int): JSONObject? {
    val now = System.currentTimeMillis()
    if (cache == null || now >= cacheUntil || abs(lat-centerLat)>2 || abs(lng-centerLng)>2) {
      val report = request("/safety/area-activity?latitudeCell=$lat&longitudeCell=$lng")
      val expiresAt = runCatching { java.time.Instant.parse(report.getString("expiresAt")).toEpochMilli() }.getOrDefault(now)
      cacheUntil = min(expiresAt,now+300000)
      centerLat = lat
      centerLng = lng
      cache = report
    }
    val cells = cache?.getJSONArray("cells") ?: return null
    for (i in 0 until cells.length()) {
      val cell = cells.getJSONObject(i)
      if (cell.getInt("latitudeCell")==lat && cell.getInt("longitudeCell")==lng) return cell
    }
    return null
  }

  private fun nearby(fix: Location, lat: Int, lng: Int) {
    val now = System.currentTimeMillis()
    if (now - presenceAt < 60000 || now >= endsAt) return
    presenceAt = now
    if (now >= presenceEnd) presence = null
    if (presence == null) {
      val minutes = min(120,ceil((endsAt-now)/60000.0).toInt())
      if (minutes !in 5..120) return
      val prefs = request("/nearby/preferences")
      if (closed || !prefs.optBoolean("available") || !prefs.optBoolean("receiveNotices")) return
      presenceEnd = now + minutes * 60000L
      presence = request("/nearby/presence","POST",JSONObject().put("minutes",minutes)).getString("id")
    }
    if (closed) return
    val observed = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
    request("/nearby/presence/$presence","PUT",JSONObject().put("latitudeCell",lat).put("longitudeCell",lng)
      .put("accuracyMeters",fix.accuracy.toDouble()).put("observedAt",observed.format(Date(fix.time))))
  }

  private fun forgetPresence() {
    val id = presence ?: return
    presence = null
    runCatching { request("/nearby/presence/$id","DELETE") }
  }

  private fun request(path: String, method: String = "GET", data: JSONObject? = null): JSONObject {
    val connection = URL(api+path).openConnection() as HttpURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 5000
      connection.readTimeout = 7000
      connection.requestMethod = method
      connection.setRequestProperty("Authorization","Bearer $token")
      if (data != null) {
        connection.doOutput = true
        connection.setRequestProperty("Content-Type","application/json")
        connection.outputStream.use { it.write(data.toString().toByteArray()) }
      }
      if (connection.responseCode == 404 && path == "/sos/alerts/$liveAlert/location") liveAlert = null
      check(connection.responseCode in 200..299)
      val text = connection.inputStream.bufferedReader().use { it.readText() }
      return if (text.isBlank()) JSONObject() else JSONObject(text)
    } finally { connection.disconnect() }
  }
}
