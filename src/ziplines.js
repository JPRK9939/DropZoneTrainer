'use strict';
// =====================================================================
// ZIPLINES
//   lift  — vertical cable on the outside of a building: E at the bottom rides up and drops
//           you on the roof; E on the roof edge rides back down.
//   tower — JUMP TOWER (one per named place): 70 m mast, E at the base rides to the top and
//           launches you into the sky to glide to another town (normal skydive controls).
// Data: world.ziplines = [{ kind, a: [x,y,z] (bottom of cable), b: [x,y,z] (top), exit: [x,y,z] }]
// =====================================================================
const THREE = require('three');
const Island = require('./island');

function build(ctx) {
  const { world, box, decor, M, GEO, halos, R, rand, scene, signTex } = ctx;
  const C = require('./colliders').create(world, ctx.invisible);
  world.ziplines = world.ziplines || [];
  const onLava = (x, z, pad = 3) => (world.lava || []).some(([lx, lz, lr]) => Math.hypot(x - lx, z - lz) < lr + pad);
  const free = (x, z, w, d, h = 4) => Island.inside(x, z, 16) && !onLava(x, z, 6) && !world.overlap(x - w / 2, 0.05, z - d / 2, x + w / 2, h, z + d / 2);
  const CABLE = new THREE.MeshLambertMaterial({ color: 0x2a2d33 });
  const STEEL = new THREE.MeshLambertMaterial({ color: 0x8c96a2, map: ctx.TX.metal });
  const YEL = new THREE.MeshLambertMaterial({ color: 0xd9a430, map: ctx.TX.metal });
  const BEACON = new THREE.MeshBasicMaterial({ color: 0xff3a3a });
  const RINGM = new THREE.MeshBasicMaterial({ color: 0x35e8ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const RING = new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2);
  const beacons = [];

  // ---- building lifts: about half of the 2-storey+ buildings (and some 1-storey roofs)
  let lifts = 0;
  for (const b of world.buildings || []) {
    if (b.top < 3.4 || R() > (b.floors >= 2 ? 0.65 : 0.25)) continue;
    // try the four sides; cable 0.9 m outside the wall, away from the door in the middle
    const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]].sort(() => R() - 0.5);
    for (const [sx, sz] of sides) {
      const off = (sx ? b.d : b.w) / 4 * (R() < 0.5 ? -1 : 1);
      const x = sx ? b.cx + sx * (b.w / 2 + 0.9) : b.cx + off, z = sz ? b.cz + sz * (b.d / 2 + 0.9) : b.cz + off;
      if (!Island.inside(x, z, 6) || world.overlap(x - 0.6, 0.1, z - 0.6, x + 0.6, b.top, z + 0.6)) continue;
      const top = b.top + 1.6;
      const ex = x - sx * 2.3, ez = z - sz * 2.3;            // inside the parapet on the roof
      world.ziplines.push({ kind: 'lift', a: [x, 0, z], b: [x, top, z], exit: [ex, b.top + 0.05, ez] });
      decor(GEO.box, CABLE, x, top / 2, z, 0, 0, 0, 0.06, top, 0.06);
      decor(GEO.box, STEEL, x - sx * 0.5, top, z - sz * 0.5, 0, 0, 0, sx ? 1.2 : 0.2, 0.2, sz ? 1.2 : 0.2);   // arm over the edge
      decor(GEO.box, YEL, x, 0.5, z, 0, 0, 0, 0.3, 1, 0.3);
      decor(RING, RINGM, x, 0.06, z);
      lifts++; break;
    }
  }

  // ---- jump towers: one per named place, on open ground near its centre
  let towers = 0;
  const H = 70;
  for (const L of world.locations || []) {
    let spot = null;
    for (let k = 0; k < 60 && !spot; k++) { const a = R() * Math.PI * 2, d = rand(0.15, 0.85) * L.r + 4; const x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d; if (free(x, z, 7, 7, H * 0.3)) spot = [x, z]; }
    if (!spot) continue;
    const [x, z] = spot;
    box(x, 0, z, 4.4, 0.5, 4.4, 0x6a727c, 'metal');
    decor(GEO.cyl6, STEEL, x, H / 2, z, 0, 0, 0, 0.45, H, 0.45); C.circle(x, z, 0.5, H, 0.5);
    for (let y = 8; y < H; y += 8) decor(GEO.box, YEL, x, y, z, 0, 0, 0, 1.6, 0.25, 0.25);          // rungs / brackets
    const cx = x + 1.1;                                                                       // the cable runs 1.1 m off the mast
    decor(GEO.box, CABLE, cx, H / 2 + 0.5, z, 0, 0, 0, 0.07, H - 1, 0.07);
    decor(GEO.box, STEEL, x + 0.6, H, z, 0, 0, 0, 1.6, 0.3, 0.3);
    const bm = new THREE.Mesh(GEO.blob, BEACON); bm.position.set(x, H + 1.4, z); bm.scale.setScalar(1.1); scene.add(bm); beacons.push(bm);
    halos.push([x, H + 1.4, z, 'red', 10], [cx, 1.5, z, 'cyan', 4]);
    decor(RING, RINGM, cx, 0.56, z, 0, 0, 0, 1.6, 1, 1.6);
    const sg = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: signTex('JUMP TOWER', '#ff3a3a'), transparent: true, side: THREE.DoubleSide }));
    sg.position.set(x, 4.2, z + 0.5); sg.scale.set(4, 1, 1); scene.add(sg);
    world.ziplines.push({ kind: 'tower', a: [cx, 0.5, z], b: [cx, H, z], exit: [cx, H + 1, z], place: L.name });
    towers++;
  }
  return { lifts, towers, update(T) { const k = 0.6 + 0.4 * Math.abs(Math.sin(T * 2.2)); for (const b of beacons) b.scale.setScalar(0.9 + k * 0.4); } };
}
module.exports = { build };
