package com.secureherai.sms

import kotlin.math.*

internal typealias Phrase = List<DoubleArray>

// 20 ms frames. Compare changes in log spectral shape, independent of overall volume.
internal class PhraseMatcher {
  private val bands = DoubleArray(24) { 2 * cos(2 * PI * 200 * 20.0.pow(it / 23.0) / 16000) }
  private val window = DoubleArray(320) { 0.5 - 0.5 * cos(2 * PI * it / 319) }
  private var floor = 0.001
  private val clip = mutableListOf<DoubleArray>()
  private var quiet = 0
  private var overflow = false

  fun feed(frame: ShortArray): Phrase? {
    val energy = sqrt(frame.sumOf { it.toDouble() * it } / 320) / 32768
    val speech = energy > max(0.0015, floor * 2.8)
    if (!speech && clip.isEmpty()) floor = 0.96 * floor + 0.04 * energy
    quiet = if (speech) 0 else quiet + 1
    if (quiet >= 16) {
      val result = if (!overflow && clip.size in 35..165) clip.dropLast(15) else null
      clip.clear()
      overflow = false
      if (result != null) {
        val shape = DoubleArray(bands.size) { i -> result.sumOf { it[i] } / result.size }
        if (shape.sumOf { it*it } > 0.90) return null
      }
      return result
    }
    if (clip.isEmpty() && !speech) return null
    if (clip.size >= 165) { overflow = true; floor = 0.95 * floor + 0.05 * energy; return null }
    val vector = DoubleArray(bands.size) { band ->
      val c = bands[band]
      var a = 0.0
      var b = 0.0
      for (i in frame.indices) {
        val next = frame[i] * window[i] + c * a - b
        b = a
        a = next
      }
      ln(1 + a*a + b*b - c*a*b)
    }
    val mean = vector.average()
    val norm = sqrt(vector.sumOf { (it - mean) * (it - mean) }).coerceAtLeast(0.001)
    for (i in vector.indices) vector[i] = (vector[i] - mean) / norm
    clip.add(vector)
    return null
  }

  companion object {
    fun distance(a: Phrase, b: Phrase): Double {
      if (a.size < 20 || b.size < 20 || max(a.size,b.size) > 1.55 * min(a.size,b.size)) return 1.0
      var previous = DoubleArray(b.size + 1) { 1000.0 }
      previous[0] = 0.0
      for (i in a.indices) {
        val row = DoubleArray(b.size + 1) { 1000.0 }
        for (j in b.indices) {
          if (abs(i.toDouble()/a.size - j.toDouble()/b.size) > 0.2) continue
          val cost = 1 - a[i].indices.sumOf { a[i][it] * b[j][it] }
          row[j+1] = cost + min(previous[j], min(row[j],previous[j+1]) + 0.08)
        }
        previous = row
      }
      return previous.last() / max(a.size,b.size)
    }

    fun matches(samples: List<Phrase>, clip: Phrase): Boolean {
      if (samples.size != 3) return false
      val baseline = (distance(samples[0],samples[1]) + distance(samples[0],samples[2]) +
        distance(samples[1],samples[2])) / 3
      return samples.map { distance(it,clip) }.sorted()[1] <= (baseline * 1.2).coerceIn(0.115,0.24)
    }
  }
}
