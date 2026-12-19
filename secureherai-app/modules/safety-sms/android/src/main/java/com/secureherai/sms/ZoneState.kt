package com.secureherai.sms

internal class ZoneState {
  var level = "UNKNOWN"
    private set
  var updated = 0L
    private set
  var generated = false
    private set
  var lastWarning = 0L
    private set
  private var pending = ""
  private var since = 0L

  fun observe(time: Long, now: Long, reported: String, score: Double, simulated: Boolean): Boolean {
    if (time <= updated || now - time !in -10000L..30000L) return false
    updated = time
    val previous = level
    val next = when {
      !score.isFinite() || reported !in listOf("GREEN","YELLOW","RED") -> "UNKNOWN"
      previous == "RED" && score >= 7.5 -> "RED"
      previous == "YELLOW" && score >= 2.5 && score < 8.5 -> "YELLOW"
      previous == "GREEN" && score < 3.5 -> "GREEN"
      else -> reported
    }
    if (next != previous && previous != "UNKNOWN" && next != "UNKNOWN") {
      if (pending != next) {
        pending = next
        since = now
        return false
      }
      if (now - since < 15000) return false
    }
    pending = ""
    level = next
    generated = next != "UNKNOWN" && simulated
    val warn = next != previous && (next == "YELLOW" || next == "RED") &&
      (lastWarning == 0L || now - lastWarning >= 180000 || previous == "YELLOW" && next == "RED")
    if (warn) lastWarning = now
    return warn
  }

  fun reset() {
    pending = ""
    level = "UNKNOWN"
    generated = false
    updated = 0
  }
}
