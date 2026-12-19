// Synthesized sound for Zephyr Courier. No audio files: the engine, wind,
// chimes and jingles are all built from oscillators and filtered noise.
// The context is created lazily on the first user gesture so browsers
// never block it, and everything routes through one master gain so the
// mute key is a single ramp.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.windGain = null;
    this.windFilter = null;
    this.started = false;
  }

  ensureStarted() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(this.ctx.destination);
    this.buildEngine();
    this.buildWind();
    this.started = true;
  }

  buildEngine() {
    const ctx = this.ctx;
    // Two detuned saws through a lowpass read as a small piston engine;
    // a square sub-oscillator adds the putter.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 2.2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 62;
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 31;
    const g2 = ctx.createGain();
    g2.gain.value = 0.55;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(g2);
    g2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();
  }

  buildWind() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // Pinkish noise: integrate white noise a little so it whooshes
      // instead of hissing.
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    src.start();
  }

  // Called every frame while flying. throttle 0..1, speed in m/s,
  // boost adds a brighter edge, storm adds rumble through the wind band.
  updateFlight(throttle, speed, boost, storm) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const rpm = 52 + throttle * 88 + (boost ? 22 : 0);
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 780 + (boost ? 320 : 0), t, 0.1);
    this.engineGain.gain.setTargetAtTime(0.05 + throttle * 0.085, t, 0.12);
    const windAmt = Math.max(0, (speed - 18) / 70);
    this.windGain.gain.setTargetAtTime(Math.min(0.32, windAmt * 0.26 + storm * 0.14), t, 0.15);
    this.windFilter.frequency.setTargetAtTime(420 + speed * 7 + storm * 260, t, 0.2);
  }

  idleEngine() {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.018, t, 0.3);
    this.engineOsc.frequency.setTargetAtTime(48, t, 0.3);
    this.windGain.gain.setTargetAtTime(0.012, t, 0.4);
  }

  silence() {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.15);
    this.windGain.gain.setTargetAtTime(0, t, 0.15);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
    }
  }

  tone(freq, startOffset, duration, type, peak, slideTo) {
    if (!this.started) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  ringChime(accuracy) {
    // A rising arpeggio; a dead-centre pass earns the extra top note.
    const base = [523.25, 659.25, 783.99, 1046.5];
    const notes = accuracy > 0.85 ? [...base, 1318.5] : base;
    notes.forEach((f, i) => this.tone(f, i * 0.07, 0.55, 'triangle', 0.16));
    this.tone(base[0] * 2, 0, 0.3, 'sine', 0.05);
  }

  starSparkle() {
    this.tone(1567.98, 0, 0.28, 'sine', 0.11);
    this.tone(2093.0, 0.06, 0.34, 'sine', 0.09);
    this.tone(2637.0, 0.12, 0.4, 'sine', 0.06);
  }

  warningBeep() {
    this.tone(880, 0, 0.14, 'square', 0.045);
    this.tone(880, 0.18, 0.14, 'square', 0.045);
  }

  thunder() {
    if (!this.started) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 1.4;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.97 + white * 0.03;
      const env = Math.pow(1 - i / len, 1.6);
      data[i] = last * 5.5 * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 160;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
  }

  thud(hard) {
    this.tone(hard ? 58 : 74, 0, hard ? 0.5 : 0.32, 'sine', hard ? 0.4 : 0.24, 34);
    this.tone(120, 0, 0.12, 'triangle', 0.1, 60);
  }

  scrape() {
    if (!this.started) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 0.35;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len) * 0.5;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 900;
    const gain = ctx.createGain();
    gain.gain.value = 0.16;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
  }

  victoryJingle() {
    const seq = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    seq.forEach((f, i) => this.tone(f, i * 0.16, 0.7, 'triangle', 0.15));
    this.tone(261.63, 0, 1.6, 'sine', 0.08);
    this.tone(392.0, 0.32, 1.4, 'sine', 0.07);
  }

  crashSting() {
    this.thud(true);
    this.tone(196, 0.05, 0.9, 'sawtooth', 0.07, 65);
    this.tone(147, 0.12, 1.1, 'triangle', 0.09, 55);
  }

  uiClick() {
    this.tone(740, 0, 0.09, 'triangle', 0.07);
  }
}
