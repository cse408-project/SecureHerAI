// Only a live SOS can export PCM. Training and test modes never allocate the recording buffer.
class VoiceMatcher {
  constructor() {
    this.floor = 0.001;
    this.frames = [];
    this.quiet = 0;
    this.bands = Array.from({ length: 24 }, (_, i) => 2 * Math.cos(2 * Math.PI * 200 * 20 ** (i / 23) / 16000));
    this.window = Array.from({ length: 320 }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 319));
  }

  feed(frame, energy) {
    const speech = energy > Math.max(0.0015, this.floor * 2.8);
    if (!speech && !this.frames.length) this.floor = 0.96 * this.floor + 0.04 * energy;
    this.quiet = speech ? 0 : this.quiet + 1;
    if (this.quiet >= 16) {
      const clip = !this.overflow && this.frames.length >= 35 ? this.frames.slice(0, -15) : null;
      this.frames = [];
      this.overflow = false;
      if (clip) {
        const mean = clip[0].map((_, i) => clip.reduce((sum, frame) => sum + frame[i], 0) / clip.length);
        if (mean.reduce((sum, x) => sum + x*x, 0) > 0.90) return null;
      }
      return clip;
    }
    if (!this.frames.length && !speech) return;
    if (this.frames.length >= 165) {
      this.overflow = true;
      this.floor = 0.95 * this.floor + 0.05 * energy;
      return;
    }
    const v = this.bands.map(c => {
      let a = 0, b = 0;
      for (let i = 0; i < frame.length; i++) {
        const next = frame[i] * this.window[i] + c * a - b;
        b = a;
        a = next;
      }
      return Math.log(1 + a*a + b*b - c*a*b);
    });
    const mean = v.reduce((sum, x) => sum + x, 0) / v.length;
    const norm = Math.max(0.001, Math.sqrt(v.reduce((sum,x) => sum + (x-mean)**2,0)));
    this.frames.push(v.map(x => (x-mean)/norm));
  }

  static distance(a,b) {
    if (Math.min(a.length,b.length) < 20 || Math.max(a.length,b.length) > 1.55 * Math.min(a.length,b.length)) return 1;
    let prev = new Float64Array(b.length+1).fill(1000);
    prev[0] = 0;
    for (let i = 0; i < a.length; i++) {
      const row = new Float64Array(b.length+1).fill(1000);
      for (let j = 0; j < b.length; j++) {
        if (Math.abs(i/a.length - j/b.length) > 0.2) continue;
        let cost = 1;
        for (let k = 0; k < 24; k++) cost -= a[i][k] * b[j][k];
        row[j+1] = cost + Math.min(prev[j], Math.min(row[j],prev[j+1]) + 0.08);
      }
      prev = row;
    }
    return prev[b.length] / Math.max(a.length,b.length);
  }

  static matches(samples, clip) {
    if (samples.length !== 3) return false;
    const d = VoiceMatcher.distance;
    const baseline = (d(samples[0],samples[1])+d(samples[0],samples[2])+d(samples[1],samples[2]))/3;
    return samples.map(s => d(s,clip)).sort((a,b) => a-b)[1] <= Math.min(0.24, Math.max(0.115, baseline * 1.2));
  }
}

class HandsFreeProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.samples = options.processorOptions.samples;
    this.training = !this.samples;
    this.samples ||= [];
    this.matcher = new VoiceMatcher();
    this.remaining = Math.ceil((options.processorOptions.durationMs ?? 90000) * sampleRate / 1000);
    this.audio = !this.training && options.processorOptions.live ? new Int16Array(20 * 16000) : null;
    this.offset = this.filled = 0;
    this.port.onmessage = ({data}) => {
      if (this.audio && data === "snapshot") this.exportAudio("snapshot");
    };
    this.buffer = new Float32Array(320);
    this.cursor = this.phase = this.sum = this.n = this.energy = this.tick = 0;
  }

  exportAudio(state) {
    const pcm = new Int16Array(this.filled);
    const start = (this.offset + this.audio.length - this.filled) % this.audio.length;
    const first = Math.min(this.filled, this.audio.length - start);
    pcm.set(this.audio.subarray(start, start + first));
    pcm.set(this.audio.subarray(0, this.filled - first), first);
    this.audio.fill(0);
    this.filled = this.offset = 0;
    this.port.postMessage({ state, pcm }, [pcm.buffer]);
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    this.remaining -= input.length;
    if (this.remaining <= 0) {
      this.audio?.fill(0);
      return false;
    }
    for (const value of input) {
      this.phase += 16000;
      this.sum += value;
      this.n++;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      const sample = this.sum / this.n;
      this.sum = this.n = 0;
      this.buffer[this.cursor++] = 32768 * sample;
      this.energy += sample * sample;
      if (this.cursor !== 320) continue;
      const rms = Math.sqrt(this.energy / 320);
      this.energy = this.cursor = 0;
      if (this.training && ++this.tick % 8 === 0) this.port.postMessage({ level: Math.min(100, Math.round(rms*1200)) });
      if (this.audio) {
        this.filled = Math.min(this.audio.length, this.filled + 320);
        for (let i = 0; i < 320; i++) {
          this.audio[this.offset] = Math.max(-32768, Math.min(32767, this.buffer[i]));
          this.offset = (this.offset + 1) % this.audio.length;
        }
      }
      const clip = this.matcher.feed(this.buffer,rms);
      if (!clip) continue;
      if (this.samples.length < 3) {
        if (this.samples.some(s => VoiceMatcher.distance(s,clip) > 0.26)) {
          this.port.postMessage({ state: "again" });
          continue;
        }
        this.samples.push(clip);
        const count = this.samples.length;
        this.port.postMessage({ state: count === 3 ? "practice" : "training", count });
      } else if (VoiceMatcher.matches(this.samples, clip)) {
        if (this.audio) {
          this.exportAudio("match");
        } else this.port.postMessage(this.training ? { state: "ready", samples: this.samples } : { state: "match" });
        return false;
      } else if (this.training) this.port.postMessage({ state: "missed" });
    }
    return true;
  }
}
registerProcessor("secureher-voice", HandsFreeProcessor);
