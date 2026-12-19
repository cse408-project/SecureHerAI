package com.secureherai.sms

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

class SafetySmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SecureHerSafetySms")

    AsyncFunction("voiceStart") { config: String, train: Boolean ->
      val context = requireNotNull(appContext.reactContext)
      VoiceWatch.start(context, config, train)
    }
    OnActivityEntersForeground { SosLocation.foreground = true }
    OnActivityEntersBackground { SosLocation.foreground = false }
    AsyncFunction("sosTracking") { api: String, token: String, ids: List<String>, bn: Boolean ->
      SosLocation.configure(requireNotNull(appContext.reactContext),api,token,ids,bn)
    }
    AsyncFunction("snapshotSafetyAudio") { owner: String, request: String ->
      VoiceWatch.snapshot(requireNotNull(appContext.reactContext),owner,request)
    }
    AsyncFunction("bindSafetyAlert") { owner: String, request: String, alert: String, api: String, token: String ->
      VoiceWatch.bindAlert(owner,alert)
      VoiceRetry.bindManual(requireNotNull(appContext.reactContext),owner,request,alert,api,token)
    }
    AsyncFunction("voiceStatus") { owner: String ->
      VoiceWatch.status(requireNotNull(appContext.reactContext), owner)
    }
    AsyncFunction("voiceStop") { forget: Boolean ->
      if (forget) SosLocation.configure(requireNotNull(appContext.reactContext),"","",emptyList(),false)
      VoiceWatch.stop(requireNotNull(appContext.reactContext), forget)
    }
    AsyncFunction("safetyDisarm") { id: String, active: Boolean ->
      VoiceWatch.disarm(id,active)
    }
    AsyncFunction("forgetPattern") {
      VoiceWatch.forgetModel(requireNotNull(appContext.reactContext))
    }
    AsyncFunction("voiceContacts") { owner: String, contacts: String ->
      VoiceWatch.updateContacts(owner, contacts)
    }

    AsyncFunction("supported") {
      val context = appContext.reactContext
      context != null && isDeclared(context)
    }

    AsyncFunction("available") {
      val context = appContext.reactContext
      context != null && smsManager(context) != null
    }

    AsyncFunction("isOffline") {
      val connectivity = appContext.reactContext?.getSystemService(ConnectivityManager::class.java)
      connectivity != null && connectivity.activeNetwork == null
    }

    AsyncFunction("send") { phone: String, text: String, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null || !phone.matches(Regex("^\\+8801[3-9]\\d{8}$"))) {
        promise.resolve("FAILED")
      } else {
        send(context, phone, text) { promise.resolve(it) }
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun isDeclared(context: Context): Boolean {
    val info = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
    return info.requestedPermissions?.contains(Manifest.permission.SEND_SMS) == true
  }

  companion object {
    @Suppress("DEPRECATION")
    fun smsManager(context: Context): SmsManager? {
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) return null
      val telephony = context.getSystemService(TelephonyManager::class.java) ?: return null
      if (!telephony.isSmsCapable) return null
      val id = runCatching { SmsManager.getDefaultSmsSubscriptionId() }.getOrNull() ?: return null
      if (!SubscriptionManager.isValidSubscriptionId(id)) return null
      if (telephony.simState == TelephonyManager.SIM_STATE_ABSENT) return null
      return if (Build.VERSION.SDK_INT >= 31) context.getSystemService(SmsManager::class.java)?.createForSubscriptionId(id)
      else SmsManager.getSmsManagerForSubscriptionId(id)
    }

    fun send(context: Context, phone: String, text: String, resolve: (String) -> Unit) {
      val manager = smsManager(context)
      if (manager == null || text.isBlank() || manager.divideMessage(text).size != 1) {
        resolve("FAILED")
        return
      }

      val handler = Handler(Looper.getMainLooper())
      val action = context.packageName + ".SMS_SENT." + UUID.randomUUID()
      val sent = PendingIntent.getBroadcast(context, 0, Intent(action).setPackage(context.packageName),
        PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE)
      val settled = AtomicBoolean(false)
      val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
          val state = when (resultCode) {
            Activity.RESULT_OK -> "DEVICE_SENT"
            SmsManager.RESULT_ERROR_NO_SERVICE, SmsManager.RESULT_ERROR_RADIO_OFF,
            SmsManager.RESULT_ERROR_NULL_PDU, SmsManager.RESULT_ERROR_LIMIT_EXCEEDED -> "FAILED"
            else -> "UNCONFIRMED"
          }
          if (settled.compareAndSet(false, true)) {
            handler.removeCallbacksAndMessages(null)
            context.unregisterReceiver(this)
            resolve(state)
          }
        }
      }
      ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
      fun finish(state: String) {
        if (settled.compareAndSet(false, true)) {
          handler.removeCallbacksAndMessages(null)
          context.unregisterReceiver(receiver)
          sent.cancel()
          resolve(state)
        }
      }
      handler.postDelayed({ finish("UNCONFIRMED") }, 25000)
      try {
        manager.sendTextMessage(phone, null, text, sent, null)
      } catch (_: SecurityException) {
        finish("FAILED")
      } catch (_: IllegalArgumentException) {
        finish("FAILED")
      } catch (_: RuntimeException) {
        finish("UNCONFIRMED")
      }
    }
  }
}
