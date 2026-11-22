'use strict';
// Synthesized sound effects (no audio files needed) with 3D HRTF positional audio
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
// distance falloff: loud up close, smooth drop, fades to silence at max range
// guns: ~50% at 15m, ~25% at 50m, ~10% at 100m, ~3% at 200m, silent at 250m
// steps: ~50% at 5m, ~20% at 15m, ~6% at 30m, silent at 40m
const FALL = { gun: [12, 0.9, 250], step: [8, 1.4, 40], land: [8, 1.3, 45], boom: [20, 1.0, 300] };
function falloff(kind, d) { const [ref, p, max] = FALL[kind]; if (d >= max) return 0; const t = 1 - d / max; return Math.pow(ref / (ref + d), p) * (0.4 + 0.6 * t) * Math.min(1, t * 4); }

// Per-weapon sound recipes. Each layer: n = noise, t = tone. All very different on purpose.
const GUNS = {
  // Pike pistol: light, snappy pop with a tonal click
  pistol: { verb: 0.12, layers: [
    { n: 1, type: 'bandpass', freq: 2600, q: 1.2, dur: 0.07, gain: 0.45 },
    { n: 1, type: 'highpass', freq: 4500, q: 0.7, dur: 0.03, gain: 0.25 },
    { t: 1, type: 'square', freq: 950, freq2: 320, dur: 0.035, gain: 0.08 },
    { t: 1, type: 'triangle', freq: 230, freq2: 90, dur: 0.06, gain: 0.22 },
  ] },
  // Hornet SMG: very short, bright, thin "tsik"
  smg: { verb: 0.08, layers: [
    { n: 1, type: 'highpass', freq: 3200, q: 0.8, dur: 0.045, gain: 0.35 },
    { n: 1, type: 'bandpass', freq: 1900, q: 1.4, dur: 0.06, gain: 0.32 },
    { t: 1, type: 'triangle', freq: 320, freq2: 140, dur: 0.04, gain: 0.16 },
  ] },
  // Vanguard AR: solid mid punch
  ar: { verb: 0.16, layers: [
    { n: 1, type: 'bandpass', freq: 1400, q: 0.7, dur: 0.11, gain: 0.42 },
    { n: 1, type: 'lowpass', freq: 520, q: 0.6, dur: 0.17, gain: 0.38 },
    { t: 1, type: 'triangle', freq: 150, freq2: 45, dur: 0.1, gain: 0.32 },
  ] },
  // Titan LMG: heavy chunky thump + mechanical clack
  lmg: { verb: 0.2, layers: [
    { n: 1, type: 'lowpass', freq: 850, q: 0.9, dur: 0.2, gain: 0.55 },
    { n: 1, type: 'bandpass', freq: 650, q: 1.3, dur: 0.12, gain: 0.35 },
    { t: 1, type: 'sine', freq: 105, freq2: 32, dur: 0.17, gain: 0.5 },
    { n: 1, type: 'highpass', freq: 4200, q: 1, dur: 0.02, gain: 0.18, delay: 0.035 },
  ] },
  // Ranger DMR: sharp supersonic crack + metallic ring + echo
  dmr: { verb: 0.32, layers: [
    { n: 1, type: 'highpass', freq: 2800, q: 0.7, dur: 0.05, gain: 0.5 },
    { n: 1, type: 'bandpass', freq: 1100, q: 0.9, dur: 0.22, gain: 0.45 },
    { t: 1, type: 'sine', freq: 1750, freq2: 1680, dur: 0.28, gain: 0.05 },
    { t: 1, type: 'triangle', freq: 135, freq2: 40, dur: 0.18, gain: 0.38 },
  ] },
  // Breaker shotgun: deep boom, long tail, then pump action
  sg: { verb: 0.38, layers: [
    { n: 1, type: 'lowpass', freq: 620, q: 0.7, dur: 0.38, gain: 0.85 },
    { n: 1, type: 'bandpass', freq: 380, q: 0.8, dur: 0.3, gain: 0.5 },
    { n: 1, type: 'highpass', freq: 2500, q: 0.6, dur: 0.06, gain: 0.3 },
    { t: 1, type: 'sine', freq: 72, freq2: 28, dur: 0.36, gain: 0.7 },
    { n: 1, type: 'bandpass', freq: 1500, q: 3, dur: 0.05, gain: 0.22, delay: 0.38, mech: 1 },
    { n: 1, type: 'bandpass', freq: 1100, q: 3, dur: 0.06, gain: 0.25, delay: 0.52, mech: 1 },
  ] },
  // Kestrel sniper: huge crack-boom, long rolling tail, bolt cycle
  sniper: { verb: 0.55, layers: [
    { n: 1, type: 'highpass', freq: 3600, q: 0.7, dur: 0.05, gain: 0.55 },
    { n: 1, type: 'lowpass', freq: 420, q: 0.7, dur: 0.75, gain: 0.95 },
    { n: 1, type: 'bandpass', freq: 900, q: 0.6, dur: 0.35, gain: 0.45 },
    { t: 1, type: 'sine', freq: 62, freq2: 24, dur: 0.6, gain: 0.8 },
    { n: 1, type: 'bandpass', freq: 2400, q: 4, dur: 0.04, gain: 0.25, delay: 0.75, mech: 1 },
    { n: 1, type: 'bandpass', freq: 1700, q: 4, dur: 0.05, gain: 0.25, delay: 0.95, mech: 1 },
  ] },
};

class Sfx {
  constructor() { this.ctx = null; this.vol = 0.6; this.budget = 0; this.budgetT = 0; this.b3 = 0; this.lp = { x: 0, y: 0, z: 0 }; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = c.createGain();
    this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    // shared reverb (synthesized impulse) for gun tails / distance
    const ir = c.createBuffer(2, Math.floor(c.sampleRate * 1.8), c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3.2);
    }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    const vg = c.createGain(); vg.gain.value = 0.55;
    this.verb.connect(vg).connect(this.master);
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  // camera -> listener (call every frame)
  setListener(pos, fwd, up) {
    this.lp.x = pos.x; this.lp.y = pos.y; this.lp.z = pos.z;
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
    } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z); }
  }
  distTo(p) { const dx = p.x - this.lp.x, dy = p.y - this.lp.y, dz = p.z - this.lp.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }
  _ok(pos) {
    if (!this.ctx) return false;
    const t = this.ctx.currentTime;
    if (t - this.budgetT > 0.05) { this.budgetT = t; this.budget = 0; this.b3 = 0; }
    if (pos && ++this.b3 > 7) return false; // cap 3D voices per 50ms
    return ++this.budget < 12;
  }
  // output bus: gain -> (distance lowpass -> HRTF panner) -> master, + reverb send
  _bus(pos, vol, verb = 0) {
    const c = this.ctx;
    const g = c.createGain(); g.gain.value = vol;
    let delay = 0;
    if (pos) {
      const dist = this.distTo(pos);
      delay = Math.min(dist / 343, 0.4); // speed of sound
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = clamp(18000 * Math.exp(-dist / 55), 700, 18000);
      const p = c.createPanner();
      p.panningModel = dist < 70 ? 'HRTF' : 'equalpower';
      p.distanceModel = 'linear'; p.rolloffFactor = 0; p.refDistance = 1; p.maxDistance = 10000;
      if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
      g.connect(f).connect(p).connect(this.master);
      verb *= 1 + dist / 35;
    } else g.connect(this.master);
    if (verb > 0 && this.verb) { const s = c.createGain(); s.gain.value = Math.min(1.2, verb); g.connect(s).connect(this.verb); }
    return { n: g, d: delay };
  }
  _noise(bus, { dur, freq, q = 1, type = 'bandpass', gain = 0.5, attack = 0.002, delay = 0 }) {
    const c = this.ctx, t = c.currentTime + delay + bus.d;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus.n);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  _tone(bus, { freq, freq2, dur, type = 'sine', gain = 0.3, delay = 0 }) {
    const c = this.ctx, t = c.currentTime + delay + bus.d;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freq2) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus.n);
    o.start(t); o.stop(t + dur + 0.05);
  }
  // gunshot: pos = world position (null = your own gun)
  shot(kind, vol = 1, pos = null) {
    if (pos) vol *= falloff('gun', this.distTo(pos));
    if (vol < 0.01 || !this._ok(pos)) return;
    const R = GUNS[kind] || GUNS.ar;
    const bus = this._bus(pos, vol, R.verb);
    const far = pos ? this.distTo(pos) : 0;
    const v = 0.92 + Math.random() * 0.16; // slight variation per shot
    for (const L of R.layers) {
      if (L.mech && far > 25) continue; // mechanical clicks only audible up close
      if (L.n) this._noise(bus, { dur: L.dur, freq: L.freq * v, q: L.q, type: L.type, gain: L.gain, delay: L.delay || 0 });
      else this._tone(bus, { freq: L.freq * v, freq2: L.freq2 * v, dur: L.dur, type: L.type, gain: L.gain, delay: L.delay || 0 });
    }
  }
  // footstep: pos null = yourself
  step(pos, vol = 0.3, sprint = false) {
    if (pos) vol *= falloff('step', this.distTo(pos));
    if (vol < 0.01 || !this._ok(pos)) return;
    const bus = this._bus(pos, vol, 0.05);
    this._noise(bus, { dur: rnd(0.06, 0.09), freq: rnd(160, 240), q: 0.8, type: 'lowpass', gain: 0.9 });
    this._noise(bus, { dur: rnd(0.025, 0.04), freq: rnd(1800, 2800), q: 1.2, type: 'bandpass', gain: sprint ? 0.32 : 0.2, delay: 0.005 });
    this._tone(bus, { freq: rnd(80, 110), freq2: 45, dur: 0.06, type: 'sine', gain: 0.35 });
  }
  hit(head) {
    if (!this._ok()) return; const b = this._bus(null, 1);
    this._tone(b, { freq: head ? 1900 : 1150, freq2: head ? 1800 : 1050, dur: 0.06, type: 'square', gain: 0.06 });
    if (head) this._tone(b, { freq: 2700, freq2: 2600, dur: 0.14, type: 'sine', gain: 0.12, delay: 0.015 });
  }
  shieldBreak() { if (!this._ok()) return; const b = this._bus(null, 1); this._noise(b, { dur: 0.28, freq: 3500, type: 'highpass', gain: 0.3 }); this._tone(b, { freq: 1200, freq2: 300, dur: 0.25, type: 'sawtooth', gain: 0.06 }); }
  kill() { if (!this._ok()) return; const b = this._bus(null, 1); this._tone(b, { freq: 700, freq2: 1400, dur: 0.16, type: 'triangle', gain: 0.18 }); this._tone(b, { freq: 1400, freq2: 1500, dur: 0.2, type: 'sine', gain: 0.12, delay: 0.08 }); }
  hurt() { if (!this._ok()) return; this._noise(this._bus(null, 1), { dur: 0.12, freq: 380, type: 'lowpass', gain: 0.35 }); }
  knock() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 320, freq2: 70, dur: 0.7, type: 'sawtooth', gain: 0.15 }); }
  reload() { if (!this._ok()) return; const b = this._bus(null, 1); this._noise(b, { dur: 0.04, freq: 3000, gain: 0.2 }); this._noise(b, { dur: 0.05, freq: 2200, gain: 0.25, delay: 0.35 }); }
  ability() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 400, freq2: 1200, dur: 0.3, type: 'sine', gain: 0.2 }); }
  ult() { if (!this._ok()) return; const b = this._bus(null, 1); this._tone(b, { freq: 200, freq2: 900, dur: 0.6, type: 'sawtooth', gain: 0.1 }); this._tone(b, { freq: 600, freq2: 1800, dur: 0.5, type: 'sine', gain: 0.15, delay: 0.1 }); }
  explosion(vol = 1, pos = null) { if (pos) vol *= falloff('boom', this.distTo(pos)); if (vol < 0.01 || !this._ok(pos)) return; const b = this._bus(pos, vol, 0.5); this._noise(b, { dur: 0.9, freq: 700, type: 'lowpass', gain: 0.9 }); this._tone(b, { freq: 90, freq2: 30, dur: 0.7, type: 'sine', gain: 0.6 }); }
  heal() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 500, freq2: 950, dur: 0.25, type: 'sine', gain: 0.15 }); }
  punch() { if (!this._ok()) return; const b = this._bus(null, 1); this._noise(b, { dur: 0.08, freq: 500, type: 'lowpass', gain: 0.5 }); this._tone(b, { freq: 140, freq2: 60, dur: 0.1, type: 'sine', gain: 0.3 }); }
  click() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 900, dur: 0.03, type: 'square', gain: 0.04 }); }
  land(pos = null, vol = 1) { if (pos) vol *= falloff('land', this.distTo(pos)); if (vol < 0.01 || !this._ok(pos)) return; this._noise(this._bus(pos, vol), { dur: 0.12, freq: 300, type: 'lowpass', gain: 0.4 }); }
  pad() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 180, freq2: 900, dur: 0.45, type: 'square', gain: 0.08 }); }
  blocked(vol = 1) { if (!this._ok()) return; this._tone(this._bus(null, vol), { freq: 2200, freq2: 1600, dur: 0.05, type: 'sine', gain: 0.1 }); }
}
module.exports = Sfx;
