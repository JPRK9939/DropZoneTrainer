'use strict';
// =====================================================================
// FRONTIER: the outer ring of the island (beyond the old 400 m city)
//   S  MAGMA FOUNDRY  — white/blue industrial hall on stilts over a lava lake, yellow pipes, catwalks
//   SW CINDER FIELDS  — lava rivers, basalt, a shattered reactor orb with a glowing core
//   E  SKYHOOK        — space-elevator tether with ring platforms + landing pad
//   E  MOSS SPIRES    — jagged rock spires with lime moss caps, rope bridges
//   NW GLASS GARDENS  — triangulated lawns, white pavilions, cherry trees, a glass dome
//   N  CRYSTAL FIELD  — frozen ground with giant blue crystals bursting from a crater
//   NW VINE TOWERS    — cracked skyscrapers strangled by giant vines
//   NE OLD TERMINAL   — vine-choked transit terminal
//   + elevated monorail looping the island (with a train) and vine-wrapped ruins along the shore
// Lava hurts (world.lava). Every place registers a name in world.locations (map + ring).
// =====================================================================
const THREE = require('three');
const Island = require('./island');

function lavaTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#ff7a10'; g.fillRect(0, 0, 256, 256);
  // dark crust plates with glowing cracks between them
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x = r() * 256, y = r() * 256, rad = 10 + r() * 26;
    g.fillStyle = `rgba(${40 + r() * 40},${14 + r() * 20},8,${0.75 + r() * 0.2})`;
    g.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, rr = rad * (0.6 + r() * 0.5); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill();
  }
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 180); grd.addColorStop(0, 'rgba(255,230,120,0.35)'); grd.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function build(ctx) {
  const { world, box, decor, M, GEO, halos, R, rand, pick, tree, signTex, scene } = ctx;
  const C = require('./colliders').create(world, ctx.invisible);
  const loot = (x, y, z) => world.lootSpots.push([x, y + 0.02, z]);
  const free = (x, z, w, d, h = 3) => Island.inside(x, z, 10) && !world.overlap(x - w / 2, 0.05, z - d / 2, x + w / 2, h, z + d / 2);
  const place = (name, x, z, r) => world.locations.push({ name, x, z, r });
  const sign = (text, color, x, y, z, ry, w, h) => {
    const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: signTex(text, color), transparent: true, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.y = ry; m.scale.set(w, h, 1); scene.add(m); ctx.signs.push({ m, flick: R() < 0.2, ph: R() * 10 });
    halos.push([x, y, z, null, Math.max(w, h) * 1.2, color]);
  };
  const L = (c, extra = {}) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, extra));
  const lavaTex = lavaTexture(); lavaTex.repeat.set(6, 6);
  const F = {
    lava: new THREE.MeshBasicMaterial({ map: lavaTex, color: 0xffffff }), crust: L(0x2a1d18, { flatShading: true }), basalt: L(0x3b3330, { flatShading: true }),
    whiteP: L(0xe9e6df, { map: ctx.TX.metal }), blueP: L(0x5a8fc8, { map: ctx.TX.metal }), yellow: L(0xd9a430, { map: ctx.TX.metal }), steel: L(0x6a727c, { map: ctx.TX.metal }),
    moss: L(0x9bcf2a, { flatShading: true }), rock: L(0x6b5d52, { flatShading: true }), rockD: L(0x4d433c, { flatShading: true }),
    lawn: L(0x3f9a4a, { flatShading: true }), lawn2: L(0x58b05a, { flatShading: true }), path: L(0xe8e4da, { map: ctx.TX.conc }), cherry: L(0xf6a9c9, { flatShading: true }),
    glass: new THREE.MeshLambertMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    ice: L(0xdcecf6, { map: ctx.TX.conc }), crystal: new THREE.MeshLambertMaterial({ color: 0x6cc8ff, emissive: 0x1a5a9a, flatShading: true, transparent: true, opacity: 0.9 }),
    vine: L(0x3d6a2c, { map: ctx.TX.bark }), leaf: L(0x4f8a34, { flatShading: true }), ruin: L(0x8a8780, { map: ctx.TX.conc }),
    glowCore: new THREE.MeshBasicMaterial({ color: 0xffb040 }), rail: L(0x9aa3ad, { map: ctx.TX.metal }),
  };
  const TORUS = new THREE.TorusGeometry(1, 0.08, 8, 48), RIB = new THREE.TorusGeometry(1, 0.025, 6, 40, Math.PI), OCT = new THREE.OctahedronGeometry(1, 0), BALL = new THREE.SphereGeometry(1, 16, 12);
  const anims = [(T) => { lavaTex.offset.set(T * 0.004, T * 0.002); }];
  // lava pool (flat, glowing, harmful) — a cluster of overlapping discs gives an organic outline
  const lava = (x, z, r, n = 4) => {
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, d = i === 0 ? 0 : rand(0.3, 0.8) * r, rr = i === 0 ? r : r * rand(0.45, 0.75);
      const lx = x + Math.cos(a) * d, lz = z + Math.sin(a) * d;
      decor(GEO.cyl, F.lava, lx, 0.05 + i * 0.001, lz, 0, R() * 6, 0, rr, 0.04, rr * rand(0.8, 1.2));
      decor(GEO.cyl, F.crust, lx, 0.035, lz, 0, R() * 6, 0, rr * 1.08, 0.03, rr * 1.12);
      world.lava.push([lx, lz, rr * 0.9]);
    }
    halos.push([x, 1, z, 'amber', r * 1.4]);
  };
  const lavaRiver = (pts, w) => { for (let i = 0; i < pts.length - 1; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (w * 0.8)); for (let k = 0; k <= n; k++) { const t = k / n; lava(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, w * rand(0.8, 1.15), 1); } } };
  const pipe = (x0, y0, z0, x1, y1, z1, r, mat = F.yellow) => {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dx, dy, dz);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize()));
    decor(GEO.cyl, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, e.x, e.y, e.z, r, len, r);
    if (r > 0.5) C.obb((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, e.x, e.y, e.z, r * 2, len, r * 2, Math.max(1, Math.ceil(len / 2)));   // big pipes are solid
  };
  const spire = (x, z, h, r, mossy = true) => {
    // stacked, offset blobs = a jagged rock needle; moss on the upper ledges
    let y = 0, rr = r;
    for (let i = 0; i < 6; i++) {
      const sh = h / 6;
      decor(GEO.blob, i % 2 ? F.rock : F.rockD, x + rand(-0.4, 0.4) * rr * 0.4, y + sh * 0.6, z + rand(-0.4, 0.4) * rr * 0.4, rand(-0.2, 0.2), R() * 6, rand(-0.2, 0.2), rr, sh * 0.85, rr * rand(0.8, 1.1));
      if (mossy && i >= 2) decor(GEO.blob, F.moss, x + rand(-0.3, 0.3) * rr, y + sh * 1.05, z + rand(-0.3, 0.3) * rr, 0, R() * 6, 0, rr * 0.75, sh * 0.15, rr * 0.7);
      C.circle(x, z, rr * 1.0, sh + 0.1, y);
      y += sh; rr *= 0.78;
    }
  };
  const vineWrap = (x, z, w, d, H) => {
    // a giant vine spiralling up a building + leaf clumps + hanging tendrils
    const turns = H / 10;
    for (let k = 0; k < turns * 10; k++) {
      const t = k / (turns * 10), a = t * turns * Math.PI * 2, y = t * H;
      const px = x + Math.cos(a) * (w / 2 + 0.6), pz = z + Math.sin(a) * (d / 2 + 0.6);
      decor(GEO.cyl6, F.vine, px, y, pz, 0.25, -a, 0.5, 0.55, 2.6, 0.55);
      if (k % 4 === 0) decor(GEO.blob, F.leaf, px, y + 0.6, pz, 0, R() * 6, 0, rand(0.8, 1.2), rand(0.45, 0.7), rand(0.8, 1.2));   // leaves hug the wall
      if (k % 5 === 0) decor(GEO.box, M.vine, px, y - 2.5, pz, 0, 0, 0, 0.14, 5, 0.14);
    }
  };
  const ruin = (x, z, w, d, H) => {
    box(x, 0, z, w, H, d, 0x8a8780, 'facade');
    for (let i = 0; i < 4; i++) box(x + rand(-w / 3, w / 3), H, z + rand(-d / 3, d / 3), rand(2, w / 2), rand(1, 4), rand(2, d / 2), 0x8a8780, 'facade');   // broken crown
    for (let i = 0; i < 6; i++) decor(GEO.box, M.mechDark, x + rand(-w / 2, w / 2), rand(2, H), z + (R() < 0.5 ? -1 : 1) * (d / 2 + 0.05), 0, 0, rand(-0.8, 0.8), rand(0.15, 0.4), rand(2, 6), 0.05);   // cracks
    vineWrap(x, z, w, d, H);
  };

  // =================================================================
  // S — MAGMA FOUNDRY
  // =================================================================
  {
    const cx = 0, cz = 262;
    lava(cx - 28, cz + 6, 24); lava(cx + 26, cz + 12, 22); lava(cx, cz + 30, 20); lava(cx - 6, cz - 18, 14, 3);
    // main hall on stilts over the lava (walkable deck, enterable hall)
    const DY = 4.5;
    box(cx, DY, cz + 4, 46, 0.6, 26, 0xb8b4ac, 'metal');
    for (let i = -2; i <= 2; i++) for (const sz of [-1, 1]) { const x = cx + i * 10, z = cz + 4 + sz * 11; box(x, 0, z, 1.4, DY, 1.4, 0x6a727c, 'metal'); }
    box(cx - 12, DY + 0.6, cz + 4, 12, 6, 10, 0xe9e6df, 'metal'); decor(GEO.box, F.blueP, cx - 12, DY + 6.9, cz + 4, 0, 0, 0, 12.4, 0.6, 10.4);
    box(cx + 12, DY + 0.6, cz + 4, 14, 7, 12, 0xe9e6df, 'metal');
    decor(GEO.box, F.blueP, cx + 12, DY + 7.9, cz + 4, 0, 0, 0, 14.4, 0.6, 12.4);
    decor(GEO.box, F.blueP, cx + 12, DY + 3.6, cz - 2.05, 0, 0, 0, 10, 2.2, 0.1);
    sign('MAGMA FOUNDRY', '#ffb43a', cx + 12, DY + 9.5, cz - 2.2, Math.PI, 9, 1.6);
    // A-frame towers (white panels with blue trim)
    for (const [ax, az] of [[cx - 34, cz - 12], [cx + 36, cz - 6]]) {
      for (const sd of [-1, 1]) decor(GEO.box, F.whiteP, ax + sd * 4, 12, az, 0, 0, sd * 0.32, 3, 26, 6);
      decor(GEO.box, F.blueP, ax, 22, az, 0, 0, 0, 4, 4, 6.2);
      C.add(ax - 6.5, 0, az, 4, 14, 6); C.add(ax + 6.5, 0, az, 4, 14, 6); C.add(ax, 14, az, 10, 10, 6);
      box(ax, 0, az, 6, 3, 6, 0x9aa3ad, 'metal'); loot(ax, 3, az);
    }
    // giant yellow pipes plunging into the lava
    pipe(cx + 18, DY + 6, cz + 10, cx + 30, 2, cz + 16, 1.6); decor(GEO.cyl, F.yellow, cx + 31, 1, cz + 16.6, 0, 0, 0, 1.8, 2, 1.8);
    pipe(cx - 20, DY + 4, cz + 12, cx - 34, 1.5, cz + 14, 1.3); pipe(cx - 4, DY + 5, cz + 16, cx - 2, 1, cz + 30, 1.1);
    // catwalk bridges from the shore (ramped)
    for (const [x0, z0, x1, z1] of [[cx - 50, cz - 30, cx - 20, cz - 6], [cx + 52, cz - 26, cx + 20, cz - 6], [cx, cz - 44, cx, cz - 9]]) {
      const n = 12;
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, h = Math.min(DY + 0.6, 0.6 + t * (DY + 0.6) * 1.6); box(x, 0, z, 3, h, 3, 0x6a727c, 'metal'); }
    }
    for (let i = 0; i < 5; i++) loot(cx - 16 + i * 8, DY + 0.6, cz + 12);
    place('MAGMA FOUNDRY', cx, cz, 55);
  }

  // =================================================================
  // SW — CINDER FIELDS
  // =================================================================
  {
    const cx = -205, cz = 225;
    lavaRiver([[cx - 40, cz - 30], [cx - 18, cz - 6], [cx + 6, cz + 4], [cx + 32, cz + 30]], 5);
    lava(cx - 6, cz + 22, 12, 3);
    // shattered reactor orb: broken shell plates around a glowing core
    const ox = cx + 8, oz = cz - 12;
    decor(BALL, F.glowCore, ox, 4, oz, 0, 0, 0, 2.8, 2.8, 2.8);
    halos.push([ox, 4, oz, 'amber', 16]);
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, tilt = rand(0.2, 0.9); decor(GEO.box, F.basalt, ox + Math.cos(a) * 9, rand(2, 8), oz + Math.sin(a) * 9, tilt * Math.sin(a), -a, tilt * Math.cos(a), rand(5, 9), rand(6, 11), 0.8); C.obb(ox + Math.cos(a) * 9, 5, oz + Math.sin(a) * 9, tilt * Math.sin(a), -a, tilt * Math.cos(a), 7, 9, 0.8, 3); }
    for (let i = 0; i < 26; i++) { const x = cx + rand(-38, 38), z = cz + rand(-34, 34); if (!free(x, z, 3, 3)) continue; const s = rand(1.2, 3.5); decor(GEO.blob, F.basalt, x, s * 0.4, z, R(), R() * 6, R(), s * 1.3, s * 0.8, s); C.circle(x, z, s * 1.2, s * 0.85); }
    for (let i = 0; i < 6; i++) ctx.smokes.push([cx + rand(-30, 30), 0.5, cz + rand(-30, 30)]);
    for (let i = 0; i < 4; i++) { const x = cx + rand(-30, 30), z = cz + rand(-30, 30); if (free(x, z, 10, 9)) { world.building(x, z, 9, 8, 3.6, 1, 0x6a5f58); loot(x + 6, 0, z); } }
    place('CINDER FIELDS', cx, cz, 40);
  }

  // =================================================================
  // E — SKYHOOK (space elevator)
  // =================================================================
  {
    const cx = 262, cz = 110;
    box(cx, 0, cz, 22, 1.2, 22, 0x9aa3ad, 'metal');
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; box(cx + Math.cos(a) * 14, 0, cz + Math.sin(a) * 14, 3, 6, 3, 0xe9e6df, 'metal'); }
    decor(GEO.cyl6, F.steel, cx, 140, cz, 0, 0, 0, 0.9, 280, 0.9); C.circle(cx, cz, 1.2, 40, 1.2);
    for (const y of [24, 60, 110, 170]) { decor(TORUS, F.whiteP, cx, y, cz, Math.PI / 2, 0, 0, 7, 7, 12); halos.push([cx, y, cz, 'cyan', 10]); }
    decor(GEO.cyl, F.blueP, cx, 1.25, cz, 0, 0, 0, 8, 0.1, 8);
    box(cx + 18, 0, cz - 8, 12, 4.2, 9, 0xe9e6df, 'metal'); decor(GEO.box, F.blueP, cx + 18, 4.5, cz - 8, 0, 0, 0, 12.4, 0.6, 9.4);
    world.building(cx - 18, cz + 10, 11, 9, 4, 2, 0xd8dde4); loot(cx, 1.2, cz + 4); loot(cx + 18, 4.2, cz - 8);
    sign('SKYHOOK', '#35e8ff', cx, 9, cz - 11.3, Math.PI, 6, 1.4);
    for (let i = 0; i < 5; i++) { const a = R() * Math.PI * 2, d = rand(24, 32); spire(cx + Math.cos(a) * d, cz + Math.sin(a) * d, rand(14, 26), rand(3, 5)); }
    place('SKYHOOK', cx, cz, 32);
  }

  // =================================================================
  // E — MOSS SPIRES
  // =================================================================
  {
    const cx = 300, cz = -10;
    const sp = [];
    for (let i = 0; i < 11; i++) { const x = cx + rand(-38, 38), z = cz + rand(-38, 38); if (!free(x, z, 10, 10, 6)) continue; const h = rand(18, 40), r = rand(4, 7); spire(x, z, h, r); sp.push([x, z, h]); }
    // rope bridges between neighbouring spire tops
    for (let i = 0; i + 1 < sp.length; i += 2) { const [x0, z0, h0] = sp[i], [x1, z1, h1] = sp[i + 1]; pipe(x0, Math.min(h0, h1) * 0.7, z0, x1, Math.min(h0, h1) * 0.7, z1, 0.25, F.vine); }
    for (let i = 0; i < 40; i++) decor(GEO.blob, F.moss, cx + rand(-42, 42), -0.05, cz + rand(-42, 42), 0, R() * 6, 0, rand(2, 6), 0.15, rand(2, 6));
    for (let i = 0; i < 6; i++) loot(cx + rand(-30, 30), 0, cz + rand(-30, 30));
    place('MOSS SPIRES', cx, cz, 40);
  }

  // =================================================================
  // NW — GLASS GARDENS
  // =================================================================
  {
    const cx = -105, cz = -268;
    // triangulated lawn
    for (let gx = -4; gx <= 4; gx++) for (let gz = -3; gz <= 3; gz++) { const x = cx + gx * 9, z = cz + gz * 9; if (Math.hypot(gx * 9, gz * 9) > 38) continue; decor(GEO.cone, (gx + gz) % 2 ? F.lawn : F.lawn2, x, 0.04, z, 0, (gx * 7 + gz * 3) % 6, 0, 6.4, 0.04, 6.4); }
    decor(GEO.box, F.path, cx, 0.06, cz, 0, 0.6, 0, 70, 0.04, 3); decor(GEO.box, F.path, cx, 0.06, cz, 0, -0.6, 0, 70, 0.04, 3);
    // glass dome conservatory
    const dome = new THREE.Mesh(new THREE.SphereGeometry(14, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), F.glass); dome.position.set(cx + 14, 0, cz - 8); scene.add(dome);
    for (let i = 0; i < 6; i++) decor(RIB, F.whiteP, cx + 14, 0, cz - 8, 0, i / 6 * Math.PI, 0, 14.1, 14.1, 20);
    // the glass dome is solid: three rings of wall pieces following the sphere
    for (const [rr, hh] of [[13.4, 3.6], [11.6, 7.6], [8.8, 10.6]]) for (let k = 0; k < 36; k++) { const a = k / 36 * Math.PI * 2; C.add(cx + 14 + Math.cos(a) * rr, 0, cz - 8 + Math.sin(a) * rr, 2.6, hh, 2.6); }
    tree(cx + 14, cz - 8, 0.32); loot(cx + 14, 0, cz + 8);
    // white pavilions + cherry trees
    for (const [x, z] of [[cx - 22, cz + 10], [cx - 8, cz + 22], [cx + 26, cz + 16]]) if (free(x, z, 10, 8)) { world.building(x, z, 9, 7, 3.6, 1, 0xeeece6); decor(GEO.box, F.blueP, x, 3.9, z, 0, 0, 0, 9.6, 0.4, 7.6); loot(x + 6, 0, z); }
    for (let i = 0; i < 9; i++) { const x = cx + rand(-36, 36), z = cz + rand(-30, 30); if (!free(x, z, 2, 2)) continue; decor(GEO.cyl6, M.bark, x, 1.6, z, 0, 0, 0.06, 0.3, 3.2, 0.3); for (let k = 0; k < 4; k++) decor(GEO.blob, F.cherry, x + rand(-1.6, 1.6), rand(3.6, 4.8), z + rand(-1.6, 1.6), 0, R() * 6, 0, rand(1.4, 2.2), rand(1, 1.5), rand(1.4, 2.2)); C.circle(x, z, 0.35, 3.2); }
    sign('GLASS GARDENS', '#4dff9a', cx - 30, 4, cz - 4, Math.PI / 2, 7, 1.4);
    place('GLASS GARDENS', cx, cz, 40);
  }

  // =================================================================
  // N — CRYSTAL FIELD
  // =================================================================
  {
    const cx = 45, cz = -275;
    decor(GEO.cyl, F.ice, cx, 0.03, cz, 0, 0, 0, 36, 0.04, 30);
    decor(GEO.cyl, F.crystal, cx, 0.05, cz, 0, 0, 0, 6, 0.06, 6);
    halos.push([cx, 2, cz, 'cyan', 22]);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2 + rand(-0.1, 0.1), d = rand(4, 26), len = rand(8, 22) * (1 - d / 40);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, tilt = 0.5 + d / 40;
      decor(OCT, F.crystal, x, len * 0.4, z, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt, len * 0.16, len * 0.55, len * 0.16);
      C.obb(x, len * 0.4, z, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt, len * 0.32, len * 1.1, len * 0.32, 4);
    }
    world.building(cx - 24, cz + 12, 12, 9, 4, 1, 0xdfe6ec); world.building(cx + 26, cz + 10, 10, 9, 4, 1, 0xdfe6ec);
    for (let i = 0; i < 5; i++) loot(cx + rand(-24, 24), 0, cz + rand(-20, 20));
    sign('CRYSTAL FIELD', '#35e8ff', cx, 5, cz + 22, 0, 7, 1.4);
    place('CRYSTAL FIELD', cx, cz, 35);
  }

  // =================================================================
  // NW — VINE TOWERS
  // =================================================================
  {
    const cx = -235, cz = -200;
    for (const [x, z, w, d, H] of [[cx - 14, cz - 10, 12, 12, 46], [cx + 16, cz - 16, 10, 14, 36], [cx + 6, cz + 18, 14, 10, 54], [cx - 22, cz + 20, 10, 10, 28]]) if (free(x, z, w + 2, d + 2)) { ruin(x, z, w, d, H); loot(x + w / 2 + 1.5, 0, z); }
    // a tower snapped in half, leaning on its neighbour
    decor(GEO.box, F.ruin, cx + 2, 14, cz + 2, 0.15, 0.4, 0.8, 9, 30, 9); C.obb(cx + 2, 14, cz + 2, 0.15, 0.4, 0.8, 9, 30, 9, 8);
    for (let i = 0; i < 5; i++) tree(cx + rand(-30, 30), cz + rand(-30, 30), rand(0.35, 0.5));
    place('VINE TOWERS', cx, cz, 40);
  }

  // =================================================================
  // NE — OLD TERMINAL
  // =================================================================
  {
    const cx = 138, cz = -250;
    if (free(cx, cz, 34, 18)) {
      box(cx, 0, cz, 34, 7, 16, 0x8a8f96, 'facade');
      decor(GEO.box, F.glass, cx, 7.3, cz, 0, 0, 0.12, 34, 0.3, 16);
      vineWrap(cx, cz, 34, 16, 7);
      for (let i = 0; i < 6; i++) box(cx - 15 + i * 6, 0, cz + 11, 3, 1.1, 1, 0x6a5f58, 'metal');
      sign('TERMINAL 7', '#ffb43a', cx, 9, cz + 8.2, 0, 7, 1.3);
      for (let i = 0; i < 4; i++) loot(cx - 12 + i * 8, 7, cz);
    }
    place('OLD TERMINAL', cx, cz, 26);
  }

  // =================================================================
  // monorail loop (elevated) + a train running around the island
  // =================================================================
  {
    const RR = (a) => Math.min(Island.radius(a) - 40, 250), Y = 14, N = 120;
    const pts = []; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, r = RR(a); pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
    for (let i = 0; i < N; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % N], len = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0);
      decor(GEO.box, F.rail, (x0 + x1) / 2, Y, (z0 + z1) / 2, 0, ry, 0, len + 0.2, 0.9, 1.4);
      decor(GEO.box, M.neon ? M.neon.cyan : F.rail, (x0 + x1) / 2, Y + 0.5, (z0 + z1) / 2, 0, ry, 0, len + 0.2, 0.06, 0.1);
      if (i % 3 === 0 && free(x0, z0, 2, 2, Y)) { decor(GEO.cyl6, F.steel, x0, Y / 2, z0, 0, 0, 0, 0.6, Y, 0.6); C.circle(x0, z0, 0.6, Y - 0.6); }
    }
    // train: 4 linked cars gliding along the loop (visual only)
    const train = []; const carGeo = new THREE.BoxGeometry(10, 3, 3);
    for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(carGeo, k === 0 ? F.blueP : F.whiteP); m.castShadow = true; scene.add(m); train.push(m); }
    const at = (u) => { const f = ((u % 1) + 1) % 1 * N, i = Math.floor(f), t = f - i, [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % N]; return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, -Math.atan2(z1 - z0, x1 - x0)]; };
    const LEN = pts.reduce((s, p, i) => s + Math.hypot(pts[(i + 1) % N][0] - p[0], pts[(i + 1) % N][1] - p[1]), 0);
    anims.push((T) => { const u0 = T * 18 / LEN; train.forEach((m, k) => { const [x, z, ry] = at(u0 - k * 10.6 / LEN); m.position.set(x, Y + 2, z); m.rotation.y = ry; }); });
  }

  // =================================================================
  // shoreline: vine-strangled ruins mark the edge of the island
  // =================================================================
  {
    for (let i = 0; i < 70; i++) {
      const a = i / 70 * Math.PI * 2 + rand(-0.02, 0.02), r = Island.radius(a) - rand(14, 22), x = Math.cos(a) * r, z = Math.sin(a) * r;
      const w = rand(7, 12), d = rand(7, 12), H = rand(8, 26);
      if (!free(x, z, w + 4, d + 4, 6)) continue;
      if (R() < 0.7) ruin(x, z, w, d, H); else tree(x, z, rand(0.35, 0.55));
    }
  }
  return { update(T) { for (const a of anims) a(T); } };
}
module.exports = { build };
