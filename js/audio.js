// ===== Tiny WebAudio synth =====
// All sounds are generated procedurally – no audio files needed.
export class Sounds {
  constructor() {
    this.ctx = null;
    this.noiseBuf = null;
    this.sizzleNode = null;
  }

  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      // 1s of white noise, reused for sizzle/splat sounds
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  tone(freq = 440, dur = 0.15, type = 'square', vol = 0.07, delay = 0, slide = 0) {
    try {
      const ctx = this.ensure();
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch (e) { /* audio not available – stay silent */ }
  }

  noise(dur = 0.2, vol = 0.1, filterFreq = 1200, delay = 0) {
    try {
      const ctx = this.ensure();
      const t0 = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = filterFreq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f).connect(g).connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    } catch (e) { /* silent */ }
  }

  // --- game sounds ---
  ding()  { this.tone(880, 0.12, 'sine', 0.09); this.tone(1318, 0.3, 'sine', 0.07, 0.1); }
  bell()  { this.tone(660, 0.1, 'triangle', 0.08); this.tone(990, 0.18, 'triangle', 0.06, 0.08); }
  buzz()  { this.tone(140, 0.3, 'sawtooth', 0.09, 0, -60); }
  pop()   { this.tone(300, 0.07, 'square', 0.06, 0, 250); }
  click() { this.tone(700, 0.04, 'square', 0.04); }
  chop()  { this.noise(0.06, 0.12, 600); this.tone(180, 0.06, 'square', 0.06); }
  splat() { this.noise(0.16, 0.1, 900, 0); this.tone(220, 0.1, 'sine', 0.05, 0, -120); }
  fry()   { this.noise(0.5, 0.05, 3000); }
  cash()  {
    this.tone(988, 0.08, 'square', 0.06);
    this.tone(1319, 0.18, 'square', 0.06, 0.09);
    this.noise(0.08, 0.05, 5000, 0.02);
  }
  happy() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.07, i * 0.08)); }
  angry() { this.tone(220, 0.18, 'sawtooth', 0.08); this.tone(180, 0.3, 'sawtooth', 0.08, 0.16, -60); }
  coo()   { this.tone(520, 0.1, 'sine', 0.06, 0, -150); this.tone(520, 0.1, 'sine', 0.06, 0.15, -150); }
  burnt() { this.buzz(); this.noise(0.4, 0.06, 500, 0.05); }
}
