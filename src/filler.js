'use strict';
// =====================================================================
// FILLER: doubles the built-up area. Fills the empty ground between towns with
// small settlements and lots of cover to fight around:
//   outposts (enterable buildings + sandbags + crates), cover yards (L-walls,
//   jersey barriers, container stacks), ruined blocks (broken walls, pillars,
//   rubble), rock outcrops — plus hundreds of single cover pieces.
// Everything is seeded, collidable, kept off lava and inside the island.
// =====================================================================
const THREE = require('three');
const Island = require('./island');

function build(ctx) {
  const { world, box, decor, M, GEO, R, rand, pick } = ctx;
  const C = require('./colliders').create(world, ctx.invisible);
  const loot = (x, y, z) => world.lootSpots.push([x, y + 0.02, z]);
  const onLava = (x, z, pad = 3) => (world.lava || []).some(([lx, lz, lr]) => Math.hypot(x - lx, z - lz) < lr + pad);
  const free = (x, z, w, d, h = 3) => Island.inside(x, z, 14) && !onLava(x, z, Math.max(w, d) / 2 + 3) && !world.overlap(x - w / 2, 0.05, z - d / 2, x + w / 2, h, z + d / 2);
  const ROCK = new THREE.MeshLambertMaterial({ color: 0x6b5d52, flatShading: true });
  const SAND = new THREE.MeshLambertMaterial({ color: 0x9a8a68, flatShading: true });
  const CON = [0x8a4a3a, 0x3a5a7a, 0x4a6a4a, 0x8a7a3a, 0x6a3a6a, 0x5a6670];
  const BLD = [0x8a8f96, 0x7d838a, 0x9a8f7e, 0x6f7a6a, 0xa39a8c];
  // one piece of cover rotated 0/90 degrees (AABB-friendly)
  const piece = (x, z, rot, kind) => {
    const sw = (w, d) => (rot ? [d, w] : [w, d]);
    if (kind === 'barrier') { const [w, d] = sw(3.6, 0.6); if (free(x, z, w + 1, d + 1)) { box(x, 0, z, w, 1.1, d, 0x9a968e, 'conc'); return true; } }
    else if (kind === 'lwall') { const [w, d] = sw(6, 0.5), [w2, d2] = sw(0.5, 4); if (free(x, z, 7, 7)) { box(x, 0, z, w, 1.5, d, 0x8a8780, 'conc'); box(x + (rot ? -1.75 : 2.75), 0, z + (rot ? 2.75 : 1.75), w2, 1.5, d2, 0x8a8780, 'conc'); return true; } }
    else if (kind === 'crates') { if (free(x, z, 3.4, 3.4)) { box(x, 0, z, 1.4, 1.4, 1.4, 0x7a6248, 'metal'); box(x + 1.5, 0, z + 0.2, 1.4, 1.4, 1.4, 0x7a6248, 'metal'); box(x + 0.7, 1.4, z + 0.1, 1.3, 1.3, 1.3, 0x7a6248, 'metal'); return true; } }
    else if (kind === 'container') { const [w, d] = sw(6.1, 2.5); if (free(x, z, w + 1, d + 1)) { box(x, 0, z, w, 2.6, d, pick(CON), 'metal'); if (R() < 0.4) box(x, 2.6, z, w, 2.6, d, pick(CON), 'metal'); return true; } }
    else if (kind === 'sandbag') { if (free(x, z, 5, 5)) { for (let k = 0; k < 7; k++) { const a = Math.PI * (0.15 + k * 0.12) + (rot ? Math.PI : 0), bx = x + Math.cos(a) * 2.2, bz = z + Math.sin(a) * 2.2; decor(GEO.blob, SAND, bx, 0.45, bz, 0, -a, 0, 0.9, 0.5, 0.55); C.add(bx, 0, bz, 1.2, 0.95, 1.2); } return true; } }
    else if (kind === 'pillar') { if (free(x, z, 2, 2)) { box(x, 0, z, 1.2, rand(2.5, 5), 1.2, 0x86827e, 'conc'); return true; } }
    else if (kind === 'rubble') { if (free(x, z, 4, 4)) { for (let k = 0; k < 4; k++) box(x + rand(-1.5, 1.5), 0, z + rand(-1.5, 1.5), rand(1, 2.2), rand(0.5, 1.4), rand(1, 2.2), 0x86827e, 'conc'); return true; } }
    else if (kind === 'rock') { if (free(x, z, 5, 5)) { const s = rand(1.4, 2.6); decor(GEO.blob, ROCK, x, s * 0.45, z, R(), R() * 6, R(), s * 1.3, s * 0.9, s * 1.1); C.circle(x, z, s * 1.2, s * 0.95); return true; } }
    else if (kind === 'car') { if (free(x, z, 5, 5) && ctx.car) { ctx.car(x, z, rot ? Math.PI / 2 : 0, R() < 0.5); return true; } }
    return false;
  };
  const KINDS = ['barrier', 'barrier', 'lwall', 'lwall', 'crates', 'crates', 'container', 'sandbag', 'pillar', 'rubble', 'rock', 'car'];

  // ---- settlements: 120 clusters spread over the whole island
  let made = 0;
  for (let tries = 0; tries < 1400 && made < 120; tries++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 330, cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    if (!free(cx, cz, 22, 22, 4)) continue;
    const type = R();
    if (type < 0.4) {            // outpost: buildings + cover around them
      const nb = 1 + Math.floor(R() * 2);
      for (let k = 0; k < nb; k++) { const bx = cx + (k ? rand(-9, 9) : 0), bz = cz + (k ? rand(-9, 9) : 0), w = rand(8, 12), d = rand(7, 10); if (free(bx, bz, w + 2, d + 2, 4)) { world.building(bx, bz, w, d, 3.6, 1 + (R() < 0.45 ? 1 : 0), pick(BLD)); loot(bx + w / 2 + 1.2, 0, bz); } }
      for (let k = 0; k < 6; k++) piece(cx + rand(-14, 14), cz + rand(-14, 14), R() < 0.5, pick(['sandbag', 'crates', 'barrier', 'lwall']));
    } else if (type < 0.65) {    // cover yard
      for (let k = 0; k < 9; k++) piece(cx + rand(-12, 12), cz + rand(-12, 12), R() < 0.5, pick(['lwall', 'barrier', 'container', 'container', 'crates']));
      loot(cx, 0, cz);
    } else if (type < 0.85) {    // ruined block: broken walls in a rough square
      const w = rand(12, 18);
      for (let k = 0; k < 4; k++) { const horiz = k < 2, off = (k % 2 ? 1 : -1) * w / 2; const segs = 3; for (let s2 = 0; s2 < segs; s2++) { if (R() < 0.3) continue; const t = (s2 + 0.5) / segs - 0.5, x = cx + (horiz ? t * w : off), z = cz + (horiz ? off : t * w), h = rand(1.4, 4.5); if (free(x, z, horiz ? w / segs : 0.6, horiz ? 0.6 : w / segs, h)) box(x, 0, z, horiz ? w / segs - 0.3 : 0.5, h, horiz ? 0.5 : w / segs - 0.3, 0x8a8780, 'conc'); } }
      piece(cx, cz, false, 'rubble'); piece(cx + rand(-4, 4), cz + rand(-4, 4), false, 'pillar'); loot(cx + 2, 0, cz + 2);
    } else {                     // rock outcrop
      for (let k = 0; k < 6; k++) piece(cx + rand(-9, 9), cz + rand(-9, 9), false, 'rock');
    }
    made++;
  }
  // ---- single cover pieces everywhere (so open ground always has something to hide behind)
  let singles = 0;
  for (let tries = 0; tries < 4000 && singles < 520; tries++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 335;
    if (piece(Math.cos(a) * r, Math.sin(a) * r, R() < 0.5, pick(KINDS))) singles++;
  }
  return { clusters: made, singles };
}
module.exports = { build };
