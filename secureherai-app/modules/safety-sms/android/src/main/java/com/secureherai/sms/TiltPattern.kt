package com.secureherai.sms

import kotlin.math.abs
import kotlin.math.atan2

// Measure roll in the plane of the screen, even when the phone leans back.
internal class TiltPattern {
  private var next = 0
  val progress get() = next
  var angle = 0
    private set
  private var previousSide = 0
  private var candidate = 0
  private var gx = 0f
  private var gy = 0f
  private var gz = 0f
  private var centered = false
  private var since = 0L
  private var last = 0L

  fun sample(ms: Long, rawX: Float, rawY: Float, rawZ: Float): Boolean {
    // Smooth transient acceleration during the turns, retaining the four deliberate holds.
    gx += 0.32f * (rawX - gx)
    gy += 0.32f * (rawY - gy)
    gz += 0.32f * (rawZ - gz)
    val x = gx
    val y = gy
    val z = gz
    angle = Math.toDegrees(atan2(x, y).toDouble()).toInt().coerceIn(-90, 90)
    if (ms - last > 2400 || y < -2 || abs(z) > 8.6 || x*x + y*y + z*z !in 50f..160f) {
      next = 0
      previousSide = 0
      centered = false
      since = 0
    }
    if (y > 4.8 && abs(angle) <= 18 && abs(z) < 8.5) {
      centered = true
      since = 0
      if (next == 0) last = ms
      return false
    }
    val side = if (angle > 0) 1 else -1
    if (!centered || abs(angle) < 30 || side == previousSide) {
      since = 0
      return false
    }
    if (since == 0L || candidate != side) {
      since = ms
      candidate = side
    }
    if (ms - since < 90 || (next > 0 && ms - last < 240)) return false
    since = 0
    last = ms
    previousSide = side
    centered = false
    if (++next != 4) return false
    next = 0
    previousSide = 0
    return true
  }
}
