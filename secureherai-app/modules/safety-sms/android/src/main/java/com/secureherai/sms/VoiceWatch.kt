package com.secureherai.sms

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.LocationManager
import android.media.*
import android.hardware.*
import android.os.*
import androidx.core.content.ContextCompat
import org.json.*
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.concurrent.thread

class VoiceWatch : Service() {
  @Volatile private var running = false
  @Volatile private var detecting = false
  private var mode: SafetyMode? = null
  @Volatile private var buffer: TriggerBuffer? = null
  private var wake: PowerManager.WakeLock? = null
  private var resumeRequested = false
  private var locationAllowed = false
  private val main = Handler(Looper.getMainLooper())
  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == "stop") {
      if (mode == null && intent.hasExtra("id")) stopSelf()
      else if (intent.getStringExtra("id") == mode?.id) stop(this,false)
      return START_NOT_STICKY
    }
    if (running) return START_NOT_STICKY
    val config = session ?: run { stopSelf(); return START_NOT_STICKY }
    val train = intent?.getBooleanExtra("train",false) == true
    val test = config.optBoolean("test")
    val mic = train || config.optBoolean("voice")
    val tilt = !train && config.optBoolean("tilt")
    try {
      val manager = getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
        NotificationChannel(channel,"Hands-free SOS",NotificationManager.IMPORTANCE_LOW))
      check(manager.areNotificationsEnabled())
      val safety = if (train || test) null else SafetyMode(this,config)
      mode = safety
      instance = this
      val note = safety?.note() ?: notification(this,if (mic) "Practice only · microphone active" else "Practice only · tilt test",true)
      locationAllowed = safety != null || !mic
      if (Build.VERSION.SDK_INT >= 30) {
        val types = (if (mic) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0) or
          (if (locationAllowed) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0)
        startForeground(voiceId,note,types)
      } else startForeground(voiceId,note)
      running = true
      safety?.begin()
      if (!mic && !tilt) { state = "monitoring"; return START_NOT_STICKY }
      startDetectors(config, train)
    } catch (_: Exception) { state = "error"; stopSelf() }
    return START_NOT_STICKY
  }

  private fun startDetectors(config: JSONObject, train: Boolean) {
      val safety = mode
      val manager = getSystemService(NotificationManager::class.java)
      detecting = true
      wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"SecureHerAI:safety")
      wake?.acquire()
      thread(name = "SecureHerDetector") {
        try { listen(config,train) }
        catch (_: Exception) {
          if (running && detecting && session === config) {
            state = "error"
            if (safety != null) {
              safety.issue = true
              if (safety.result == "pending") safety.result = "failed"
            } else manager.notify(resultId,notification(this,"Check detector permissions and try again.",false))
          }
        } finally {
          main.post {
            detecting = false
            safety?.voice = false
            safety?.tilt = false
            safety?.refresh()
            releaseWake()
            if (session === config && safety == null) stopSelf()
            else resumeIfReady()
          }
        }
      }
  }

  // Wait for the old AudioRecord and any outstanding delivery to release their slots.
  private fun resumeIfReady() = synchronized(VoiceWatch::class.java) {
    val config = session ?: return@synchronized
    val safety = mode ?: return@synchronized
    if (!resumeRequested || instance !== this || !running || wake != null ||
        safety.id != config.optString("id") || System.currentTimeMillis() >= safety.endsAt ||
        VoiceDisk.read(this,"queue") != null) return@synchronized
    resumeRequested = false
    safety.resetAlert()
    if (!config.optBoolean("voice") && !config.optBoolean("tilt")) {
      state = "monitoring"
      return@synchronized
    }
    state = "starting"
    try { startDetectors(config, false) }
    catch (_: Exception) {
      detecting = false
      releaseWake()
      state = "error"
      safety.issue = true
      safety.refresh()
    }
  }

  private fun releaseWake() {
    if (wake?.isHeld == true) wake?.release()
    wake = null
  }

  internal fun endMode(id: String) {
    if (mode?.id == id && instance === this) stop(this,false)
  }

  override fun onDestroy() {
    running = false
    detecting = false
    mode?.close()
    mode = null
    if (instance === this) {
      instance = null
      if (state in listOf("armed","monitoring","starting","testing","training","practice","again","missed")) state = "off"
    }
    releaseWake()
    super.onDestroy()
  }

  @Suppress("MissingPermission")
  private fun point(): JSONObject? = runCatching {
    if (!locationAllowed) return null
    val location = getSystemService(LocationManager::class.java)
    val fix = location.getProviders(true).mapNotNull { runCatching { location.getLastKnownLocation(it) }.getOrNull() }
      .filter { it.hasAccuracy() && it.accuracy <= 250 && System.currentTimeMillis()-it.time in 0..30000L }
      .maxByOrNull { it.time } ?: return null
    JSONObject().put("latitude",fix.latitude).put("longitude",fix.longitude)
      .put("accuracyMeters",fix.accuracy.toDouble()).put("observedAt",SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(fix.time)))
  }.getOrNull()

  @Suppress("MissingPermission")
  private fun listen(config: JSONObject, train: Boolean) {
    val test = config.optBoolean("test")
    val samples = mutableListOf<Phrase>()
    val audioEnabled = train || config.optBoolean("voice")
    if (!train && audioEnabled) {
      val model = requireNotNull(VoiceDisk.read(this,"model"))
      check(model.getString("owner") == config.getString("owner"))
      val data = model.getJSONArray("samples")
      for (i in 0 until data.length()) {
        val frames = data.getJSONArray(i)
        samples.add(List(frames.length()) { j -> DoubleArray(24) { frames.getJSONArray(j).getDouble(it) } })
      }
      check(samples.size == 3)
    }
    val mono = AudioFormat.CHANNEL_IN_MONO
    val pcm = AudioFormat.ENCODING_PCM_16BIT
    val history = if (train || test || !audioEnabled) null else TriggerBuffer()
    buffer = history
    val sensors = getSystemService(SensorManager::class.java)
    val tilted = java.util.concurrent.atomic.AtomicBoolean()
    val listener = object : SensorEventListener {
      val pattern = TiltPattern()
      override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
      override fun onSensorChanged(event: SensorEvent) {
        val v = event.values
        if (tilted.get()) return
        if (pattern.sample(event.timestamp / 1000000L,v[0],v[1],v[2])) tilted.set(true)
        if (test) {
          count = if (tilted.get()) 4 else pattern.progress
          tiltAngle = pattern.angle
        }
      }
    }
    val mic = if (!audioEnabled) null else AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,16000,mono,pcm,
      maxOf(6400,AudioRecord.getMinBufferSize(16000,mono,pcm)*2))
    try {
      if (!train && config.optBoolean("tilt")) {
        val sensor = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY) ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        if (sensor != null && sensors.registerListener(listener,sensor,20000,main)) mode?.tilt = true
        else if (mic != null) mode?.issue = true else error("Accelerometer unavailable")
      }
      if (mic != null) {
        mic.startRecording()
        check(mic.recordingState == AudioRecord.RECORDSTATE_RECORDING)
        mode?.voice = true
      }
      mode?.refresh()
      val matcher = PhraseMatcher()
      val frame = ShortArray(320)
      if (!running || !detecting || session !== config || System.currentTimeMillis() >= config.optLong("endsAt",Long.MAX_VALUE)) return
      state = if (train) "training" else if (test) "testing" else "armed"
      val started = SystemClock.elapsedRealtime()
      while (running && detecting && session === config) {
        if (System.currentTimeMillis() >= config.optLong("endsAt",Long.MAX_VALUE)) return
        if ((train || test) && SystemClock.elapsedRealtime()-started > (if (train) 90000L else 30000L)) { state = "timeout"; return }
        if (mic != null) {
          check(mic.read(frame,0,320,AudioRecord.READ_BLOCKING) == 320)
          level = (frame.maxOf { kotlin.math.abs(it.toInt()) } / 80).coerceAtMost(100)
          history?.append(frame)
        } else if (!tilted.get()) { Thread.sleep(50); continue }
        val motion = tilted.get()
        val phrase = if (motion) emptyList() else matcher.feed(frame) ?: continue
        if (!running || !detecting || session !== config || System.currentTimeMillis() >= config.optLong("endsAt",Long.MAX_VALUE)) return
        if (train && samples.size < 3) {
          if (samples.any { PhraseMatcher.distance(it,phrase) > 0.26 }) { state = "again"; continue }
          samples.add(phrase)
          count = samples.size
          state = if (count == 3) "practice" else "training"
          continue
        }
        if (!motion && !PhraseMatcher.matches(samples,phrase)) {
          if (train) state = "missed"
          continue
        }
        synchronized(VoiceWatch::class.java) {
          if (!running || !detecting || session !== config || System.currentTimeMillis() >= config.optLong("endsAt",Long.MAX_VALUE)) return
          if (test) {
            state = if (motion) "tiltTested" else "tested"
            getSystemService(NotificationManager::class.java).notify(resultId,
              notification(this,"Practice matched. No SOS or SMS sent.",false))
          } else if (train) {
            val data = JSONArray()
            samples.forEach { sample ->
              val rows = JSONArray()
              sample.forEach { row -> rows.put(JSONArray(row)) }
              data.put(rows)
            }
            VoiceDisk.save(this,"model",JSONObject().put("owner",config.getString("owner")).put("samples",data))
            trainedOwner = config.getString("owner")
            state = "ready"
          } else {
            state = "pending"
            mode?.result = "pending"
            VoiceRetry.fire(applicationContext,config,point(),history?.wave(),motion)
          }
        }
        return
      }
    } finally {
      sensors.unregisterListener(listener)
      buffer = null
      history?.clear()
      mic?.release()
      level = 0
    }
  }

  companion object {
    private const val channel = "hands-free-sos"
    @Volatile private var instance: VoiceWatch? = null
    internal const val voiceId = 604081
    private const val resultId = 604082
    @Volatile private var session: JSONObject? = null
    @Volatile private var state = "off"
    @Volatile private var trainedOwner: String? = null
    @Volatile private var count = 0
    @Volatile private var tiltAngle = 0
    @Volatile private var level = 0

    private fun notification(c: Context, message: String, live: Boolean): Notification {
      val builder = androidx.core.app.NotificationCompat.Builder(c,channel)
        .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("SecureHerAI · Hands-free SOS")
        .setContentText(message).setOngoing(live).setOnlyAlertOnce(true)
      c.packageManager.getLaunchIntentForPackage(c.packageName)?.let {
        builder.setContentIntent(PendingIntent.getActivity(c,0,it,PendingIntent.FLAG_IMMUTABLE))
      }
      if (live) builder.addAction(0,"Stop",PendingIntent.getService(c,voiceId,
        Intent(c,VoiceWatch::class.java).setAction("stop"),PendingIntent.FLAG_IMMUTABLE))
      return builder.build()
    }

    fun start(c: Context, raw: String, train: Boolean) = synchronized(VoiceWatch::class.java) {
      check(VoiceDisk.read(c,"queue") == null)
      val config = JSONObject(raw)
      if (train || config.optBoolean("test")) {
        config.remove("token")
        config.put("phones",JSONArray())
      }
      val owner = config.getString("owner")
      check(owner.isNotBlank())
      if (!train && config.optBoolean("voice")) check(VoiceDisk.read(c,"model")?.optString("owner") == owner)
      if (!train && !config.optBoolean("test")) {
        check(config.has("id"))
        if (config.optBoolean("untilStopped")) check(config.getLong("endsAt") == 9007199254740991L)
        else check(config.getLong("endsAt") - System.currentTimeMillis() in 1L..7200000L)
      }
      check(instance?.mode == null)
      check(state !in listOf("starting","armed","training","practice","missed","again","testing"))
      // Expo's development menu would intercept the same movement. Keep its button available.
      if (config.optBoolean("tilt") && (c.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
        c.getSharedPreferences("expo.modules.devmenu.sharedpreferences", Context.MODE_PRIVATE)
          .edit().putBoolean("motionGestureEnabled", false).apply()
      }
      session = config
      count = 0
      tiltAngle = 0
      VoiceDisk.save(c,"enabled",null)
      state = "starting"
      try {
        ContextCompat.startForegroundService(c,Intent(c,VoiceWatch::class.java).putExtra("train",train))
      } catch (e: Exception) { state = "error"; throw e }
      true
    }

    fun updateContacts(owner: String, raw: String) {
      val data = JSONObject(raw)
      val current = session ?: return
      if (current.has("token") && current.optString("owner") == owner) {
        synchronized(VoiceWatch::class.java) {
          current.put("phones",data.getJSONArray("phones")).put("expires",data.getLong("expires"))
          current.put("messages",data.optJSONObject("messages"))
          current.put("mapPrefixes",data.optJSONObject("mapPrefixes"))
        }
      }
    }

    fun stop(c: Context, forget: Boolean) = synchronized(VoiceWatch::class.java) {
      session = null
      state = "off"
      c.stopService(Intent(c,VoiceWatch::class.java))
      VoiceDisk.save(c,"enabled",null)
      if (forget) {
        trainedOwner = null
        VoiceDisk.save(c,"model",null)
        VoiceRetry.clear(c)
      }
    }

    fun snapshot(c: Context, owner: String, request: String) = synchronized(VoiceWatch::class.java) {
      val service = instance ?: return@synchronized
      if (service.mode?.owner != owner || !service.detecting) return@synchronized
      val audio = service.buffer?.wave() ?: return@synchronized
      VoiceRetry.keepManual(c,owner,request,audio)
    }

    fun bindAlert(owner: String, alert: String) {
      instance?.mode?.takeIf { it.owner == owner }?.liveAlert = alert
    }

    fun disarm(id: String, active: Boolean) = synchronized(VoiceWatch::class.java) {
      val service = instance ?: return@synchronized
      val safety = service.mode ?: return@synchronized
      if (id != safety.id) return@synchronized
      if (!active) {
        if (safety.result !in listOf("active","sent","pending")) return@synchronized
        service.resumeRequested = true
        service.main.post { service.resumeIfReady() }
        return@synchronized
      }
      service.resumeRequested = false
      service.detecting = false
      safety.voice = false
      safety.tilt = false
      safety.result = "active"
      if (state == "armed") state = "monitoring"
      safety.refresh()
    }

    fun forgetModel(c: Context) {
      check(instance?.mode == null)
      trainedOwner = null
      VoiceDisk.save(c,"model",null)
    }

    fun delivery(job: JSONObject) {
      instance?.mode?.delivery(job)
    }

    fun pending(c: Context) {
      instance?.mode?.let { it.refresh(); return }
      c.getSystemService(NotificationManager::class.java).notify(resultId,
        notification(c,"Hands-free SOS detected. Online confirmation pending.",false))
    }

    fun status(c: Context, owner: String): String {
      if (trainedOwner == null) trainedOwner = VoiceDisk.read(c,"model")?.getString("owner") ?: ""
      val mine = session?.optString("owner") == owner
      val pending = VoiceDisk.read(c,"queue")?.takeIf { it.optString("owner") == owner }
      if (pending != null && System.currentTimeMillis() - pending.getLong("created") > 86400000L) {
        receipt(c,pending,if (pending.has("alert")) "sent" else "expired")
        return status(c,owner)
      }
      val value = when {
        pending != null -> if (pending.has("alert")) "sent" else "pending"
        mine -> state
        else -> "off"
      }
      val config = session
      val ready = value == "armed" && mine && config != null && config.optLong("expires") > System.currentTimeMillis() &&
        (config.optJSONArray("phones")?.length() ?: 0) > 0 && SafetySmsModule.smsManager(c) != null
      return JSONObject().put("state",value).put("count",count).put("level",level).put("sim",ready)
        .put("safety",if (mine) instance?.mode?.snapshot() else null)
        .put("tilt",mine && config?.optBoolean("tilt") == true)
        .put("angle",if (mine && value == "testing") tiltAngle else 0)
        .put("trained",trainedOwner == owner).toString()
    }

    fun receipt(c: Context, job: JSONObject, result: String): Unit = synchronized(VoiceWatch::class.java) {
      val id = job.getJSONObject("body").getString("requestId")
      if (VoiceDisk.read(c,"queue")?.getJSONObject("body")?.optString("requestId") == id) {
        VoiceDisk.save(c,"queue",null)
        VoiceDisk.save(c,"clip",null)
        val safety = instance?.mode
        if (session?.optString("owner") == job.optString("owner")) state = result
        if (safety != null && safety.owner == job.optString("owner")) {
          if (safety.result != "active") safety.result = result
          safety.refresh()
          instance?.let { service -> service.main.post { service.resumeIfReady() } }
          return@synchronized
        }
        val message = if (result == "sent") "SOS recorded. Open Alerts for updates." else "SOS expired before connecting."
        c.getSystemService(NotificationManager::class.java).notify(resultId,notification(c,message,false))
      }
    }
  }
}
