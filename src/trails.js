'use strict';
// =====================================================================
// Skydive trails: glowing energy ribbons behind everyone in freefall.
// Each trail = several camera-facing ribbons (white-hot core, main colour band, wide faint outer
// band, two wavy streaks) + ember sparks + a glow around the body. Width grows toward the tail,
// brightness fades with age, energy flows along the ribbon in the shader. Every legend has its
// own colours and style (fire, electric, blood, diamond, void, aurora).
// =====================================================================
const THREE = require('three');
const V3 = THREE.Vector3;

const STYLES = {
  vex: { head: 0xfff0b0, c1: 0xffb347, c2: 0xff4a12, spark: 0xffa040, kind: 'fire' },
  pulse: { head: 0xe6fdff, c1: 0x5fe3ff, c2: 0x1a5bff, spark: 0x9ff4ff, kind: 'electric' },
  blitz: { head: 0xffe0d0, c1: 0xff5a3a, c2: 0xb3001e, spark: 0xff6040, kind: 'fire' },
  bastion: { head: 0xf2f5ff, c1: 0x8fa8ff, c2: 0x2b3dff, spark: 0xc8d4ff, kind: 'diamond' },
  phase: { head: 0xffe6fb, c1: 0xff5ccf, c2: 0x6a2bff, spark: 0xd08bff, kind: 'void' },
  mend: { head: 0xeafff2, c1: 0x5dffb0, c2: 0x0fb39a, spark: 0xa6ffd4, kind: 'aurora' },
};

const VS = `
attribute float aT; attribute float aS;
varying float vT; varying float vS; varying float vD;
void main() { vT = aT; vS = aS; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`;
const FS = `
uniform vec3 uHead; uniform vec3 uC1; uniform vec3 uC2; uniform float uTime; uniform float uOp; uniform float uSharp; uniform float uFlow; uniform float uSeed;
varying float vT; varying float vS; varying float vD;
void main() {
  float edge = pow(max(0.0, 1.0 - abs(vS)), uSharp);
  float life = pow(1.0 - vT, 0.75);
  float flow = 0.62 + 0.38 * sin(vT * 34.0 - uTime * uFlow + uSeed + vS * 2.0);
  float streak = 0.75 + 0.25 * sin(vS * 9.0 + vT * 12.0 + uSeed);
  vec3 col = mix(uC1, uC2, smoothstep(0.0, 0.85, vT));
  col = mix(col, uHead, pow(edge, 3.0) * (1.0 - smoothstep(0.0, 0.35, vT)));
  float a = edge * life * flow * streak * uOp * smoothstep(1.5, 9.0, vD);
  gl_FragColor = vec4(col * a * 1.7, a);
}`;

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function create(scene, camera) {
  const MAXP = 64, LIFE = 1.5, SPARKS = 36;
  const trails = new Map();
  const glowTex = glowTexture();
  let time = 0;
  const _a = new V3(), _b = new V3(), _tan = new V3(), _toC = new V3(), _side = new V3(), _p = new V3();

  function ribbon(st, layer) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAXP * 2 * 3), aT = new Float32Array(MAXP * 2), aS = new Float32Array(MAXP * 2);
    for (let i = 0; i < MAXP; i++) { aS[i * 2] = -1; aS[i * 2 + 1] = 1; }
    const idx = []; for (let i = 0; i < MAXP - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
    const col = (h) => new THREE.Color(h);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: {
        uHead: { value: col(st.head) }, uC1: { value: col(layer.c1 || st.c1) }, uC2: { value: col(layer.c2 || st.c2) },
        uTime: { value: 0 }, uOp: { value: layer.op }, uSharp: { value: layer.sharp }, uFlow: { value: layer.flow || 24 }, uSeed: { value: Math.random() * 10 },
      },
    });
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 5; scene.add(m);
    return { m, geo, mat, layer };
  }

  function make(key, legend, full) {
    const st = STYLES[legend] || STYLES.vex;
    const wide = (st.kind === 'diamond' ? 1.35 : st.kind === 'void' ? 1.15 : 1) * (full ? 1 : 2.2);
    const layers = [
      { w0: 1.0, w1: 6.5 * wide, op: 0.42, sharp: 1.1, c1: st.c1, c2: st.c2, flow: 14 },     // outer haze
      { w0: 0.6, w1: 3.6 * wide, op: 1.0, sharp: 1.4, flow: 26 },                         // main band
      { w0: 0.28, w1: 1.1, op: 1.0, sharp: 2.0, c1: st.head, c2: st.c1, flow: 40 },        // white-hot core
    ];
    if (!full) { layers.length = 0; layers.push({ w0: 0.7, w1: 4.2 * wide, op: 1.0, sharp: 1.3, flow: 24 }); }   // far away: one bright band
    if (full) layers.push(
      { w0: 0.1, w1: 0.7, op: 0.9, sharp: 1.6, wob: 1, flow: 30 },                        // wavy streaks
      { w0: 0.1, w1: 0.6, op: 0.8, sharp: 1.6, wob: -1, flow: 32 },
    );
    const t = { key, st, pts: [], ribs: layers.map((l) => ribbon(st, l)), alive: true, seen: true, rec: 0, full };
    // body glow
    t.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: st.c1, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    t.glow.scale.setScalar(3); t.glow.visible = full; scene.add(t.glow);
    // sparks / embers
    if (full) {
      const g = new THREE.BufferGeometry(), sp = new Float32Array(SPARKS * 3);
      g.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
      t.sparkPts = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTex, color: st.spark, size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      t.sparkPts.frustumCulled = false; scene.add(t.sparkPts);
      t.sparks = Array.from({ length: SPARKS }, () => ({ p: new V3(0, -9999, 0), v: new V3(), life: 0 }));
      t.sparkI = 0;
    }
    trails.set(key, t);
    return t;
  }

  function dispose(t) {
    for (const r of t.ribs) { scene.remove(r.m); r.geo.dispose(); r.mat.dispose(); }
    scene.remove(t.glow); t.glow.material.dispose();
    if (t.sparkPts) { scene.remove(t.sparkPts); t.sparkPts.geometry.dispose(); t.sparkPts.material.dispose(); }
    trails.delete(t.key);
  }

  // call every frame for everyone in freefall. pos = feet position; full = all layers + sparks (near / own)
  function emit(key, pos, legend, full = true) {
    if (process.env.DZT_NOTRAIL) return;
    let t = trails.get(key);
    if (t && t.legend !== legend && t.legend !== undefined) { dispose(t); t = null; }
    if (!t) { t = make(key, legend, full); t.legend = legend; }
    t.seen = true; t.alive = true;
    _p.set(pos.x, pos.y + 0.9, pos.z);
    const last = t.pts[0];
    if (!last || last.p.distanceToSquared(_p) > 0.36 || time - last.t > 0.05) t.pts.unshift({ p: _p.clone(), t: time });
    else last.p.copy(_p);
    if (t.pts.length > MAXP) t.pts.length = MAXP;
    t.glow.position.copy(_p);
  }

  function update(dt) {
    time += dt;
    for (const t of [...trails.values()]) {
      if (!t.seen) t.alive = false;
      t.seen = false;
      while (t.pts.length && time - t.pts[t.pts.length - 1].t > LIFE) t.pts.pop();
      if (!t.alive && t.pts.length < 2) { dispose(t); continue; }
      const n = t.pts.length;
      // distance along the trail from the body: nothing is drawn right around the character, and a
      // trail that is still bunched up (slow fall / just landed) is hidden instead of wrapping the body
      const cum = t.cum || (t.cum = new Float32Array(MAXP)); cum[0] = 0;
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + t.pts[i].p.distanceTo(t.pts[i - 1].p);
      const total = n > 1 ? cum[n - 1] : 0, show = total > 3 ? Math.min(1, (total - 3) / 4) : 0;
      const elec = t.st.kind === 'electric', aur = t.st.kind === 'aurora';
      for (const r of t.ribs) {
        const L = r.layer, pa = r.geo.attributes.position.array, ta = r.geo.attributes.aT.array;
        for (let i = 0; i < MAXP; i++) {
          const k = Math.min(i, n - 1);
          const pt = t.pts[Math.max(0, k)];
          if (!pt) { pa.fill(0); break; }
          const age = Math.min(1, (time - pt.t) / LIFE);
          const along = n > 1 ? k / (n - 1) : 0;
          const u = Math.max(age, along * 0.6);
          // tangent + camera-facing side vector
          _a.copy(t.pts[Math.max(0, k - 1)].p); _b.copy(t.pts[Math.min(n - 1, k + 1)].p);
          _tan.subVectors(_a, _b); if (_tan.lengthSq() < 1e-6) _tan.set(0, 1, 0);
          _toC.subVectors(camera.position, pt.p);
          _side.crossVectors(_tan, _toC).normalize();
          let w = (L.w0 + (L.w1 - L.w0) * u) * Math.min(1, cum[k] / 4);
          if (!t.alive) w *= 0.9;
          let ox = 0;
          if (L.wob) ox = Math.sin(pt.t * 9 + k * 0.45 + L.wob) * (0.35 + u * 1.4) * L.wob;
          if (elec && (L.wob || L.sharp > 2)) ox += (Math.random() - 0.5) * 0.5 * u;
          if (aur && !L.wob) ox += Math.sin(pt.t * 4 + k * 0.25) * 0.5 * u;
          const cx = pt.p.x + _side.x * ox, cy = pt.p.y + _side.y * ox, cz = pt.p.z + _side.z * ox;
          const j = i * 6;
          pa[j] = cx - _side.x * w; pa[j + 1] = cy - _side.y * w; pa[j + 2] = cz - _side.z * w;
          pa[j + 3] = cx + _side.x * w; pa[j + 4] = cy + _side.y * w; pa[j + 5] = cz + _side.z * w;
          ta[i * 2] = ta[i * 2 + 1] = i >= n || cum[k] < 1.4 ? 1 : u;
        }
        r.geo.attributes.position.needsUpdate = true; r.geo.attributes.aT.needsUpdate = true;
        r.mat.uniforms.uTime.value = time;
        r.mat.uniforms.uOp.value = L.op * show * (t.alive ? 1 : Math.max(0, n / MAXP));
      }
      // body glow pulses; fades once landed
      const gl = t.alive ? 1 : 0;
      t.glow.material.opacity = gl * (0.55 + 0.25 * Math.sin(time * 18 + n));
      t.glow.scale.setScalar(2.6 + Math.sin(time * 11) * 0.3);
      // sparks: shed from the head, drift back and fade
      if (t.sparks) {
        if (t.alive && n > 1) {
          const ns = t.st.kind === 'fire' ? 3 : 2;
          for (let s = 0; s < ns; s++) {
            const sp = t.sparks[t.sparkI++ % SPARKS];
            sp.p.copy(t.pts[0].p).add(_a.set((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8));
            sp.v.subVectors(t.pts[Math.min(3, n - 1)].p, t.pts[0].p).multiplyScalar(4 + Math.random() * 4).add(_a.set((Math.random() - 0.5) * 6, (Math.random() - 0.3) * 6, (Math.random() - 0.5) * 6));
            sp.life = 0.5 + Math.random() * 0.5;
          }
        }
        const arr = t.sparkPts.geometry.attributes.position.array;
        for (let s = 0; s < SPARKS; s++) {
          const sp = t.sparks[s];
          if (sp.life > 0) { sp.life -= dt; sp.p.addScaledVector(sp.v, dt); sp.v.multiplyScalar(0.94); }
          if (sp.life <= 0) sp.p.y = -9999;
          arr[s * 3] = sp.p.x; arr[s * 3 + 1] = sp.p.y; arr[s * 3 + 2] = sp.p.z;
        }
        t.sparkPts.geometry.attributes.position.needsUpdate = true;
        t.sparkPts.material.opacity = t.alive ? 1 : 0.5;
      }
    }
  }
  function clear() { for (const t of [...trails.values()]) dispose(t); }
  return { emit, update, clear, count: () => trails.size };
}
module.exports = { create, STYLES };
