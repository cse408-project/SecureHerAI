package com.secureherai.sms

import java.nio.ByteBuffer
import java.nio.ByteOrder

// Live Safety Mode only. Keep up to 20 seconds of mono 16 kHz PCM in memory.
internal class TriggerBuffer {
  companion object {
    private const val samples = 20 * 16000

    // Older queued clips use the same PCM WAV header. Keep their final 20 seconds on retry.
    fun limit(wav: ByteArray): ByteArray {
      if (wav.size <= 44 + samples * 2) return wav
      val tail = wav.copyOf(44 + samples * 2)
      wav.copyInto(tail, 44, wav.size - samples * 2)
      ByteBuffer.wrap(tail).order(ByteOrder.LITTLE_ENDIAN)
        .putInt(4, tail.size - 8).putInt(40, samples * 2)
      return tail
    }
  }

  private val frames = ShortArray(samples)
  private var cursor = 0
  private var count = 0

  @Synchronized fun append(frame: ShortArray) {
    frame.copyInto(frames,cursor)
    cursor = (cursor + frame.size) % frames.size
    count = minOf(frames.size,count + frame.size)
  }

  @Synchronized fun wave(): ByteArray? {
    if (count == 0) return null
    val start = (cursor + frames.size - count) % frames.size
    val wav = ByteBuffer.allocate(44 + count*2).order(ByteOrder.LITTLE_ENDIAN)
    wav.put("RIFF".toByteArray()).putInt(wav.capacity()-8).put("WAVEfmt ".toByteArray())
    wav.putInt(16).putShort(1).putShort(1).putInt(16000).putInt(32000).putShort(2).putShort(16)
    wav.put("data".toByteArray()).putInt(count*2)
    val first = minOf(count, frames.size - start)
    wav.asShortBuffer().put(frames,start,first).put(frames,0,count-first)
    clear()
    return wav.array()
  }

  @Synchronized fun clear() {
    frames.fill(0)
    count = 0
    cursor = 0
  }
}
