'use strict';
// =====================================================================
// Collider helpers: the physics world only knows axis-aligned boxes, so
// shapes that are round, tilted or curved get approximated here instead
// of one big bounding box (which blocks thin air) or nothing (walk-through).
// =====================================================================
const THREE = require('three');
const V3 = THREE.Vector3;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V3(), _one = new V3(1, 1, 1);

function create(world, invisible) {
  const add = (x, y0, z, w, h, d) => { if (w > 0.05 && h > 0.05 && d > 0.05) world.addBox(x, y0, z, w, h, d, 0, { material: invisible, cast: false }); };
  return {
    add,
    // round pillar / tank / trunk: plus-shape of three boxes hugging the circle
    circle(x, z, r, h, y0 = 0) {
      add(x, y0, z, r * 1.414, h, r * 1.414);
      add(x, y0, z, r * 1.9, h, r * 0.75);
      add(x, y0, z, r * 0.75, h, r * 1.9);
    },
    // a rotated box (decor(GEO.box/cyl, x,y,z, rx,ry,rz, sx,sy,sz) — centred) cut into n slices along its
    // longest axis; each slice becomes its own AABB so tilted slabs turn into a climbable staircase
    obb(x, y, z, rx, ry, rz, sx, sy, sz, n = 6, ground = 0.7) {
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one);
      const S = [sx, sy, sz], ax = S.indexOf(Math.max(sx, sy, sz));
      const c = new V3();
      for (let i = 0; i < n; i++) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) for (const t of [i / n - 0.5, (i + 1) / n - 0.5]) {
          const L = [0, 0, 0]; L[ax] = t * S[ax];
          const o = [0, 1, 2].filter((k) => k !== ax); L[o[0]] = a * S[o[0]]; L[o[1]] = b * S[o[1]];
          c.set(L[0], L[1], L[2]).applyMatrix4(_m);
          x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z);
        }
        // shrink a little (the AABB of a rotated slice is bigger than the slice itself)
        const sh = 0.82;
        const w = (x1 - x0) * sh, d = (z1 - z0) * sh;
        const bot = y0 < ground ? 0 : y0;
        add((x0 + x1) / 2, bot, (z0 + z1) / 2, w, y1 - bot, d);
      }
    },
    // half-torus arc (TorusGeometry(1, tube, .., .., PI) placed like decor): sample the curve, box per sample
    arc(x, y, z, rx, ry, rz, sx, sy, sz, tube, maxY = Infinity, steps = 18) {
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), new V3(sx, sy, sz));
      const c = new V3(), th = Math.max(0.6, tube * 2);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps * Math.PI;
        c.set(Math.cos(t), Math.sin(t), 0).applyMatrix4(_m);
        if (c.y > maxY) continue;
        const bot = c.y < th ? 0 : c.y - th / 2;
        add(c.x, bot, c.z, th, c.y + th / 2 - bot, th);
      }
    },
  };
}
module.exports = { create };
