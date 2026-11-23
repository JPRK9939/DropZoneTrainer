'use strict';
// Sound effects with 3D HRTF positional audio.
// Real recordings (assets/sfx, see soundbank.js) are used when present; every sound keeps its synthesized
// version as a fallback, so a missing file never means silence.
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const BANK = require('./soundbank');
const ASSET = path.join(__dirname, '..', 'assets');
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
  constructor() {
    this.ctx = null; this.vol = 0.6; this.musicVol = 0.5; this.budget = 0; this.budgetT = 0; this.b3 = 0; this.lp = { x: 0, y: 0, z: 0 };
    this.bank = {}; this.amb = {}; this.mus = []; this.musicName = null; this.caseT = 0;
    this.cat = { gun: 1, step: 1, sfx: 1, ui: 1, amb: 0.4 }; this._cat = null;
    this._musTimer = setInterval(() => this._musTick(0.05), 50);
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = c.createGain();
    this.master.gain.value = this.vol;
    // master: cut the ear-piercing top end, glue with a soft compressor, then catch peaks with a limiter
    const shelf = c.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 6500; shelf.gain.value = -5;
    const presence = c.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3200; presence.Q.value = 1.1; presence.gain.value = -2.5;
    const top = c.createBiquadFilter(); top.type = 'lowpass'; top.frequency.value = 15000; top.Q.value = 0.5;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.2;
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
    const out = c.createGain(); out.gain.value = 0.9;
    this.master.connect(shelf).connect(presence).connect(top).connect(comp).connect(lim).connect(out).connect(c.destination);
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
    this.ambBus = c.createGain(); this.ambBus.gain.value = this.cat.amb; this.ambBus.connect(this.master);
    this._loadBank();
  }
  // ---------------- sample bank ----------------
  async _loadBank() {
    const c = this.ctx;
    // short effects first (in parallel), long ambience loops after
    const list = Object.entries(BANK).filter(([k]) => k !== 'MUSIC').sort((x, y) => (x[1].loop ? 1 : 0) - (y[1].loop ? 1 : 0));
    const one = async ([key, def]) => {
      try {
        const b = await fs.promises.readFile(path.join(ASSET, 'sfx', (def.f || key) + '.mp3'));
        let buf = await c.decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
        if (def.loop) buf = this._xfade(buf, Math.min(2, buf.duration / 4));
        const ch = buf.getChannelData(0), sr = buf.sampleRate;
        const s0 = Math.floor((def.off || 0) * sr), s1 = def.dur ? Math.min(ch.length, s0 + Math.floor(def.dur * sr)) : ch.length;
        let pk = 0, ss = 0, n = 0, ws = 0, wn = 0, st = 0;
        const W = Math.floor(sr * 0.05);
        for (let i = s0; i < s1; i++) {
          const v = ch[i], a = Math.abs(v); if (a > pk) pk = a; ss += v * v; n++;
          ws += v * v; if (++wn === W) { st = Math.max(st, Math.sqrt(ws / W)); ws = 0; wn = 0; }
        }
        if (wn > W / 4) st = Math.max(st, Math.sqrt(ws / wn));
        const g = def.loop ? def.v * 0.09 / Math.max(1e-4, Math.sqrt(ss / Math.max(1, n)))
          : Math.min(def.v * 0.3 / Math.max(0.005, st), 0.95 * def.v / Math.max(0.02, pk) * 1.6);
        this.bank[key] = { buf, def, g: Math.min(g, 40) };
      } catch (e) { /* keep synth fallback */ }
    };
    const fx = list.filter(([, d]) => !d.loop), loops = list.filter(([, d]) => d.loop);
    await Promise.all(fx.map(one));
    for (let i = 0; i < loops.length; i += 3) await Promise.all(loops.slice(i, i + 3).map(one));
    this.bankReady = true;
  }
  // seamless loop: blend the tail into the head (equal power)
  _xfade(buf, sec) {
    const sr = buf.sampleRate, X = Math.floor(sec * sr), L = buf.length - X;
    if (L <= X) return buf;
    const out = this.ctx.createBuffer(buf.numberOfChannels, L, sr);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const a = buf.getChannelData(ch), o = out.getChannelData(ch);
      o.set(a.subarray(0, L));
      for (let i = 0; i < X; i++) { const t = i / X; o[i] = a[i] * Math.sin(t * Math.PI / 2) + a[L + i] * Math.cos(t * Math.PI / 2); }
    }
    return out;
  }
  has(key) { return !!this.bank[key]; }
  // play a bank sample into an existing bus
  _pb(key, bus, o = {}) {
    const s = this.bank[key]; if (!s) return false;
    const c = this.ctx, d = s.def, t = c.currentTime + (o.delay || 0) + bus.d;
    const src = c.createBufferSource(); src.buffer = s.buf;
    const r = o.rate || (d.r ? rnd(d.r[0], d.r[1]) : 1); src.playbackRate.value = r;
    let off = d.off || 0, dur = d.dur || (s.buf.duration - off);
    if (d.sl) { const sl = d.sl[Math.floor(Math.random() * d.sl.length)]; off = sl[0]; dur = sl[1]; }
    if (o.dur) dur = Math.min(dur, o.dur);
    const g = c.createGain(), vol = s.g * (o.gain == null ? 1 : o.gain), real = dur / r, fd = Math.min(d.fade || 0.03, real * 0.5);
    g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + real - fd); g.gain.linearRampToValueAtTime(0.0001, t + real);
    src.connect(g).connect(bus.n); src.start(t, off, dur + 0.02);
    return true;
  }
  // one-shot sample with its own bus. Returns false only when there is no sample (caller then synthesizes).
  _s(key, pos = null, vol = 1, verb = 0, o = {}) {
    if (!this.bank[key]) return false;
    if (pos) vol *= falloff(o.fall || 'boom', this.distTo(pos));
    if (vol < 0.01 || !this._ok(pos)) return true;
    return this._pb(key, this._bus(pos, vol, verb), o);
  }
  // ---------------- ambience loops (volume set every frame by the game) ----------------
  ambient(key, vol) {
    if (!this.ctx) return;
    let a = this.amb[key];
    if (!a) {
      if (vol < 0.003) return;
      const s = this.bank[key]; if (!s) return;
      const c = this.ctx, src = c.createBufferSource(); src.buffer = s.buf; src.loop = true;
      const g = c.createGain(); g.gain.value = 0; src.connect(g).connect(this.ambBus);
      src.start(0, Math.random() * s.buf.duration);
      a = this.amb[key] = { src, g, s, v: -1 };
    }
    const v = Math.round(vol * 200) / 200;
    if (v !== a.v) { a.v = v; a.g.gain.setTargetAtTime(v * a.s.g, this.ctx.currentTime, 0.35); }
  }
  ambientOff() { for (const k in this.amb) this.ambient(k, 0); }
  // ---------------- music (streamed <audio>, crossfaded) ----------------
  setMusicVolume(v) { this.musicVol = v; }
  // load + decode tracks ahead of time (e.g. the victory music at match start) so starting them never hitches
  preloadMusic(names) {
    this.preloaded = this.preloaded || {};
    for (const n of names) { const def = BANK.MUSIC[n]; if (!def || this.preloaded[n]) continue; const file = path.join(ASSET, 'music', def.f + '.mp3'); if (!fs.existsSync(file)) continue; const el = new Audio(pathToFileURL(file).href); el.preload = 'auto'; el.load(); this.preloaded[n] = el; }
  }
  music(name) {
    if (this.musicName === name) return;
    this.musicName = name;
    for (const m of this.mus) m.target = 0;
    const def = name && BANK.MUSIC[name]; if (!def) return;
    const file = path.join(ASSET, 'music', def.f + '.mp3');
    if (!fs.existsSync(file)) return;
    const el = (this.preloaded && this.preloaded[name]) || new Audio(pathToFileURL(file).href);
    if (this.preloaded) delete this.preloaded[name];
    el.currentTime = 0; el.loop = def.loop; el.volume = 0;
    if (def.next) el.addEventListener('ended', () => { if (this.musicName === name) { this.musicName = null; this.music(def.next); } });
    el.play().catch(() => {});
    this.mus.push({ el, def, v: 0, target: 1 });
  }
  _musTick(dt) {
    for (const m of this.mus) {
      m.v += Math.sign(m.target - m.v) * Math.min(Math.abs(m.target - m.v), dt / (m.target > m.v ? 1.2 : 0.9));
      m.el.volume = clamp(m.v * m.def.v * this.vol * this.musicVol * 1.6, 0, 1);
      if (m.target === 0 && m.v <= 0) { m.el.pause(); m.el.src = ''; m.dead = true; }
    }
    if (this.mus.some((m) => m.dead)) this.mus = this.mus.filter((m) => !m.dead);
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  // per-category levels (0..1.5): gun, step, sfx, ui, amb
  setCategory(c, v) { this.cat[c] = v; if (c === 'amb' && this.ambBus) this.ambBus.gain.value = v; }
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
    const g = c.createGain(); g.gain.value = vol * (this.cat[this._cat || 'sfx'] ?? 1);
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
  _noise(bus, { dur, freq, freq2, q = 1, type = 'bandpass', gain = 0.5, attack = 0.002, delay = 0 }) {
    const c = this.ctx, t = c.currentTime + delay + bus.d;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freq2) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq2), t + dur);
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
    if (this.bank['gun_' + kind]) {
      this._pb('gun_' + kind, bus);
      if (kind === 'sniper' && far < 25) this._pb('reload_bolt', bus, { delay: 0.75, gain: 0.8 });
      if (!pos && this.ctx.currentTime - this.caseT > 0.22) { this.caseT = this.ctx.currentTime; this._pb('casing', this._bus(null, 1), { delay: rnd(0.3, 0.5) }); }
      return;
    }
    const v = 0.92 + Math.random() * 0.16; // slight variation per shot
    for (const L of R.layers) {
      if (L.mech && far > 25) continue; // mechanical clicks only audible up close
      if (L.n) this._noise(bus, { dur: L.dur, freq: L.freq * v, q: L.q, type: L.type, gain: L.gain, delay: L.delay || 0 });
      else this._tone(bus, { freq: L.freq * v, freq2: L.freq2 * v, dur: L.dur, type: L.type, gain: L.gain, delay: L.delay || 0 });
    }
  }
  // footstep: pos null = yourself
  step(pos, vol = 0.3, sprint = false, legend = null) {
    if (pos) vol *= falloff('step', this.distTo(pos));
    if (vol < 0.01 || !this._ok(pos)) return;
    const bus = this._bus(pos, vol, 0.05);
    const lk = legend && this.bank['step_' + legend] ? 'step_' + legend : Math.random() < 0.6 ? 'step' : 'step2';
    if (this._pb(lk, bus, { gain: sprint ? 1.15 : 1 })) return;
    this._noise(bus, { dur: rnd(0.06, 0.09), freq: rnd(160, 240), q: 0.8, type: 'lowpass', gain: 0.9 });
    this._noise(bus, { dur: rnd(0.025, 0.04), freq: rnd(1800, 2800), q: 1.2, type: 'bandpass', gain: sprint ? 0.32 : 0.2, delay: 0.005 });
    this._tone(bus, { freq: rnd(80, 110), freq2: 45, dur: 0.06, type: 'sine', gain: 0.35 });
  }
  hit(head) {
    if (!this._ok()) return; const b = this._bus(null, 1);
    this._tone(b, { freq: head ? 1900 : 1150, freq2: head ? 1800 : 1050, dur: 0.06, type: 'square', gain: 0.06 });
    if (head) this._tone(b, { freq: 2700, freq2: 2600, dur: 0.14, type: 'sine', gain: 0.12, delay: 0.015 });
  }
  shieldBreak() { if (this._s('shield_break')) return; if (!this._ok()) return; const b = this._bus(null, 1); this._noise(b, { dur: 0.28, freq: 3500, type: 'highpass', gain: 0.3 }); this._tone(b, { freq: 1200, freq2: 300, dur: 0.25, type: 'sawtooth', gain: 0.06 }); }
  kill() { if (!this._ok()) return; const b = this._bus(null, 1); this._tone(b, { freq: 700, freq2: 1400, dur: 0.16, type: 'triangle', gain: 0.18 }); this._tone(b, { freq: 1400, freq2: 1500, dur: 0.2, type: 'sine', gain: 0.12, delay: 0.08 }); }
  hurt() { if (this._s('impact_metal', null, 0.7, 0, { rate: rnd(0.7, 0.85) })) return; if (!this._ok()) return; this._noise(this._bus(null, 1), { dur: 0.12, freq: 380, type: 'lowpass', gain: 0.35 }); }
  knock() { if (this._s('knock')) return; if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 320, freq2: 70, dur: 0.7, type: 'sawtooth', gain: 0.15 }); }
  reload(kind) {
    if (!this._ok()) return; const b = this._bus(null, 1);
    const k = kind === 'sg' ? 'reload_shell' : kind === 'sniper' ? 'reload_bolt' : 'reload_mag';
    if (this.bank[k]) {
      if (k === 'reload_shell') { for (let i = 0; i < 4; i++) this._pb(k, b, { delay: 0.25 + i * 0.55 }); return; }
      if (k === 'reload_bolt') { this._pb('reload_mag', b, { delay: 0.3 }); this._pb(k, b, { delay: 2.1 }); return; }
      this._pb(k, b, { delay: 0.15, rate: kind === 'pistol' || kind === 'smg' ? 1.12 : kind === 'lmg' ? 0.88 : 1 }); return;
    } this._noise(b, { dur: 0.04, freq: 3000, gain: 0.2 }); this._noise(b, { dur: 0.05, freq: 2200, gain: 0.25, delay: 0.35 }); }
  ability() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 400, freq2: 1200, dur: 0.3, type: 'sine', gain: 0.2 }); }
  ult() { if (!this._ok()) return; const b = this._bus(null, 1); this._tone(b, { freq: 200, freq2: 900, dur: 0.6, type: 'sawtooth', gain: 0.1 }); this._tone(b, { freq: 600, freq2: 1800, dur: 0.5, type: 'sine', gain: 0.15, delay: 0.1 }); }
  explosion(vol = 1, pos = null) { if (pos) vol *= falloff('boom', this.distTo(pos)); if (vol < 0.01 || !this._ok(pos)) return; const b = this._bus(pos, vol, 0.5); if (this._pb('explosion', b)) return; this._noise(b, { dur: 0.9, freq: 700, type: 'lowpass', gain: 0.9 }); this._tone(b, { freq: 90, freq2: 30, dur: 0.7, type: 'sine', gain: 0.6 }); }
  heal() { if (this._s('heal_done')) return; if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 500, freq2: 950, dur: 0.25, type: 'sine', gain: 0.15 }); }
  punch() { if (this._s('punch')) return; if (!this._ok()) return; const b = this._bus(null, 1); this._noise(b, { dur: 0.08, freq: 500, type: 'lowpass', gain: 0.5 }); this._tone(b, { freq: 140, freq2: 60, dur: 0.1, type: 'sine', gain: 0.3 }); }
  click() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 900, dur: 0.03, type: 'square', gain: 0.04 }); }
  land(pos = null, vol = 1, heavy = false) { if (pos) vol *= falloff('land', this.distTo(pos)); if (vol < 0.01 || !this._ok(pos)) return; const b = this._bus(pos, vol); if (this._pb(heavy ? 'land_heavy' : 'land', b)) return; this._noise(b, { dur: 0.12, freq: 300, type: 'lowpass', gain: 0.4 }); }
  pad() { if (!this._ok()) return; this._tone(this._bus(null, 1), { freq: 180, freq2: 900, dur: 0.45, type: 'square', gain: 0.08 }); }
  // ---------------- skill sounds ----------------
  _sk(pos, vol, verb) { if (pos) vol *= falloff('boom', this.distTo(pos)); if (vol < 0.01 || !this._ok(pos)) return null; return this._bus(pos, vol, verb); }
  // VEX: cable fires (thunk + metallic zip)
  grapple(pos = null) { const b = this._sk(pos, 1, 0.15); if (!b) return; if (this._pb('grapple', b)) return; this._noise(b, { dur: 0.06, freq: 600, type: 'lowpass', gain: 0.6 }); this._tone(b, { freq: 1800, freq2: 500, dur: 0.35, type: 'sawtooth', gain: 0.06 }); this._noise(b, { dur: 0.4, freq: 5000, freq2: 1200, q: 3, gain: 0.25, delay: 0.02 }); }
  grappleHit(pos = null) { const b = this._sk(pos, 1, 0.1); if (!b) return; if (this._pb('grapple_hit', b)) return; this._noise(b, { dur: 0.08, freq: 2800, q: 2, gain: 0.4 }); this._tone(b, { freq: 900, freq2: 700, dur: 0.12, type: 'square', gain: 0.05 }); }
  padDeploy(pos = null) { const b = this._sk(pos, 1, 0.2); if (!b) return; if (this._pb('pad_deploy', b)) return; this._noise(b, { dur: 0.1, freq: 400, type: 'lowpass', gain: 0.6 }); this._tone(b, { freq: 120, freq2: 480, dur: 0.6, type: 'square', gain: 0.06, delay: 0.08 }); this._tone(b, { freq: 600, freq2: 1200, dur: 0.4, type: 'sine', gain: 0.08, delay: 0.25 }); }
  padLaunch(pos = null) { const b = this._sk(pos, 1, 0.25); if (!b) return; if (this._pb('pad_launch', b)) return; this._tone(b, { freq: 90, freq2: 40, dur: 0.3, type: 'sine', gain: 0.7 }); this._tone(b, { freq: 220, freq2: 1300, dur: 0.45, type: 'triangle', gain: 0.18 }); this._noise(b, { dur: 0.5, freq: 800, freq2: 4000, gain: 0.25 }); }
  // PULSE: sonar ping with echoes / deep overwatch sweep
  sonar(pos = null) { const b = this._sk(pos, 1, 0.5); if (!b) return; if (this._pb('sonar', b)) return; for (let i = 0; i < 4; i++) this._tone(b, { freq: 1480, freq2: 1420, dur: 0.5, type: 'sine', gain: 0.22 / (1 + i * 1.6), delay: i * 0.16 }); this._tone(b, { freq: 2960, dur: 0.1, type: 'sine', gain: 0.05 }); }
  overwatch(pos = null) { const b = this._sk(pos, 1, 0.7); if (!b) return; if (this._pb('overwatch', b)) return; this._tone(b, { freq: 55, freq2: 160, dur: 1.4, type: 'sawtooth', gain: 0.12 }); this._tone(b, { freq: 110, freq2: 320, dur: 1.4, type: 'sine', gain: 0.25 }); for (let i = 0; i < 3; i++) this._tone(b, { freq: 1200, freq2: 1150, dur: 0.6, type: 'sine', gain: 0.12, delay: 0.4 + i * 0.3 }); }
  // BLITZ: stim injection hiss + heartbeat / incoming shell whistle
  stim(pos = null) { const b = this._sk(pos, 1, 0.1); if (!b) return; if (this._pb('stim', b)) return; this._noise(b, { dur: 0.45, freq: 6000, freq2: 2500, type: 'highpass', gain: 0.35 }); for (const d of [0.25, 0.5, 0.9, 1.15]) this._tone(b, { freq: 70, freq2: 40, dur: 0.14, type: 'sine', gain: 0.55, delay: d }); }
  whistle(pos = null) { const b = this._sk(pos, 0.9, 0.3); if (!b) return; if (this._pb('whistle', b)) return; this._tone(b, { freq: 2600, freq2: 700, dur: 0.45, type: 'sine', gain: 0.14 }); this._noise(b, { dur: 0.45, freq: 3000, freq2: 900, q: 4, gain: 0.12 }); }
  barrageCall(pos = null) { const b = this._sk(pos, 1, 0.4); if (!b) return; for (let i = 0; i < 3; i++) this._tone(b, { freq: 880, dur: 0.12, type: 'square', gain: 0.07, delay: i * 0.18 }); this._tone(b, { freq: 440, freq2: 220, dur: 0.6, type: 'sawtooth', gain: 0.06, delay: 0.55 }); }
  // BASTION: shield power-up hum + shimmer / wall rising rumble
  domeUp(pos = null) { const b = this._sk(pos, 1, 0.4); if (!b) return; if (this._pb('dome_up', b)) return; this._tone(b, { freq: 160, freq2: 640, dur: 0.6, type: 'sawtooth', gain: 0.08 }); this._tone(b, { freq: 320, freq2: 1280, dur: 0.6, type: 'sine', gain: 0.14 }); this._noise(b, { dur: 0.9, freq: 7000, type: 'highpass', gain: 0.12, attack: 0.3 }); }
  domeHit(pos = null) { const b = this._sk(pos, 0.7, 0.2); if (!b) return; this._tone(b, { freq: 1900, freq2: 1300, dur: 0.12, type: 'sine', gain: 0.08 }); }
  wallUp(pos = null) { const b = this._sk(pos, 1, 0.4); if (!b) return; if (this._pb('wall_up', b)) return; this._noise(b, { dur: 0.8, freq: 200, type: 'lowpass', gain: 0.6, attack: 0.1 }); this._tone(b, { freq: 70, freq2: 95, dur: 0.9, type: 'square', gain: 0.07 }); this._tone(b, { freq: 500, freq2: 900, dur: 0.5, type: 'sine', gain: 0.1, delay: 0.3 }); }
  // PHASE: reverse whoosh into the void / blink zap
  phaseIn(pos = null) { const b = this._sk(pos, 1, 0.5); if (!b) return; if (this._pb('phase_in', b)) return; this._noise(b, { dur: 0.5, freq: 400, freq2: 5000, gain: 0.45, attack: 0.45 }); this._tone(b, { freq: 300, freq2: 900, dur: 0.6, type: 'triangle', gain: 0.1 }); this._tone(b, { freq: 303, freq2: 910, dur: 0.6, type: 'triangle', gain: 0.1 }); }
  blink(pos = null) { const b = this._sk(pos, 1, 0.35); if (!b) return; if (this._pb('blink', b)) return; this._tone(b, { freq: 2400, freq2: 180, dur: 0.22, type: 'square', gain: 0.08 }); this._noise(b, { dur: 0.25, freq: 6000, freq2: 600, gain: 0.4 }); this._tone(b, { freq: 120, freq2: 60, dur: 0.2, type: 'sine', gain: 0.4, delay: 0.05 }); }
  // MEND: drone chirps + hum / supply drop incoming + thud
  droneUp(pos = null) { const b = this._sk(pos, 1, 0.2); if (!b) return; if (this._pb('drone_up', b)) return; this._tone(b, { freq: 900, freq2: 1600, dur: 0.12, type: 'sine', gain: 0.15 }); this._tone(b, { freq: 1200, freq2: 2000, dur: 0.12, type: 'sine', gain: 0.15, delay: 0.14 }); this._noise(b, { dur: 0.9, freq: 220, q: 6, gain: 0.25, attack: 0.2, delay: 0.1 }); }
  supplyCall(pos = null) { const b = this._sk(pos, 1, 0.5); if (!b) return; if (this._pb('supply_call', b)) return; this._tone(b, { freq: 660, dur: 0.15, type: 'triangle', gain: 0.12 }); this._tone(b, { freq: 990, dur: 0.25, type: 'triangle', gain: 0.12, delay: 0.16 }); this._noise(b, { dur: 2.2, freq: 300, freq2: 2500, gain: 0.25, attack: 1.8, delay: 0.3 }); }
  thud(pos = null) { const b = this._sk(pos, 1, 0.3); if (!b) return; if (this._pb('thud', b)) return; this._tone(b, { freq: 80, freq2: 30, dur: 0.4, type: 'sine', gain: 0.8 }); this._noise(b, { dur: 0.35, freq: 300, type: 'lowpass', gain: 0.6 }); }
  // ---------------- extra game events ----------------
  draw() { if (this._s('weapon_draw')) return; this.click(); }
  inspect() { this._s('inspect'); }
  dry() { this.click(); }
  jump() { if (this._s('jump')) { this._s('servo', null, 0.5, 0, { dur: 0.35 }); return; } }
  slide() { this._s('slide'); }
  whiz(pos) { if (this._s('whiz', pos, 1, 0, { fall: 'step' })) return; if (!this._ok(pos)) return; this._noise(this._bus(pos, 0.5), { dur: 0.15, freq: 3000, freq2: 1200, q: 2, gain: 0.3 }); }
  impact(pos, metal) { this._s(metal ? 'impact_metal' : 'impact_ground', pos, 1, 0.05, { fall: 'step' }); }
  nadePin() { if (this._s('nade_pin')) return; this.click(); }
  nadeThrow() { if (this._s('nade_throw')) return; this.reload(); }
  nadeBounce(pos) { if (this._s('nade_bounce', pos, 1, 0, { fall: 'land' })) return; this.land(pos, 0.35); }
  smoke(pos) { if (this._s('smoke', pos, 1, 0.2)) return; this.shieldBreak(); }
  loot() { if (this._s('loot_open')) return; this.click(); }
  pickup(kind) { if (kind === 'weapon') { if (this._s('weapon_draw', null, 1, 0, { rate: 0.9 })) return; } else if (kind === 'ammo') { if (this._s('reload_shell', null, 0.8, 0, { rate: 1.2 })) return; } else if (this._s('pickup_item')) return; this.click(); }
  bag() { if (this._s('bag')) return; this.click(); }
  healStart(id) { const k = { syringe: 'heal_syringe', medkit: 'heal_medkit', cell: 'heal_cell', battery: 'heal_battery' }[id]; if (k && this._s(k)) return; this.click(); }
  botDown(pos) { this._s('bot_down', pos, 1, 0.2); }
  death() { if (this._s('death')) return; this.knock(); }
  revive() { if (this._s('revive')) return; this.heal(); }
  ringWarn() { if (this._s('ring_warn')) return; if (!this._ok()) return; const b = this._bus(null, 1); for (let i = 0; i < 3; i++) this._tone(b, { freq: 880, freq2: 660, dur: 0.3, type: 'square', gain: 0.05, delay: i * 0.4 }); }
  ringHurt() { if (this._s('ring_hurt')) return; if (!this._ok()) return; this._noise(this._bus(null, 1), { dur: 0.15, freq: 4000, gain: 0.15 }); }
  matchStart() { this._s('match_start'); }
  ui(kind) { if (!this.ctx) return; if (this._s('ui_' + kind)) return; if (kind !== 'hover') this.click(); }
  wheelOpen() { if (this._s('wheel_open')) return; this.click(); }
  wheelTick() { if (this._s('wheel_tick')) return; this.click(); }
  blocked(vol = 1) { if (!this._ok()) return; this._tone(this._bus(null, vol), { freq: 2200, freq2: 1600, dur: 0.05, type: 'sine', gain: 0.1 }); }
}
// tag every public sound method with its volume category (nested calls keep the outer tag only while they run)
const CAT = { shot: 'gun', step: 'step', ui: 'ui', click: 'ui', wheelOpen: 'ui', wheelTick: 'ui', blocked: 'ui' };
const SKIP = new Set(['constructor', 'init', 'setVolume', 'setCategory', 'setMusicVolume', 'setListener', 'distTo', 'has', 'ambient', 'ambientOff', 'music']);
for (const name of Object.getOwnPropertyNames(Sfx.prototype)) {
  if (name[0] === '_' || SKIP.has(name)) continue;
  const orig = Sfx.prototype[name]; if (typeof orig !== 'function') continue;
  const cat = CAT[name] || 'sfx';
  Sfx.prototype[name] = function (...a) { const prev = this._cat; this._cat = prev && prev !== 'sfx' && cat === 'sfx' ? prev : cat; try { return orig.apply(this, a); } finally { this._cat = prev; } };
}
module.exports = Sfx;
