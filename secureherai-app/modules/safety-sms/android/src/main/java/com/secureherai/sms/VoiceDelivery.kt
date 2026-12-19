package com.secureherai.sms

import android.app.job.*
import android.content.*
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.Executors
import javax.crypto.*
import javax.crypto.spec.GCMParameterSpec

// The job scheduler receives no tokens or contact information.
internal object VoiceDisk {
  private const val alias = "secureher.voice.v1"
  private fun key(): SecretKey {
    val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (keys.getKey(alias, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance("AES", "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
    return generator.generateKey()
  }

  private fun file(c: Context, name: String) = AtomicFile(File(c.noBackupFilesDir, "voice-$name"))
  @Synchronized fun read(c: Context, name: String): JSONObject? {
    val store = file(c,name)
    if (!store.baseFile.exists()) return null
    val data = store.readFully()
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,data.copyOfRange(0,12)))
    cipher.updateAAD(name.toByteArray())
    return JSONObject(String(cipher.doFinal(data,12,data.size-12),Charsets.UTF_8))
  }
  @Synchronized fun save(c: Context, name: String, data: JSONObject?) {
    val store = file(c,name)
    if (data == null) { store.delete(); return }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE,key())
    cipher.updateAAD(name.toByteArray())
    val bytes = cipher.iv + cipher.doFinal(data.toString().toByteArray())
    val out = store.startWrite()
    try { out.write(bytes); store.finishWrite(out) }
    catch (e: Exception) { store.failWrite(out); throw e }
  }
}

class VoiceRetry : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    executor.execute {
      val retry = runCatching {
        if (params.jobId == jobId) deliver(this) else deliverManual(this)
      }.getOrDefault(true)
      jobFinished(params,retry)
    }
    return true
  }
  override fun onStopJob(params: JobParameters) = true

  companion object {
    private const val jobId = 604083
    private const val expiry = 24 * 60 * 60 * 1000L
    private val executor = Executors.newSingleThreadExecutor()

    fun clear(c: Context) {
      c.getSystemService(JobScheduler::class.java).cancel(jobId)
      c.getSystemService(JobScheduler::class.java).cancel(jobId+1)
      VoiceDisk.save(c,"queue",null)
      VoiceDisk.save(c,"manual",null)
      VoiceDisk.save(c,"clip",null)
    }

    fun fire(c: Context, config: JSONObject, location: JSONObject?, audio: ByteArray?, motion: Boolean) {
      val now = System.currentTimeMillis()
      val numbers = mutableSetOf<String>()
      if (config.optLong("expires") > now && SafetySmsModule.smsManager(c) != null) {
        val phones = config.getJSONArray("phones")
        for (i in 0 until phones.length()) {
          val phone = phones.getString(i)
          if (phone.matches(Regex("[+]8801[3-9][0-9]{8}"))) numbers.add(phone)
        }
      }
      val id = UUID.randomUUID().toString()
      val body = JSONObject().put(if (motion) "motionAt" else "voiceAt",now).put("requestId",id).put("expectedOwner",config.getString("owner"))
        .put("deviceSmsRecipients",JSONArray(numbers)).put("location",location)
      val pending = JSONObject().put("body",body).put("created",now).put("results",JSONObject())
        .put("owner",config.getString("owner")).put("api",config.getString("api")).put("token",config.getString("token"))
      pending.put("safetyId",config.optString("id"))
      if (audio != null) pending.put("buffered",true)
      VoiceDisk.save(c,"queue",pending)
      val job = JobInfo.Builder(jobId,ComponentName(c,VoiceRetry::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
        .setBackoffCriteria(15000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build()
      runCatching { c.getSystemService(JobScheduler::class.java).schedule(job) }
      runCatching { VoiceWatch.pending(c); VoiceWatch.delivery(pending) }
      for (phone in numbers) {
        val prefix = config.optJSONObject("mapPrefixes")?.optString(phone).orEmpty()
        val text = if (location != null && prefix.isNotEmpty()) {
          prefix + String.format(java.util.Locale.US, "https://maps.google.com/?q=%.5f,%.5f",
            location.getDouble("latitude"), location.getDouble("longitude"))
        } else config.optJSONObject("messages")?.optString(phone, config.getString("message")) ?: config.getString("message")
        SafetySmsModule.send(c,phone,text) { result ->
          synchronized(VoiceDisk) {
            val latest = VoiceDisk.read(c,"queue")
            if (latest?.getJSONObject("body")?.optString("requestId") == id) {
              latest.getJSONObject("results").put(phone,result)
              VoiceDisk.save(c,"queue",latest)
              VoiceWatch.delivery(latest)
            }
          }
        }
      }
      if (audio != null) runCatching {
        VoiceDisk.save(c,"clip",clip(id,audio))
      }
      executor.execute { runCatching { deliver(c) } }
    }

    private fun clip(id: String, audio: ByteArray) = JSONObject().put("request",id)
      .put("created",System.currentTimeMillis()).put("clip",android.util.Base64.encodeToString(audio,android.util.Base64.NO_WRAP))

    fun keepManual(c: Context, owner: String, request: String, audio: ByteArray) {
      VoiceDisk.save(c,"manual",clip(request,audio).put("owner",owner))
      val cleanup = JobInfo.Builder(jobId+1,ComponentName(c,VoiceRetry::class.java))
        .setMinimumLatency(expiry+1000).setPersisted(true).build()
      c.getSystemService(JobScheduler::class.java).schedule(cleanup)
    }

    fun bindManual(c: Context, owner: String, request: String, alert: String, api: String, token: String) {
      synchronized(VoiceDisk) {
        val data = VoiceDisk.read(c,"manual") ?: return
        if (data.optString("owner") != owner || data.optString("request") != request) return
        VoiceDisk.save(c,"manual",data.put("alert",alert).put("api",api).put("token",token))
      }
      val job = JobInfo.Builder(jobId+1,ComponentName(c,VoiceRetry::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
        .setBackoffCriteria(15000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build()
      runCatching { c.getSystemService(JobScheduler::class.java).schedule(job) }
      executor.execute { runCatching { deliverManual(c) } }
    }

    private fun deliverManual(c: Context): Boolean {
      val job = VoiceDisk.read(c,"manual") ?: return false
      val id = job.getString("request")
      if (System.currentTimeMillis()-job.getLong("created") <= expiry) {
        if (!job.has("alert")) return false
        val alert = job.getString("alert")
        val audio = android.util.Base64.decode(job.getString("clip"),android.util.Base64.NO_WRAP)
        post(job,"/sos/alerts/$alert/evidence/trigger/$id",JSONObject(),audio)
      }
      synchronized(VoiceDisk) {
        if (VoiceDisk.read(c,"manual")?.optString("request") == id) VoiceDisk.save(c,"manual",null)
      }
      return false
    }

    private fun post(job: JSONObject, path: String, body: JSONObject, audio: ByteArray? = null): JSONObject {
      val connection = URL(job.getString("api") + path).openConnection() as HttpURLConnection
      try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 8000
        connection.readTimeout = 12000
        connection.requestMethod = if (audio == null) "POST" else "PUT"
        connection.doOutput = true
        connection.setRequestProperty("Authorization","Bearer " + job.getString("token"))
        connection.setRequestProperty("Content-Type",if (audio == null) "application/json" else "audio/wav")
        connection.outputStream.use { it.write(if (audio != null) TriggerBuffer.limit(audio) else body.toString().toByteArray()) }
        // A deleted alert or a full evidence list must not stall SOS delivery.
        if (audio != null && connection.responseCode in setOf(404, 409)) return JSONObject()
        check(connection.responseCode in 200..299)
        val text = connection.inputStream.bufferedReader().use { it.readText() }
        return if (text.isBlank()) JSONObject() else JSONObject(text)
      } finally { connection.disconnect() }
    }

    private fun deliver(c: Context): Boolean {
      val job = VoiceDisk.read(c,"queue") ?: return false
      val age = System.currentTimeMillis() - job.getLong("created")
      val body = job.getJSONObject("body")
      val id = body.getString("requestId")
      if (age > expiry) {
        VoiceDisk.save(c,"clip",null)
        VoiceWatch.receipt(c,job,if (job.has("alert")) "sent" else "expired")
        return false
      }
      val point = body.optJSONObject("location")
      if (age > 30000 && point != null) body.remove("location")
      val alert = job.optString("alert").ifBlank { post(job,"/sos/manual",body).getString("alertId") }
      val latest = synchronized(VoiceDisk) {
        val current = VoiceDisk.read(c,"queue") ?: return false
        if (current.getJSONObject("body").getString("requestId") != id) return false
        current.put("alert",alert)
        VoiceDisk.save(c,"queue",current)
        current
      }
      VoiceWatch.delivery(latest)
      val audioSaved = (!latest.has("clip") && !latest.has("buffered")) || runCatching {
        val source = if (latest.has("clip")) latest else VoiceDisk.read(c,"clip")?.takeIf { it.optString("request") == id }
        val audio = android.util.Base64.decode(requireNotNull(source).getString("clip"),android.util.Base64.NO_WRAP)
        post(job,"/sos/alerts/$alert/evidence/trigger/$id",JSONObject(),audio)
        synchronized(VoiceDisk) {
          val current = VoiceDisk.read(c,"queue") ?: return false
          if (current.getJSONObject("body").getString("requestId") != id) return false
          current.remove("clip")
          current.remove("buffered")
          VoiceDisk.save(c,"clip",null)
          VoiceDisk.save(c,"queue",current)
        }
      }.isSuccess
      val recipients = body.getJSONArray("deviceSmsRecipients")
      val results = latest.getJSONObject("results")
      if (results.length() < recipients.length() && age < 30000) return true
      for (i in 0 until recipients.length()) {
        val phone = recipients.getString(i)
        post(job,"/sos/alerts/$alert/device-sms",JSONObject().put("phone",phone)
          .put("result",results.optString(phone,"UNCONFIRMED")))
      }
      if (!audioSaved) return true
      VoiceWatch.receipt(c,latest,"sent")
      return false
    }
  }
}
