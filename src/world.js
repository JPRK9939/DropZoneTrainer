'use strict';
const THREE = require('three');
const EPS = 1e-4;
const CELL = 8;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ray vs AABB (slab). returns {t, ax, sg} or null
function rayAABB(ox, oy, oz, dx, dy, dz, mn, mx, maxT) {
  let tmin = 0, tmax = maxT, ax = -1, sg = 0;
  if (Math.abs(dx) < 1e-9) { if (ox < mn.x || ox > mx.x) return null; }
  else {
    const inv = 1 / dx; let t1 = (mn.x - ox) * inv, t2 = (mx.x - ox) * inv, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; ax = 0; sg = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (Math.abs(dy) < 1e-9) { if (oy < mn.y || oy > mx.y) return null; }
  else {
    const inv = 1 / dy; let t1 = (mn.y - oy) * inv, t2 = (mx.y - oy) * inv, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; ax = 1; sg = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (Math.abs(dz) < 1e-9) { if (oz < mn.z || oz > mx.z) return null; }
  else {
    const inv = 1 / dz; let t1 = (mn.z - oz) * inv, t2 = (mx.z - oz) * inv, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; ax = 2; sg = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  return { t: tmin, ax, sg };
}

function scaleUV(geo, w, h, d) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const idx = f * 4 + i;
    uv.setXY(idx, uv.getX(idx) * dims[f][0] / 2, uv.getY(idx) * dims[f][1] / 2);
  }
  uv.needsUpdate = true;
}

class World {
  constructor(scene) {
    this.scene = scene;
    this.boxes = [];
    this.grid = new Map();
    this.stamp = 0;
    this.mats = new Map();
    this.spawns = [];
    this.lootSpots = [];
    this.half = 120;
    this._tex = null;
  }
  tex() {
    if (this._tex) return this._tex;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#e2e2e2'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 4; g.strokeRect(2, 2, 252, 252);
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = THREE.SRGBColorSpace;
    this._tex = t; return t;
  }
  mat(color) {
    if (!this.mats.has(color)) this.mats.set(color, new THREE.MeshLambertMaterial({ color, map: this.tex() }));
    return this.mats.get(color);
  }
  _cells(b, fn) {
    const x0 = Math.floor(b.min.x / CELL), x1 = Math.floor(b.max.x / CELL);
    const z0 = Math.floor(b.min.z / CELL), z1 = Math.floor(b.max.z / CELL);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) fn(x * 100003 + z);
  }
  addBox(cx, y0, cz, w, h, d, color, opts = {}) {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleUV(geo, w, h, d);
    const m = new THREE.Mesh(geo, opts.material || this.mat(color));
    m.position.set(cx, y0 + h / 2, cz);
    m.castShadow = opts.cast !== false; m.receiveShadow = true;
    this.scene.add(m);
    const b = { min: { x: cx - w / 2, y: y0, z: cz - d / 2 }, max: { x: cx + w / 2, y: y0 + h, z: cz + d / 2 }, mesh: m, s: 0, big: w * d > 4000 };
    this.boxes.push(b);
    if (!b.big) this._cells(b, k => { let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(b); });
    else (this.bigs || (this.bigs = [])).push(b);
    return b;
  }
  // merge all static boxes into one mesh per material (huge draw-call reduction)
  mergeStatic() {
    const groups = new Map();
    for (const b of this.boxes) {
      const m = b.mesh; if (!m || b.big) continue;
      const key = m.material.uuid + (m.castShadow ? 'c' : 'n');
      if (!groups.has(key)) groups.set(key, { mat: m.material, cast: m.castShadow, list: [] });
      groups.get(key).list.push(b);
    }
    for (const g of groups.values()) {
      let nv = 0, ni = 0;
      for (const b of g.list) { nv += b.mesh.geometry.attributes.position.count; ni += b.mesh.geometry.index.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
      const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      for (const b of g.list) {
        const geo = b.mesh.geometry, p = b.mesh.position;
        const P = geo.attributes.position.array, N = geo.attributes.normal.array, U = geo.attributes.uv.array, I = geo.index.array;
        const c = geo.attributes.position.count;
        for (let i = 0; i < c; i++) {
          pos[(vo + i) * 3] = P[i * 3] + p.x; pos[(vo + i) * 3 + 1] = P[i * 3 + 1] + p.y; pos[(vo + i) * 3 + 2] = P[i * 3 + 2] + p.z;
          nor[(vo + i) * 3] = N[i * 3]; nor[(vo + i) * 3 + 1] = N[i * 3 + 1]; nor[(vo + i) * 3 + 2] = N[i * 3 + 2];
          uv[(vo + i) * 2] = U[i * 2]; uv[(vo + i) * 2 + 1] = U[i * 2 + 1];
        }
        for (let i = 0; i < I.length; i++) idx[io + i] = I[i] + vo;
        vo += c; io += I.length;
        this.scene.remove(b.mesh); geo.dispose(); b.mesh = null;
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      merged.setIndex(new THREE.BufferAttribute(idx, 1));
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, g.mat);
      mesh.castShadow = g.cast; mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }
  removeBox(b) {
    const i = this.boxes.indexOf(b); if (i >= 0) this.boxes.splice(i, 1);
    this._cells(b, k => { const a = this.grid.get(k); if (a) { const j = a.indexOf(b); if (j >= 0) a.splice(j, 1); } });
    if (b.mesh) { this.scene.remove(b.mesh); b.mesh.geometry.dispose(); }
  }
  overlap(minx, miny, minz, maxx, maxy, maxz) {
    if (this.bigs) for (const b of this.bigs) {
      if (minx < b.max.x - EPS && maxx > b.min.x + EPS && miny < b.max.y - EPS && maxy > b.min.y + EPS && minz < b.max.z - EPS && maxz > b.min.z + EPS) return b;
    }
    const st = ++this.stamp;
    const x0 = Math.floor(minx / CELL), x1 = Math.floor(maxx / CELL), z0 = Math.floor(minz / CELL), z1 = Math.floor(maxz / CELL);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const a = this.grid.get(x * 100003 + z); if (!a) continue;
      for (let i = 0; i < a.length; i++) {
        const b = a[i]; if (b.s === st) continue; b.s = st;
        if (minx < b.max.x - EPS && maxx > b.min.x + EPS && miny < b.max.y - EPS && maxy > b.min.y + EPS && minz < b.max.z - EPS && maxz > b.min.z + EPS) return b;
      }
    }
    return null;
  }
  isFree(x, y, z, hw, h) { return !this.overlap(x - hw, y, z - hw, x + hw, y + h, z + hw); }
  // o, d: Vector3 (d normalized). returns {t, point, normal} or null
  raycast(o, d, maxT) {
    let best = maxT, hit = null;
    const test = (b) => {
      const r = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, b.min, b.max, best);
      if (r && r.t < best) { best = r.t; hit = r; hit.box = b; }
    };
    if (this.bigs) for (const b of this.bigs) test(b);
    // walk grid cells along the ray (2D DDA on x/z) — only boxes near the ray are tested
    const st = ++this.stamp;
    let cx = Math.floor(o.x / CELL), cz = Math.floor(o.z / CELL);
    const stepX = d.x > 0 ? 1 : -1, stepZ = d.z > 0 ? 1 : -1;
    const tdx = Math.abs(d.x) < 1e-9 ? Infinity : CELL / Math.abs(d.x);
    const tdz = Math.abs(d.z) < 1e-9 ? Infinity : CELL / Math.abs(d.z);
    let tmx = Math.abs(d.x) < 1e-9 ? Infinity : ((d.x > 0 ? (cx + 1) * CELL - o.x : o.x - cx * CELL) / Math.abs(d.x));
    let tmz = Math.abs(d.z) < 1e-9 ? Infinity : ((d.z > 0 ? (cz + 1) * CELL - o.z : o.z - cz * CELL) / Math.abs(d.z));
    let tCell = 0;
    for (let guard = 0; guard < 200; guard++) {
      const a = this.grid.get(cx * 100003 + cz);
      if (a) for (let i = 0; i < a.length; i++) { const b = a[i]; if (b.s !== st) { b.s = st; test(b); } }
      if (tCell > best) break;
      if (tmx < tmz) { tCell = tmx; tmx += tdx; cx += stepX; } else { tCell = tmz; tmz += tdz; cz += stepZ; }
      if (tCell > best) break;
    }
    if (!hit) return null;
    const n = new THREE.Vector3(); if (hit.ax >= 0) n.setComponent(hit.ax, hit.sg);
    return { t: best, normal: n, box: hit.box, point: new THREE.Vector3(o.x + d.x * best, o.y + d.y * best, o.z + d.z * best) };
  }
  groundY(x, z, fromY) {
    const r = this.raycast(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0), 600);
    return r ? fromY - r.t : 0;
  }
  _ov(b) { const p = b.pos; return this.overlap(p.x - b.hw, p.y, p.z - b.hw, p.x + b.hw, p.y + b.h, p.z + b.hw); }
  moveBody(b, dt) {
    b.onGround = false; b.wallN = null;
    const dist = Math.hypot(b.vel.x, b.vel.y, b.vel.z) * dt;
    const steps = Math.max(1, Math.ceil(dist / 0.2));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      this._axis(b, 'x', b.vel.x * sdt);
      this._axis(b, 'z', b.vel.z * sdt);
      this._axis(b, 'y', b.vel.y * sdt);
    }
  }
  _axis(b, ax, d) {
    if (d === 0) return;
    const p = b.pos;
    p[ax] += d;
    let hit = this._ov(b), guard = 0;
    while (hit && guard++ < 4) {
      if (ax === 'y') {
        if (d < 0) { p.y = hit.max.y; b.onGround = true; } else p.y = hit.min.y - b.h - 0.001;
        b.vel.y = 0;
      } else {
        const rise = hit.max.y - p.y;
        if (b.wasGround && rise > 0 && rise <= 0.55) {
          const oy = p.y; p.y = hit.max.y + 0.001;
          if (!this._ov(b)) { hit = null; break; }
          p.y = oy;
        }
        if (d > 0) p[ax] = hit.min[ax] - b.hw - 0.001; else p[ax] = hit.max[ax] + b.hw + 0.001;
        b.vel[ax] = 0;
        b.wallN = ax === 'x' ? { x: d > 0 ? -1 : 1, z: 0 } : { x: 0, z: d > 0 ? -1 : 1 };
      }
      hit = this._ov(b);
    }
  }

  // ---------------- map ----------------
  wallX(cx, y0, cz, len, h, t, color, op) {
    if (!op) { this.addBox(cx, y0, cz, len, h, t, color); return; }
    const side = (len - op.w) / 2;
    this.addBox(cx - len / 2 + side / 2, y0, cz, side, h, t, color);
    this.addBox(cx + len / 2 - side / 2, y0, cz, side, h, t, color);
    if (op.b > 0) this.addBox(cx, y0, cz, op.w, op.b, t, color);
    if (op.top < h) this.addBox(cx, y0 + op.top, cz, op.w, h - op.top, t, color);
  }
  wallZ(cx, y0, cz, len, h, t, color, op) {
    if (!op) { this.addBox(cx, y0, cz, t, h, len, color); return; }
    const side = (len - op.w) / 2;
    this.addBox(cx, y0, cz - len / 2 + side / 2, t, h, side, color);
    this.addBox(cx, y0, cz + len / 2 - side / 2, t, h, side, color);
    if (op.b > 0) this.addBox(cx, y0, cz, t, op.b, op.w, color);
    if (op.top < h) this.addBox(cx, y0 + op.top, cz, t, h - op.top, op.w, color);
  }
  building(cx, cz, w, d, h, floors, color) {
    const t = 0.4, roofC = 0x6f6760, stairC = 0x9d958a;
    const n = 10, stepH = h / n, stepD = 0.55, sw = 1.7;
    const sx1 = cx + w / 2 - t, sx0 = sx1 - sw, z0 = cz - d / 2 + t + 0.5, zEnd = z0 + n * stepD;
    const door = { w: 2.0, b: 0, top: 2.6 }, win = { w: 2.2, b: 1.0, top: 2.4 };
    for (let f = 0; f < floors; f++) {
      const y0 = f * h, wh = h - 0.3;
      const fy = f === 0 ? 0.02 : y0 + 0.02;
      this.lootSpots.push([cx - w / 4, fy, cz - d / 4], [cx - w / 4, fy, cz + d / 4], [cx + w / 4 - 0.5, fy, cz + d / 4], [cx, fy, cz]);
      if (f === floors - 1) this.lootSpots.push([cx - w / 4, floors * h + 0.02, cz], [cx + w / 4, floors * h + 0.02, cz + d / 4]);
      this.wallX(cx, y0, cz - d / 2 + t / 2, w, wh, t, color, f === 0 ? door : win);
      this.wallX(cx, y0, cz + d / 2 - t / 2, w, wh, t, color, f === 0 ? door : win);
      this.wallZ(cx - w / 2 + t / 2, y0, cz, d - 2 * t, wh, t, color, f === 0 ? door : win);
      this.wallZ(cx + w / 2 - t / 2, y0, cz, d - 2 * t, wh, t, color, f === 0 ? null : win);
      const sy = y0 + h - 0.3;
      if (f < floors - 1) {
        this.addBox((cx - w / 2 + sx0) / 2, sy, cz, sx0 - (cx - w / 2), 0.3, d, roofC);
        this.addBox((sx0 + cx + w / 2) / 2, sy, (zEnd + cz + d / 2) / 2, cx + w / 2 - sx0, 0.3, cz + d / 2 - zEnd, roofC);
        this.addBox((sx0 + cx + w / 2) / 2, sy, (cz - d / 2 + z0) / 2, cx + w / 2 - sx0, 0.3, z0 - (cz - d / 2), roofC);
        for (let i = 0; i < n; i++) this.addBox((sx0 + sx1) / 2, y0, z0 + i * stepD + stepD / 2, sw, (i + 1) * stepH, stepD, stairC);
      } else {
        this.addBox(cx, sy, cz, w, 0.3, d, roofC);
        const py = sy + 0.3, ph = 0.9;
        this.addBox(cx, py, cz - d / 2 + 0.15, w, ph, 0.3, color);
        this.addBox(cx, py, cz + d / 2 - 0.15, w, ph, 0.3, color);
        this.addBox(cx - w / 2 + 0.15, py, cz, 0.3, ph, d - 0.6, color);
        this.addBox(cx + w / 2 - 0.15, py, cz, 0.3, ph, d - 0.6, color);
      }
    }
  }
  tower(cx, cz, H) {
    const s = 6, col = 0x6d7682;
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.addBox(cx + px * (s / 2 - 0.3), 0, cz + pz * (s / 2 - 0.3), 0.6, H, 0.6, col);
    this.addBox(cx, H, cz, s, 0.4, s, col);
    this.lootSpots.push([cx - 1, H + 0.42, cz + 1], [cx + 1, H + 0.42, cz + 1]);
    const py = H + 0.4;
    this.addBox(cx, py, cz + s / 2 - 0.15, s, 1.0, 0.3, col);
    this.addBox(cx - s / 2 + 0.15, py, cz, 0.3, 1.0, s - 0.6, col);
    this.addBox(cx + s / 2 - 0.15, py, cz, 0.3, 1.0, s - 0.6, col);
    const top = H + 0.4, n = Math.ceil(top / 0.42), sh = top / n, sd = 0.6;
    for (let i = 0; i < n; i++) this.addBox(cx, 0, cz - s / 2 - (n - i) * sd + sd / 2, 1.8, (i + 1) * sh, sd, 0x9d958a);
  }
  plateau(cx, cz, w, d, h) {
    this.addBox(cx, 0, cz, w, h, d, 0x8a8172);
    this.lootSpots.push([cx - w / 4, h + 0.02, cz], [cx + w / 4, h + 0.02, cz]);
    const n = Math.ceil(h / 0.42), sh = h / n, sd = 0.6;
    for (let i = 0; i < n; i++) this.addBox(cx, 0, cz - d / 2 - (n - i) * sd + sd / 2, 3, (i + 1) * sh, sd, 0x9d958a);
  }
  scatter(R, n, gen) {
    const L = this.half - 10;
    let placed = 0, tries = 0;
    while (placed < n && tries < n * 40) {
      tries++;
      const o = gen(); const x = (R() * 2 - 1) * L, z = (R() * 2 - 1) * L;
      if (this.overlap(x - o.w / 2 - 1.6, 0.05, z - o.d / 2 - 1.6, x + o.w / 2 + 1.6, o.h * 2 + 3, z + o.d / 2 + 1.6)) continue;
      this.addBox(x, 0, z, o.w, o.h, o.d, o.color);
      if (o.stack) {
        if (o.small) this.addBox(x + (R() - 0.5) * 0.3, o.h, z + (R() - 0.5) * 0.3, o.w * 0.8, o.h * 0.8, o.d * 0.8, o.color);
        else this.addBox(x, o.h, z, o.w, o.h, o.d, o.color2 || o.color);
      }
      placed++;
    }
  }
  build() {
    const R = mulberry32(1337);
    const C = { ground: 0x7d8a68, conc: 0x8e9296, a: 0xc8bfae, b: 0xa9b6c2, c: 0xc4a88a, crate: 0xa8793f, rock: 0x8a8172 };
    const B = this.half;
    this.addBox(0, -1, 0, B * 2 + 40, 1, B * 2 + 40, C.ground, { cast: false });
    this.addBox(0, 0, -B - 1, 2 * B + 4, 16, 2, C.conc, { cast: false });
    this.addBox(0, 0, B + 1, 2 * B + 4, 16, 2, C.conc, { cast: false });
    this.addBox(-B - 1, 0, 0, 2, 16, 2 * B + 2, C.conc, { cast: false });
    this.addBox(B + 1, 0, 0, 2, 16, 2 * B + 2, C.conc, { cast: false });
    // big 2-floor buildings
    this.building(0, 0, 20, 14, 4.2, 2, C.a);
    this.building(-72, -75, 16, 14, 4.2, 2, C.b);
    this.building(75, 72, 16, 14, 4.2, 2, C.c);
    this.building(-80, 70, 16, 14, 4.2, 2, C.a);
    this.building(78, -74, 16, 14, 4.2, 2, C.b);
    // huts
    const huts = [[-46, -36], [50, -46], [-52, 44], [46, 36], [0, -70], [4, 74], [-88, 4], [88, -4], [-30, 92], [30, -96], [-100, -40], [100, 40], [-20, -40], [24, 40], [60, 0], [-60, 10]];
    huts.forEach(([x, z], i) => this.building(x, z, 9, 8, 3.6, 1, [C.a, C.b, C.c][i % 3]));
    // towers
    this.tower(34, -14, 9); this.tower(-32, 18, 9); this.tower(-12, 100, 7); this.tower(14, -84, 7); this.tower(-96, -96, 9); this.tower(100, 100, 9);
    // plateaus
    this.plateau(-94, -30, 14, 12, 3); this.plateau(97, 22, 12, 14, 3); this.plateau(-38, -100, 12, 10, 2.4); this.plateau(40, 100, 12, 10, 2.4);
    // scatter
    const contC = [0xb5523b, 0x3b6fb5, 0x4a9a5a, 0xc9a23a];
    this.scatter(R, 36, () => { const rot = R() < 0.5; return { w: rot ? 2.5 : 6.1, h: 2.6, d: rot ? 6.1 : 2.5, color: contC[Math.floor(R() * 4)], color2: contC[Math.floor(R() * 4)], stack: R() < 0.3 }; });
    this.scatter(R, 80, () => { const s = R() < 0.5 ? 1.2 : 1.5; return { w: s, h: s, d: s, color: C.crate, stack: R() < 0.35, small: true }; });
    this.scatter(R, 50, () => { const rot = R() < 0.5; return { w: rot ? 0.45 : 4, h: 1.15, d: rot ? 4 : 0.45, color: C.conc }; });
    this.scatter(R, 24, () => { const w = 2 + R() * 3, d = 2 + R() * 3; return { w, h: 1 + R() * 1.6, d, color: C.rock }; });
    // spawn points
    const L = B - 8;
    for (let i = 0; i < 2000 && this.spawns.length < 260; i++) {
      const x = (R() * 2 - 1) * L, z = (R() * 2 - 1) * L;
      if (this.isFree(x - 0.6, 0.02, z - 0.6, 1.2, 2.2) && this.isFree(x, 0.02, z, 0.9, 2.2)) this.spawns.push(new THREE.Vector3(x, 0.02, z));
    }
  }
}

World.rayAABB = rayAABB;
World.mulberry32 = mulberry32;
module.exports = World;
