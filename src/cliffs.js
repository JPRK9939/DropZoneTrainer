'use strict';
// =====================================================================
// Cliff ring around the map: a towering, rugged rock wall that closes the
// arena visually (the invisible walls at the edge still do the blocking).
// One merged heightfield mesh over the outer band, faceted (flat shaded)
// with layered noise, jittered vertices, ledges and colour by height/slope.
// Deterministic (no Math.random) so every player sees the same cliffs.
// =====================================================================
const THREE = require('three');
const Island = require('./island');

// small deterministic value noise
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, oct = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }

function build(scene, edge = 200) {
  const OUT = Island.EXT + 40, STEP = 5;                       // band from the edge out to OUT, 4 m cells
  const N = Math.round(OUT * 2 / STEP);
  const inner = edge - 6;
  const H = (x, z) => {
    // distance outside the play area (square, softly rounded corners), pushed out a little by noise so
    // the cliff foot never cuts into the playable ground
    // distance outside the island shore (irregular outline), pushed out a little by noise
    const sq = Math.hypot(x, z);
    const foot = Island.radiusAt(x, z) + 2 + fbm(x * 0.03 + 7, z * 0.03) * 6;
    const d = sq - foot;
    if (d <= 0) return -0.6;
    const peak = 62 + fbm(x * 0.012, z * 0.012 + 3) * 70;        // 62..130 m, varies along the ring
    // steep main face over ~14 m with two ledges, then a broken plateau
    let t = Math.min(1, d / 14);
    t = t * t * (3 - 2 * t);
    const ledge = Math.floor(t * 3 + fbm(x * 0.05, z * 0.05) * 0.8) / 3;
    t = t * 0.7 + ledge * 0.3;
    const rough = (fbm(x * 0.09, z * 0.09, 5) - 0.5) * 14 * Math.min(1, d / 5);
    const crag = Math.pow(fbm(x * 0.035 + 11, z * 0.035 - 4), 3) * 45 * Math.min(1, d / 20);   // occasional spires
    return Math.max(0.5, peak * t + rough + crag);
  };
  const pos = [], col = [];
  const cLow = new THREE.Color(0x4a3f38), cMid = new THREE.Color(0x6e6258), cHigh = new THREE.Color(0x8c8378), cDark = new THREE.Color(0x2b2522), cMoss = new THREE.Color(0x4d5a3a);
  const tmp = new THREE.Color();
  const P = (i, j) => {
    let x = -OUT + i * STEP, z = -OUT + j * STEP;
    // jitter grid points sideways so faces are not on a regular lattice
    x += (hash(i, j) - 0.5) * STEP * 0.8; z += (hash(j + 91, i) - 0.5) * STEP * 0.8;
    const y = H(x, z);
    // bulges / recesses that change with height: breaks the face into uneven ledges and overhang-like lumps
    if (y > 3) {
      const k = Math.min(1, (y - 3) / 12) * 5.5;
      x += (vnoise(x * 0.07 + y * 0.11, z * 0.07 - y * 0.05) - 0.5) * 2 * k;
      z += (vnoise(z * 0.07 - y * 0.09 + 40, x * 0.07 + y * 0.06) - 0.5) * 2 * k;
    }
    return [x, y + (y > 3 ? (vnoise(x * 0.2, z * 0.2) - 0.5) * 3 : 0), z];
  };
  const keep = (x, z) => Math.hypot(x, z) > Island.radiusAt(x, z) - 6;
  const grid = [];
  for (let i = 0; i <= N; i++) { grid.push([]); for (let j = 0; j <= N; j++) grid[i].push(P(i, j)); }
  const tri = (a, b, c) => {
    // face colour from height + steepness (dark cracks on steep faces, moss on low flats, pale tops)
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const up = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1);
    const h = (a[1] + b[1] + c[1]) / 3;
    const hn = Math.min(1, h / 110);
    tmp.copy(cLow).lerp(cMid, Math.min(1, hn * 1.6)).lerp(cHigh, Math.max(0, hn - 0.55) * 2);
    if (up < 0.35) tmp.lerp(cDark, (0.35 - up) * 1.6);
    if (up > 0.8 && h < 30) tmp.lerp(cMoss, 0.45);
    const n = hash(a[0] * 0.7, a[2] * 0.7) * 0.18 - 0.09;
    tmp.offsetHSL(0, 0, n);
    for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); col.push(tmp.r, tmp.g, tmp.b); }
  };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const a = grid[i][j], b = grid[i + 1][j], c = grid[i][j + 1], d = grid[i + 1][j + 1];
    if (!keep(a[0], a[2]) && !keep(d[0], d[2]) && !keep(b[0], b[2]) && !keep(c[0], c[2])) continue;
    if ((i + j) % 2) { tri(a, c, b); tri(b, c, d); } else { tri(a, c, d); tri(a, d, b); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.castShadow = false;
  scene.add(mesh);

  // loose boulders at the cliff foot (visual scree)
  const bGeo = new THREE.DodecahedronGeometry(1, 0);
  const bMat = new THREE.MeshLambertMaterial({ color: 0x5c524a, flatShading: true });
  const COUNT = 140, inst = new THREE.InstancedMesh(bGeo, bMat, COUNT);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let k = 0; k < COUNT; k++) {
    const ang = hash(k, 3) * Math.PI * 2, rr = Island.radius(ang) + 3 + hash(k, 9) * 7;
    const x = Math.cos(ang) * rr, z = Math.sin(ang) * rr;
    const s = 0.8 + hash(k, 5) * 3.2;
    p.set(x, Math.max(0, H(x, z) * 0.3) + s * 0.3, z);
    e.set(hash(k, 1) * 6, hash(k, 2) * 6, hash(k, 4) * 6); q.setFromEuler(e);
    sc.set(s * (0.8 + hash(k, 6) * 0.6), s * (0.6 + hash(k, 7) * 0.5), s * (0.8 + hash(k, 8) * 0.6));
    inst.setMatrixAt(k, m4.compose(p, q, sc));
  }
  inst.receiveShadow = true; scene.add(inst);
  return { mesh, height: H };
}
module.exports = { build };
