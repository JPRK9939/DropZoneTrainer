'use strict';
// =====================================================================
// MAP: "Neon Ruins" — a fallen cyberpunk city
// Broken streets, collapsed towers, giant trees breaking through,
// vines, smoke, fires, dead mechs and flickering neon.
//
// Collision is still AABB boxes (world.addBox). Purely visual props go
// through decor() and are merged into a few meshes per material.
// Everything is deterministic (seeded) so host and clients match.
// =====================================================================
const THREE = require('three');
const V3 = THREE.Vector3;

// ---------------- procedural textures ----------------
function canvasTex(size, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(repeat, repeat);
  return t;
}
function speckle(g, n, size, rgba, R) { for (let i = 0; i < n; i++) { g.fillStyle = rgba(R()); g.fillRect(R() * size, R() * size, 1 + R() * 3, 1 + R() * 3); } }
function crack(g, size, R, w, a) {
  g.strokeStyle = 'rgba(0,0,0,' + a + ')'; g.lineWidth = w; g.beginPath();
  let x = R() * size, y = R() * size; g.moveTo(x, y);
  for (let i = 0; i < 8; i++) { x += (R() - 0.5) * 60; y += (R() - 0.5) * 60; g.lineTo(x, y); }
  g.stroke();
}
function makeTextures(R) {
  return {
    // cracked concrete with water stains
    conc: canvasTex(256, (g, s) => {
      g.fillStyle = '#c9c9c4'; g.fillRect(0, 0, s, s);
      speckle(g, 2500, s, (r) => `rgba(${r < 0.5 ? 0 : 255},${r < 0.5 ? 0 : 255},${r < 0.5 ? 0 : 255},${0.05 + r * 0.06})`, R);
      for (let i = 0; i < 5; i++) { const gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, 'rgba(30,25,20,0.25)'); gr.addColorStop(1, 'rgba(30,25,20,0)'); g.fillStyle = gr; g.fillRect(R() * s, 0, 8 + R() * 30, s); }
      for (let i = 0; i < 4; i++) crack(g, s, R, 1.5, 0.35);
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.strokeRect(1, 1, s - 2, s - 2);
    }, 0.5),
    // dark asphalt
    asphalt: canvasTex(512, (g, s) => {
      g.fillStyle = '#6d6c6a'; g.fillRect(0, 0, s, s);
      speckle(g, 9000, s, (r) => `rgba(${r < 0.5 ? 20 : 200},${r < 0.5 ? 20 : 200},${r < 0.5 ? 20 : 190},${0.08 + r * 0.08})`, R);
      for (let i = 0; i < 10; i++) crack(g, s, R, 2, 0.4);
      for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(40,60,30,${0.15 + R() * 0.2})`; g.beginPath(); g.arc(R() * s, R() * s, 10 + R() * 40, 0, 7); g.fill(); }
    }, 0.12),
    // rusty metal panels
    metal: canvasTex(256, (g, s) => {
      g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 64) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, s, 3); }
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${120 + R() * 60},${50 + R() * 30},20,${0.12 + R() * 0.2})`; g.fillRect(R() * s, R() * s, 2 + R() * 6, 10 + R() * 50); }
      speckle(g, 1500, s, (r) => `rgba(0,0,0,${0.05 + r * 0.1})`, R);
    }, 0.5),
    // building facade with dark windows, a few lit (cyberpunk at night-dusk)
    facade: canvasTex(256, (g, s) => {
      g.fillStyle = '#7a7d82'; g.fillRect(0, 0, s, s);
      for (let y = 8; y < s; y += 32) for (let x = 8; x < s; x += 32) {
        const r = R();
        g.fillStyle = r < 0.08 ? '#ffb46a' : r < 0.13 ? '#6fe8ff' : r < 0.16 ? '#ff5ad0' : `rgba(10,12,16,${0.75 + R() * 0.2})`;
        g.fillRect(x, y, 18, 20);
      }
      speckle(g, 1200, s, (r) => `rgba(0,0,0,${0.06 + r * 0.1})`, R);
      for (let i = 0; i < 3; i++) crack(g, s, R, 2, 0.4);
    }, 0.25),
    bark: canvasTex(128, (g, s) => {
      g.fillStyle = '#5a4636'; g.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 3) { g.fillStyle = `rgba(0,0,0,${0.1 + R() * 0.3})`; g.fillRect(x, 0, 1 + R() * 2, s); }
      for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(60,110,40,${R() * 0.35})`; g.fillRect(R() * s, R() * s, 6 + R() * 14, 4 + R() * 10); }
    }, 1),
    leaf: canvasTex(128, (g, s) => {
      g.fillStyle = '#4c7a46'; g.fillRect(0, 0, s, s);
      speckle(g, 1500, s, (r) => `rgba(${r < 0.5 ? 10 : 140},${r < 0.5 ? 40 : 190},${r < 0.5 ? 20 : 90},${0.2 + r * 0.3})`, R);
    }, 1),
  };
}

// neon sign texture with glowing text
function signTex(text, color, w = 512, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(5,5,10,0.9)'; g.fillRect(0, 0, w, h);
  g.strokeStyle = color; g.lineWidth = 5; g.shadowColor = color; g.shadowBlur = 24; g.strokeRect(10, 10, w - 20, h - 20);
  g.font = `bold ${Math.floor(h * 0.55)}px Bahnschrift, Segoe UI, Leelawadee UI, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowBlur = 30; g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 3);
  g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// ---------------- geometry merging for decor ----------------
function mergeInto(list) {
  let n = 0; for (const [geo] of list) n += geo.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0; const v = new V3(), nm = new THREE.Matrix3();
  for (const [geo, m] of list) {
    nm.getNormalMatrix(m);
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv;
    for (let i = 0; i < P.count; i++, o++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m); pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[o * 3] = v.x; nor[o * 3 + 1] = v.y; nor[o * 3 + 2] = v.z;
      if (U) { uv[o * 2] = U.getX(i); uv[o * 2 + 1] = U.getY(i); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

function build(world) {
  const R = world.constructor.mulberry32(20261123);
  const rand = (a, b) => a + R() * (b - a);
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  const scene = world.scene;
  const TX = makeTextures(R);
  const B = world.half;            // original city size (120); the map grows to WB after the city is built
  const WB = 200;

  // textured materials (box UVs are in metres/2, so texture.repeat sets the real tile size)
  const tmats = new Map();
  const tmat = (color, tex) => { const k = color + tex; if (!tmats.has(k)) tmats.set(k, new THREE.MeshLambertMaterial({ color, map: TX[tex] })); return tmats.get(k); };
  const box = (cx, y0, cz, w, h, d, color, tex = 'conc', opts = {}) => world.addBox(cx, y0, cz, w, h, d, color, { material: tmat(color, tex), cast: opts.cast });
  const invisible = process.env.DZT_COLVIS ? new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true }) : new THREE.MeshBasicMaterial({ visible: false });
  const C = require('./colliders').create(world, invisible);

  // decor buckets (merged at the end, one mesh per material)
  const decorList = new Map();
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  const decor = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    if (!decorList.has(mat)) decorList.set(mat, []);
    const g = geo.index ? geo.toNonIndexed() : geo;
    decorList.get(mat).push([g, new THREE.Matrix4().compose(new V3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), new V3(sx, sy, sz))]);
  };
  const GEO = {
    box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 10), cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
    blob: new THREE.IcosahedronGeometry(1, 1), cone: new THREE.ConeGeometry(1, 1, 7), plane: new THREE.PlaneGeometry(1, 1),
  };
  const M = {
    bark: new THREE.MeshLambertMaterial({ color: 0x8a7464, map: TX.bark }),
    leaf: new THREE.MeshLambertMaterial({ color: 0x5f8f55, map: TX.leaf, flatShading: true }),
    leafDark: new THREE.MeshLambertMaterial({ color: 0x3a5e3a, map: TX.leaf, flatShading: true }),
    vine: new THREE.MeshLambertMaterial({ color: 0x3f6b35 }),
    moss: new THREE.MeshLambertMaterial({ color: 0x34452a }),
    rust: new THREE.MeshLambertMaterial({ color: 0x7a4a32, map: TX.metal }),
    mech: new THREE.MeshLambertMaterial({ color: 0x5c6470, map: TX.metal }),
    mechDark: new THREE.MeshLambertMaterial({ color: 0x2a2e35 }),
    car: new THREE.MeshLambertMaterial({ color: 0x6a5a50, map: TX.metal }),
    glass: new THREE.MeshLambertMaterial({ color: 0x1b2730 }),
    rubble: new THREE.MeshLambertMaterial({ color: 0x8c8884, map: TX.conc, flatShading: true }),
    line: new THREE.MeshBasicMaterial({ color: 0xb8a64a }),
    neon: {
      pink: new THREE.MeshBasicMaterial({ color: 0xff3fb4 }), cyan: new THREE.MeshBasicMaterial({ color: 0x35e8ff }),
      purple: new THREE.MeshBasicMaterial({ color: 0xa45cff }), amber: new THREE.MeshBasicMaterial({ color: 0xffb43a }),
      red: new THREE.MeshBasicMaterial({ color: 0xff3a3a }),
    },
  };
  const NEONS = ['pink', 'cyan', 'purple', 'amber'];
  const halos = []; // [x,y,z,color,size]

  // ---------------- ground, roads, boundary ----------------
  const Island = require('./island');
  world.island = Island; world.lava = []; world.locations = [];
  world.addBox(0, -1, 0, Island.EXT * 2 + 120, 1, Island.EXT * 2 + 120, 0x8d8a86, { material: tmat(0x8d8a86, 'asphalt'), cast: false });
  // boundary: short wall segments just past the irregular shore (the cliffs sit on top of them visually)
  { const N = 260; for (let i = 0; i < N; i++) { const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2, r0 = Island.radius(a0) + 3, r1 = Island.radius(a1) + 3;
    const x0 = Math.cos(a0) * r0, z0 = Math.sin(a0) * r0, x1 = Math.cos(a1) * r1, z1 = Math.sin(a1) * r1;
    world.addBox((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.max(3, Math.abs(x1 - x0) + 2), 260, Math.max(3, Math.abs(z1 - z0) + 2), 0, { material: invisible, cast: false }); } }
  // avenues: dashed centre lines + sidewalks with curbs
  for (let t = -B + 4; t < B - 4; t += 6) { decor(GEO.box, M.line, 0, 0.012, t, 0, 0, 0, 0.18, 0.01, 2.6); decor(GEO.box, M.line, t, 0.012, 0, 0, 0, 0, 2.6, 0.01, 0.18); }
  for (const s of [-1, 1]) for (const [a0, a1] of [[-B + 2, -24], [24, B - 2]]) {
    box((a0 + a1) / 2, 0, s * 9.5, a1 - a0, 0.18, 2.4, 0x9a9690, 'conc', { cast: false });
    box(s * 9.5, 0, (a0 + a1) / 2, 2.4, 0.18, a1 - a0, 0x9a9690, 'conc', { cast: false });
  }
  // moss / overgrowth patches on the ground
  for (let i = 0; i < 70; i++) decor(GEO.blob, M.moss, rand(-B, B), -0.05, rand(-B, B), 0, rand(0, 6), 0, rand(1.5, 5), 0.12, rand(1.5, 5));

  // ---------------- buildings (lootable interiors) ----------------
  const BC = [0x8e8c88, 0x7d838a, 0x9a8e80, 0x6f7479];
  const bigB = [[-46, -44], [46, 44], [-48, 50], [50, -46]];
  bigB.forEach(([x, z], i) => world.building(x, z, 16, 14, 4.2, 2, BC[i % 4]));
  const huts = [[-26, -70], [28, 72], [-74, -20], [76, 24], [-80, 84], [84, -82], [-16, 40], [20, -38], [-100, -40], [100, 44], [8, -100], [-6, 100], [-62, 8], [64, -6]];
  huts.forEach(([x, z], i) => world.building(x, z, 9, 8, 3.6, 1, BC[(i + 1) % 4]));
  // re-skin building boxes with concrete texture (they were added with the default material)
  // vines hanging off roofs, neon strips along roof edges, signs on facades
  const allB = bigB.map(([x, z]) => [x, z, 16, 14, 8.4]).concat(huts.map(([x, z]) => [x, z, 9, 8, 3.6]));
  for (const [x, z, w, d, h] of allB) {
    const nc = pick(NEONS);
    for (const sd of [-1, 1]) {
      decor(GEO.box, M.neon[nc], x, h + 0.32, z + sd * (d / 2 + 0.05), 0, 0, 0, w, 0.06, 0.06);
      halos.push([x, h + 0.3, z + sd * (d / 2 + 0.3), nc, 3]);
    }
    for (let k = 0; k < 6; k++) {
      const side = Math.floor(R() * 4), len = rand(1.2, h * 0.8);
      const px = side < 2 ? x + rand(-w / 2 + 0.5, w / 2 - 0.5) : x + (side === 2 ? -1 : 1) * (w / 2 + 0.06);
      const pz = side < 2 ? z + (side === 0 ? -1 : 1) * (d / 2 + 0.06) : z + rand(-d / 2 + 0.5, d / 2 - 0.5);
      decor(GEO.box, M.vine, px, h - len / 2, pz, 0, 0, rand(-0.06, 0.06), 0.12, len, 0.12);
      decor(GEO.blob, M.leafDark, px, h - len, pz, 0, 0, 0, 0.35, 0.3, 0.35);
    }
  }

  // ---------------- giant trees breaking through the city ----------------
  const tree = (x, z, s) => {
    const H = 30 * s, r = 2.4 * s;
    // collider: trunk as two boxes, roots as low boxes
    C.circle(x, z, r, H * 0.8); C.circle(x, z, r * 1.6, 2.4 * s);
    decor(GEO.cyl, M.bark, x, H / 2, z, 0, 0, 0, r, H, r);
    decor(GEO.cone, M.bark, x, 2.2 * s, z, 0, 0, 0, r * 1.9, 4.5 * s, r * 1.9);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + rand(-0.3, 0.3), L = rand(5, 9) * s;
      decor(GEO.cyl6, M.bark, x + Math.cos(a) * L / 2, 0.45 * s, z + Math.sin(a) * L / 2, 0, -a, Math.PI / 2 - 0.12, 0.6 * s, L, 0.6 * s);
      world.addBox(x + Math.cos(a) * L * 0.55, 0, z + Math.sin(a) * L * 0.55, 1.1 * s, 0.6 * s, 1.1 * s, 0, { material: invisible, cast: false });
    }
    // branches + layered canopy
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + rand(0, 1), y = H * rand(0.6, 0.85), L = rand(8, 13) * s;
      decor(GEO.cyl6, M.bark, x + Math.cos(a) * L / 2, y + L * 0.2, z + Math.sin(a) * L / 2, 0, -a, Math.PI / 2 - 0.5, 0.55 * s, L, 0.55 * s);
      decor(GEO.blob, M.leaf, x + Math.cos(a) * L, y + L * 0.45, z + Math.sin(a) * L, rand(0, 3), rand(0, 3), 0, rand(5, 8) * s, rand(3, 4.5) * s, rand(5, 8) * s);
    }
    decor(GEO.blob, M.leafDark, x, H + 2 * s, z, 0, 0, 0, 12 * s, 6 * s, 12 * s);
    decor(GEO.blob, M.leaf, x + 4 * s, H + 5 * s, z - 3 * s, 0, 1, 0, 8 * s, 5 * s, 8 * s);
    // hanging vines from the canopy
    for (let i = 0; i < 22; i++) {
      const a = R() * Math.PI * 2, d = rand(4, 13) * s, len = rand(5, 16) * s;
      decor(GEO.box, M.vine, x + Math.cos(a) * d, H - len / 2 + 2 * s, z + Math.sin(a) * d, 0, 0, rand(-0.05, 0.05), 0.14, len, 0.14);
    }
    world.lootSpots.push([x + r * 1.6, 0.02, z], [x - r * 1.6, 0.02, z]);
  };
  tree(0, 0, 1.15); tree(-70, 64, 0.8); tree(68, -64, 0.8); tree(-86, -78, 0.65); tree(90, 88, 0.65);

  // ---------------- collapsed skyscrapers ----------------
  const tower = (x, z, w, d, H, ry) => {
    box(x, 0, z, w, H, d, 0x8a8f96, 'facade');
    // broken top: jagged chunks + exposed rebar
    for (let i = 0; i < 5; i++) box(x + rand(-w / 3, w / 3), H, z + rand(-d / 3, d / 3), rand(2, w / 2), rand(1, 5), rand(2, d / 2), 0x8a8f96, 'facade');
    for (let i = 0; i < 10; i++) decor(GEO.box, M.rust, x + rand(-w / 2, w / 2), H + rand(1, 4), z + rand(-d / 2, d / 2), rand(-0.4, 0.4), 0, rand(-0.4, 0.4), 0.08, rand(2, 5), 0.08);
    // vertical neon sign strip
    const nc = pick(NEONS);
    decor(GEO.box, M.neon[nc], x + w / 2 + 0.1, H * 0.45, z, 0, 0, 0, 0.12, H * 0.5, 0.5);
    halos.push([x + w / 2 + 0.6, H * 0.45, z, nc, 6]);
    // rubble pile at the base
    for (let i = 0; i < 8; i++) box(x + rand(-w, w), 0, z + (d / 2 + rand(1, 5)) * (R() < 0.5 ? -1 : 1), rand(1.2, 3), rand(0.5, 1.6), rand(1.2, 3), 0x86827e, 'conc');
    // vines climbing the facade
    for (let i = 0; i < 10; i++) { const len = rand(6, H * 0.7); decor(GEO.box, M.vine, x + rand(-w / 2, w / 2), len / 2, z - d / 2 - 0.08, 0, 0, rand(-0.04, 0.04), 0.18, len, 0.12); }
  };
  tower(-100, -6, 12, 14, 46, 0); tower(102, 2, 12, 12, 38, 0); tower(-20, -104, 16, 10, 52, 0); tower(18, 104, 14, 10, 42, 0);
  // a fallen tower section lying across a street (ramp-like rubble + slab)
  decor(GEO.box, tmat(0x8a8f96, 'facade'), 30, 3.2, 30, 0, 0.7, 0.18, 26, 5, 9);
  C.obb(30, 3.2, 30, 0, 0.7, 0.18, 26, 5, 9, 8);
  for (let i = 0; i < 6; i++) box(30 + Math.cos(0.7) * (i - 2.5) * 4, 0, 30 - Math.sin(0.7) * (i - 2.5) * 4, 4, 1 + i * 0.5, 5, 0x8a8f96, 'facade');
  world.lootSpots.push([30, 4.2, 30]);

  // ---------------- dead mechs ----------------
  const mech = (x, z, ry, pose) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const at = (lx, lz) => [x + lx * c - lz * s, z + lx * s + lz * c];
    // collider approximations
    const [tx, tz] = at(0, 0);
    if (pose === 'kneel') {
      decor(GEO.box, M.mech, tx, 5, tz, 0.25, ry, 0.1, 4.4, 3.6, 3);                    // torso
      C.obb(tx, 5, tz, 0.25, ry, 0.1, 4.4, 3.6, 3, 2, 99); C.circle(tx, tz, 2.2, 3.4);
      decor(GEO.box, M.mechDark, tx, 7.3, tz, 0.4, ry, 0, 1.8, 1.4, 1.8);                // head
      const [ex, ez] = at(0, -1.0); decor(GEO.box, M.neon.red, ex, 7.4, ez, 0.4, ry, 0, 1.2, 0.18, 0.1); halos.push([ex, 7.4, ez, 'red', 2.5]);
      for (const sd of [-1, 1]) {
        const [ax, az] = at(sd * 3, 0.5); decor(GEO.box, M.mech, ax, 3.4, az, 0.6, ry, sd * 0.3, 1.2, 4.5, 1.2); C.obb(ax, 3.4, az, 0.6, ry, sd * 0.3, 1.2, 4.5, 1.2, 3);   // hanging arms
        const [lx, lz] = at(sd * 1.6, 1.5); decor(GEO.box, M.mech, lx, 1.3, lz, 1.2, ry, 0, 1.4, 3.5, 1.4);       // folded legs
      }
      const [gx, gz] = at(3.5, -3); decor(GEO.box, M.mechDark, gx, 0.6, gz, 0, ry + 0.4, 0, 1.0, 1.0, 7);     // dropped cannon
      world.addBox(gx, 0, gz, 2.5, 1.1, 2.5, 0, { material: invisible, cast: false });
    } else {
      decor(GEO.box, M.mech, tx, 1.5, tz, 0, ry, Math.PI / 2 - 0.15, 3.2, 4.6, 3);        // torso on its side
      C.obb(tx, 1.5, tz, 0, ry, Math.PI / 2 - 0.15, 3.2, 4.6, 3, 3);
      const [hx, hz] = at(-4, 0); decor(GEO.box, M.mechDark, hx, 1.0, hz, 0.2, ry, 0.3, 1.8, 1.6, 1.8);
      const [ex, ez] = at(-4.9, 0); decor(GEO.box, M.neon.red, ex, 1.0, ez, 0, ry, 0.3, 0.1, 0.18, 1.1);
      for (const sd of [-1, 1]) { const [lx, lz] = at(4, sd * 1.4); decor(GEO.box, M.mech, lx, 0.8, lz, 0, ry + sd * 0.4, Math.PI / 2, 1.4, 5.5, 1.4); }
      const [ax, az] = at(-1, 3.5); decor(GEO.box, M.mech, ax, 0.6, az, 0, ry + 1.2, Math.PI / 2, 1.1, 5, 1.1);
      for (const sd of [-1, 1]) { const [cx2, cz2] = at(4, sd * 1.4); world.addBox(cx2, 0, cz2, 3, 1.5, 3, 0, { material: invisible, cast: false }); }
    }
    // cables + scrap
    for (let i = 0; i < 6; i++) decor(GEO.cyl6, M.mechDark, tx + rand(-4, 4), 0.15, tz + rand(-4, 4), Math.PI / 2, rand(0, 6), 0, 0.12, rand(2, 5), 0.12);
    world.lootSpots.push([tx + 4, 0.02, tz + 4]);
    return [tx, tz];
  };
  const wrecks = [mech(-30, 24, 0.6, 'kneel'), mech(34, -26, 2.2, 'lying'), mech(-60, -96, 1.2, 'lying'), mech(70, 96 - 30, -0.8, 'kneel')];

  // small robot wrecks (human sized) and wrecked cars in the streets
  for (let i = 0; i < 26; i++) {
    const x = rand(-B + 8, B - 8), z = rand(-B + 8, B - 8);
    if (world.overlap(x - 1, 0.05, z - 1, x + 1, 2, z + 1)) continue;
    const ry = rand(0, 6);
    decor(GEO.box, M.mech, x, 0.25, z, 0, ry, Math.PI / 2, 0.45, 0.6, 0.3);
    decor(GEO.box, M.mechDark, x + Math.cos(ry) * 0.6, 0.15, z + Math.sin(ry) * 0.6, 0.3, ry, 0, 0.22, 0.22, 0.24);
    decor(GEO.box, M.mech, x - Math.cos(ry) * 0.7, 0.1, z - Math.sin(ry) * 0.7, 0, ry + 0.5, Math.PI / 2, 0.15, 0.8, 0.15);
  }
  const car = (x, z, ry, burnt) => {
    const rot = Math.abs(Math.sin(ry)) > 0.7;
    world.addBox(x, 0, z, rot ? 2 : 4.3, 1.3, rot ? 4.3 : 2, 0, { material: invisible, cast: false });
    decor(GEO.box, burnt ? M.rust : M.car, x, 0.6, z, 0, ry, 0, 4.2, 0.8, 1.9);
    decor(GEO.box, M.glass, x, 1.25, z, 0, ry, 0, 2.3, 0.6, 1.7);
    for (const [ox, oz] of [[1.3, 0.95], [-1.3, 0.95], [1.3, -0.95], [-1.3, -0.95]]) decor(GEO.cyl, M.mechDark, x + ox * Math.cos(ry) - oz * Math.sin(ry), 0.32, z + ox * Math.sin(ry) + oz * Math.cos(ry), Math.PI / 2, -ry, 0, 0.32, 0.25, 0.32);
  };
  for (let i = 0; i < 22; i++) {
    const onX = R() < 0.5, t = rand(-B + 12, B - 12), off = rand(-6, 6);
    const x = onX ? t : off, z = onX ? off : t;
    if (Math.hypot(x, z) < 26 || world.overlap(x - 2.5, 0.05, z - 2.5, x + 2.5, 2, z + 2.5)) continue;
    car(x, z, (onX ? 0 : Math.PI / 2) + rand(-0.5, 0.5), R() < 0.4);
  }

  // ---------------- cover: barricades, containers, crates ----------------
  const contC = [0x8a4a3a, 0x3a5a7a, 0x4a6a4a, 0x8a7a3a];
  world.scatter(R, 26, () => { const rot = R() < 0.5; return { w: rot ? 2.5 : 6.1, h: 2.6, d: rot ? 6.1 : 2.5, color: pick(contC), color2: pick(contC), stack: R() < 0.3 }; });
  world.scatter(R, 60, () => { const s = R() < 0.5 ? 1.2 : 1.5; return { w: s, h: s, d: s, color: 0x7a6248, stack: R() < 0.3, small: true }; });
  world.scatter(R, 46, () => { const rot = R() < 0.5; return { w: rot ? 0.5 : 4, h: 1.15, d: rot ? 4 : 0.5, color: 0x8e8c88 }; });
  world.scatter(R, 30, () => { const w = 2 + R() * 3, d = 2 + R() * 3; return { w, h: 0.6 + R() * 1.4, d, color: 0x86827e }; });
  // sniper perches (scaffold towers)
  world.tower(36, -12, 9); world.tower(-34, 16, 9); world.tower(-10, 76, 7); world.tower(12, -78, 7);

  // ---------------- street lamps with neon heads ----------------
  for (let t = -B + 16; t < B - 10; t += 26) for (const sd of [-1, 1]) {
    if (Math.abs(t) < 26) continue;
    const nc = pick(['cyan', 'pink']);
    for (const [x, z] of [[sd * 10.6, t], [t, sd * 10.6]]) {
      world.addBox(x, 0, z, 0.3, 6, 0.3, 0, { material: invisible, cast: false });
      decor(GEO.cyl6, M.mechDark, x, 3, z, 0, 0, 0, 0.12, 6, 0.12);
      decor(GEO.box, M.neon[nc], x, 6.05, z, 0, 0, 0, 0.9, 0.12, 0.25);
      halos.push([x, 6, z, nc, 3.5]);
    }
  }

  // ---------------- neon signs on facades ----------------
  const words = ['NEON', 'RAMEN', 'OPEN 24H', 'ร้านซ่อมหุ่น', 'BAR', 'ネオン', 'CYBER', 'NO HOPE', 'ไฟฟ้า', 'HOTEL', 'ARCADE', 'ยินดีต้อนรับ'];
  const signCols = ['#ff3fb4', '#35e8ff', '#a45cff', '#ffb43a', '#4dff9a'];
  const signs = [];
  bigB.concat(huts.slice(0, 8)).forEach(([x, z], i) => {
    const big = i < bigB.length, w = big ? 16 : 9, d = big ? 14 : 8, h = big ? 6.2 : 2.9;
    const col = signCols[i % signCols.length];
    const tex = signTex(words[i % words.length], col);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    const m = new THREE.Mesh(GEO.plane, mat);
    const side = i % 2 === 0 ? -1 : 1;
    m.position.set(x + rand(-w / 5, w / 5), h, z + side * (d / 2 + 0.06));
    m.rotation.y = side < 0 ? Math.PI : 0;
    m.scale.set(big ? 5 : 3.6, big ? 1.25 : 0.9, 1);
    scene.add(m);
    signs.push({ m, flick: R() < 0.35, ph: R() * 10 });
    halos.push([m.position.x, m.position.y, m.position.z + side * 0.3, null, big ? 7 : 5, col]);
  });

  // ---------------- outer zones (map grows to WB) ----------------
  world.half = WB;
  const extraFires = [], extraSmoke = [];
  const zoneFx = require('./zones').build({ world, box, decor, tmat, M, GEO, halos, R, rand, pick, tree, mech, car, signTex, scene, signs, TX, invisible, fires: extraFires, smokes: extraSmoke });
  // culture districts (Neo-Kyoto, Siam Town) + extra city blocks and forest
  require('./quarters').build({ world, box, decor, tmat, M, GEO, halos, R, rand, pick, tree, signTex, scene, signs, TX, invisible });
  // the frontier: lava foundry, cinder fields, skyhook, moss spires, glass gardens, crystal field, vine towers, terminal, monorail, shore ruins
  const frontierFx = require('./frontier').build({ world, box, decor, tmat, M, GEO, halos, R, rand, pick, tree, signTex, scene, signs, TX, invisible, smokes: extraSmoke });
  world.half = Island.EXT;
  // named places of the original map (labels on the big map, ring end points)
  world.locations.push(
    { name: 'NEON CITY', x: 0, z: 0, r: 70 }, { name: 'ARCOLOGY', x: 0, z: -165, r: 32 }, { name: 'ALIEN CRATER', x: 165, z: 0, r: 30 },
    { name: 'JUNGLE RUINS', x: -165, z: 0, r: 34 }, { name: 'DEAD PORT', x: 0, z: 168, r: 34 }, { name: 'NEON MARKET', x: 150, z: -150, r: 28 },
    { name: 'BROKEN STADIUM', x: -150, z: -150, r: 30 }, { name: 'POWER PLANT', x: 152, z: 140, r: 30 }, { name: 'SCRAP YARD', x: -150, z: 150, r: 28 },
    { name: 'NEO-KYOTO', x: 84, z: -172, r: 30 }, { name: 'SIAM TOWN', x: 160, z: 76, r: 32 });
  // twice the built-up area: settlements + cover everywhere, then ziplines (building lifts + jump towers)
  const fill = require('./filler').build({ world, box, decor, M, GEO, R, rand, pick, car, invisible, TX });
  const zipFx = require('./ziplines').build({ world, box, decor, M, GEO, halos, R, rand, scene, signTex, invisible, TX });
  console.log('MAPGEN clusters=' + fill.clusters + ' cover=' + fill.singles + ' lifts=' + zipFx.lifts + ' towers=' + zipFx.towers + ' buildings=' + (world.buildings || []).length + ' boxes=' + world.boxes.length);
  // towering rock cliffs ring the whole arena (visual edge of the world)
  require('./cliffs').build(scene, WB);

  // re-skin every box still using the old checker texture: containers/towers = metal, the rest = concrete
  const checker = world.tex(), metalCols = new Set([...contC, 0x6d7682]);
  for (const b of world.boxes) if (b.mesh && b.mesh.material.map === checker) { const c = b.mesh.material.color.getHex(); b.mesh.material = tmat(c === 0x6d7682 ? 0x7a6a60 : c, metalCols.has(c) ? 'metal' : 'conc'); }
  // ---------------- merge decor ----------------
  for (const [mat, list] of decorList) {
    const mesh = new THREE.Mesh(mergeInto(list), mat);
    mesh.castShadow = !(mat instanceof THREE.MeshBasicMaterial); mesh.receiveShadow = true;
    scene.add(mesh);
  }
  // glow halos: additive soft sprites as one Points object per colour
  const dot = softDot();
  const haloCols = { pink: 0xff3fb4, cyan: 0x35e8ff, purple: 0xa45cff, amber: 0xffb43a, red: 0xff3a3a };
  const byCol = new Map();
  for (const h of halos) { const c = h[3] ? haloCols[h[3]] : new THREE.Color(h[5]).getHex(); if (!byCol.has(c)) byCol.set(c, []); byCol.get(c).push(h); }
  for (const [c, list] of byCol) {
    const pos = new Float32Array(list.length * 3); list.forEach((h, i) => { pos[i * 3] = h[0]; pos[i * 3 + 1] = h[1]; pos[i * 3 + 2] = h[2]; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: c, size: 5, map: dot, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
    scene.add(pts);
  }
  // a few real coloured lights near the centre (kept low for performance)
  const lights = [];
  for (const [x, y, z, c] of [[-14, 5, -14, 0xff3fb4], [14, 5, 14, 0x35e8ff], [-14, 5, 14, 0xa45cff], [14, 5, -14, 0xffb43a]]) {
    const L = new THREE.PointLight(c, 30, 30, 1.6); L.position.set(x, y, z); scene.add(L); lights.push(L);
  }

  // ---------------- fire, smoke, embers, ash ----------------
  const fireSpots = [];
  wrecks.forEach(([x, z]) => fireSpots.push([x + 1.5, 0.3, z + 1.5]));
  fireSpots.push(...extraFires); world.fireSpots = fireSpots;
  for (let i = 0; i < 6; i++) { const x = rand(-B + 10, B - 10), z = rand(-B + 10, B - 10); if (!world.overlap(x - 0.5, 0.05, z - 0.5, x + 0.5, 1.2, z + 0.5)) { box(x, 0, z, 0.8, 1.0, 0.8, 0x5a3a2a, 'metal'); fireSpots.push([x, 1.0, z]); } }
  const fireLights = [];
  fireSpots.slice(0, 3).forEach(([x, y, z]) => { const L = new THREE.PointLight(0xff7a2a, 25, 18, 1.8); L.position.set(x, y + 1.5, z); scene.add(L); fireLights.push(L); });
  const PF = 34, firePts = new Float32Array(fireSpots.length * PF * 3), fireSeed = [];
  for (let i = 0; i < fireSpots.length * PF; i++) fireSeed.push([R(), R(), R()]);
  const fireGeo = new THREE.BufferGeometry(); fireGeo.setAttribute('position', new THREE.BufferAttribute(firePts, 3));
  const fire = new THREE.Points(fireGeo, new THREE.PointsMaterial({ color: 0xff8a30, size: 1.3, map: dot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); fire.frustumCulled = false; scene.add(fire);
  const smokeSrc = fireSpots.concat([[-100, 46, -6], [-20, 52, -104], [18, 42, 104]], extraSmoke);
  const PS = 26, smokePts = new Float32Array(smokeSrc.length * PS * 3), smokeSeed = [];
  for (let i = 0; i < smokeSrc.length * PS; i++) smokeSeed.push([R(), R(), R()]);
  const smokeGeo = new THREE.BufferGeometry(); smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePts, 3));
  const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({ color: 0x2c2522, size: 9, map: dot, transparent: true, opacity: 0.42, depthWrite: false })); smoke.frustumCulled = false; scene.add(smoke);
  const NA = 380, ashPts = new Float32Array(NA * 3), ashSeed = [];
  for (let i = 0; i < NA; i++) ashSeed.push([R() * 60 - 30, R() * 30, R() * 60 - 30, R()]);
  const ashGeo = new THREE.BufferGeometry(); ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPts, 3));
  const ash = new THREE.Points(ashGeo, new THREE.PointsMaterial({ color: 0xd8a080, size: 0.12, transparent: true, opacity: 0.7, depthWrite: false })); ash.frustumCulled = false; scene.add(ash);

  // ---------------- spawn points ----------------
  const L = world.half - 8;
  const onLava = (x, z) => world.lava.some(([lx, lz, lr]) => Math.hypot(x - lx, z - lz) < lr + 1.5);
  for (let i = 0; i < 12000 && world.spawns.length < 700; i++) {
    const x = (R() * 2 - 1) * L, z = (R() * 2 - 1) * L;
    if (!Island.inside(x, z, 12) || onLava(x, z)) continue;
    if (world.isFree(x - 0.6, 0.02, z - 0.6, 1.2, 2.2) && world.isFree(x, 0.02, z, 0.9, 2.2)) world.spawns.push(new V3(x, 0.02, z));
  }

  // ---------------- per-frame animation ----------------
  let T = 0;
  return {
    update(dt, cam) {
      T += dt;
      zoneFx.update(T); frontierFx.update(T); zipFx.update(T);
      const F = fireGeo.attributes.position;
      for (let s = 0; s < fireSpots.length; s++) {
        const [x, y, z] = fireSpots[s];
        for (let k = 0; k < PF; k++) {
          const i = s * PF + k, sd = fireSeed[i];
          const life = (T * (0.9 + sd[0] * 0.8) + sd[1]) % 1;
          F.setXYZ(i, x + (sd[2] - 0.5) * 1.1 * (1 - life), y + life * 2.4, z + (sd[0] - 0.5) * 1.1 * (1 - life));
        }
      }
      F.needsUpdate = true;
      fire.material.size = 1.2 + Math.sin(T * 17) * 0.15;
      fireLights.forEach((Lt, i) => { Lt.intensity = 22 + Math.sin(T * 13 + i) * 5 + Math.sin(T * 29 + i * 2) * 3; });
      const S = smokeGeo.attributes.position;
      for (let s = 0; s < smokeSrc.length; s++) {
        const [x, y, z] = smokeSrc[s];
        for (let k = 0; k < PS; k++) {
          const i = s * PS + k, sd = smokeSeed[i];
          const life = (T * 0.05 * (0.7 + sd[0] * 0.6) + sd[1]) % 1;
          S.setXYZ(i, x + (sd[2] - 0.5) * 3 + life * 9, y + 1 + life * 38, z + (sd[0] - 0.5) * 3 + life * 4);
        }
      }
      S.needsUpdate = true;
      const A = ashGeo.attributes.position;
      for (let i = 0; i < NA; i++) {
        const sd = ashSeed[i];
        const y = ((sd[1] - T * (0.6 + sd[3] * 0.8)) % 30 + 30) % 30;
        A.setXYZ(i, cam.x + sd[0] + Math.sin(T * 0.7 + i) * 0.6, cam.y - 6 + y, cam.z + sd[2] + Math.cos(T * 0.5 + i) * 0.6);
      }
      A.needsUpdate = true;
      for (const sg of signs) if (sg.flick) { const v = Math.sin(T * 23 + sg.ph) + Math.sin(T * 7.3 + sg.ph * 2); sg.m.visible = v > -1.6; }
    },
  };
}

module.exports = { build };
