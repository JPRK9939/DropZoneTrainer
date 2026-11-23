'use strict';
// =====================================================================
// Outer zones around the original city (map grows from 240 m to 400 m)
//   N  : ARCOLOGY — collapsed mega-tower landmark with a neon crown + plaza
//   E  : THE CRATER — alien crash site: monolith, crystals, glowing pool,
//        floating rocks, rotating portal, spores
//   W  : OVERGROWN DISTRICT — jungle swallowing the ruins
//   S  : DEAD PORT — gantry cranes, containers, tanks, a stranded ship
//   NE : NEON MARKET   NW : BROKEN STADIUM   SE : POWER PLANT   SW : MECH GRAVEYARD
//   + broken elevated highways linking the zones
// Everything is seeded (same layout for every player).
// =====================================================================
const THREE = require('three');
const V3 = THREE.Vector3;

function build(ctx) {
  const { world, box, decor, tmat, M, GEO, halos, R, rand, pick, tree, mech, car, signTex, scene, fires, smokes } = ctx;
  const collider = (x, y0, z, w, h, d) => world.addBox(x, y0, z, w, h, d, 0, { material: ctx.invisible, cast: false });
  const C = require('./colliders').create(world, ctx.invisible);
  const loot = (x, y, z) => world.lootSpots.push([x, y + 0.02, z]);
  const anims = [];
  const lights = [];
  const light = (x, y, z, c, I = 30, d = 35) => { const L = new THREE.PointLight(c, I, d, 1.6); L.position.set(x, y, z); scene.add(L); lights.push(L); return L; };
  const basic = (c, op = 1, add = false) => new THREE.MeshBasicMaterial({ color: c, transparent: op < 1 || add, opacity: op, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: !add, side: THREE.DoubleSide });
  const Z = {
    crystalP: new THREE.MeshBasicMaterial({ color: 0xb46bff }), crystalT: new THREE.MeshBasicMaterial({ color: 0x3df5e0 }),
    crystalCore: new THREE.MeshLambertMaterial({ color: 0x2a1c3a, flatShading: true }),
    alienRock: new THREE.MeshLambertMaterial({ color: 0x3a3442, flatShading: true }), obsidian: new THREE.MeshLambertMaterial({ color: 0x15121c }),
    pool: basic(0x2ff0d0, 0.85), vein: new THREE.MeshBasicMaterial({ color: 0x46ffd8 }),
    fern: new THREE.MeshLambertMaterial({ color: 0x3d6b33, flatShading: true }), steel: new THREE.MeshLambertMaterial({ color: 0x5a636e, map: ctx.TX.metal }),
    paintY: new THREE.MeshLambertMaterial({ color: 0xc9a23a, map: ctx.TX.metal }), paintR: new THREE.MeshLambertMaterial({ color: 0x8a3a30, map: ctx.TX.metal }),
    hull: new THREE.MeshLambertMaterial({ color: 0x4a4f55, map: ctx.TX.metal }), water: basic(0x0f3a3a, 0.9),
    tank: new THREE.MeshLambertMaterial({ color: 0xb8b2a8, map: ctx.TX.conc }), seat: new THREE.MeshLambertMaterial({ color: 0x6a6f78, map: ctx.TX.conc }),
    canopy: [0xc0392b, 0x2980b9, 0x16a085, 0x8e44ad, 0xd35400].map((c) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })),
    lantern: new THREE.MeshBasicMaterial({ color: 0xff8a4a }), core: new THREE.MeshBasicMaterial({ color: 0x5ff0ff }),
    warn: new THREE.MeshBasicMaterial({ color: 0xff3030 }), crown: new THREE.MeshBasicMaterial({ color: 0x35e8ff }), crown2: new THREE.MeshBasicMaterial({ color: 0xff3fb4 }),
    holo: basic(0x35e8ff, 0.35, true),
  };
  const TORUS = new THREE.TorusGeometry(1, 0.08, 8, 48), ARC = new THREE.TorusGeometry(1, 0.12, 8, 32, Math.PI), RIB = new THREE.TorusGeometry(1, 0.025, 6, 40, Math.PI), OCT = new THREE.OctahedronGeometry(1, 0);
  const sign = (text, color, x, y, z, ry, w, h) => {
    const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: signTex(text, color), transparent: true, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.y = ry; m.scale.set(w, h, 1); scene.add(m); ctx.signs.push({ m, flick: R() < 0.3, ph: R() * 10 });
    halos.push([x, y, z, null, Math.max(w, h) * 1.2, color]);
  };

  // =================================================================
  // N — ARCOLOGY: the landmark, visible from most of the map
  // =================================================================
  {
    const cx = 0, cz = -165;
    // plaza paving + low planters
    box(cx, 0, cz, 70, 0.15, 46, 0x8d8a86, 'conc', { cast: false });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { box(cx + sx * 22, 0, cz + sz * 14, 6, 0.9, 6, 0x7a7670, 'conc'); decor(GEO.blob, M.leafDark, cx + sx * 22, 1.6, cz + sz * 14, 0, R() * 6, 0, 2.6, 1.6, 2.6); }
    // tower: three setback tiers + crown
    box(cx, 0, cz - 6, 20, 70, 20, 0x7d8692, 'facade');
    box(cx, 70, cz - 6, 15, 38, 15, 0x7d8692, 'facade');
    box(cx + 1, 108, cz - 6, 10, 20, 10, 0x7d8692, 'facade');
    for (let i = 0; i < 3; i++) decor(TORUS, i === 1 ? Z.crown2 : Z.crown, cx + 1, 118 + i * 6, cz - 6, Math.PI / 2, 0, 0, 9 - i * 1.5, 9 - i * 1.5, 30);
    decor(GEO.cyl6, M.mechDark, cx + 1, 140, cz - 6, 0, 0, 0, 0.5, 26, 0.5);
    decor(GEO.box, Z.warn, cx + 1, 153.5, cz - 6, 0, 0, 0, 0.8, 0.8, 0.8);
    halos.push([cx + 1, 125, cz - 6, 'cyan', 26], [cx + 1, 153, cz - 6, 'red', 6]);
    // vertical neon strips on the corners of tier 1
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) decor(GEO.box, M.neon[sx * sz > 0 ? 'cyan' : 'pink'], cx + sx * 10.1, 35, cz - 6 + sz * 10.1, 0, 0, 0, 0.25, 70, 0.25);
    // collapsed upper chunk lying on the plaza (ramp-like debris you can climb)
    decor(GEO.box, tmat(0x7d8692, 'facade'), cx + 22, 5, cz + 2, 0.25, 0.4, 0.55, 12, 9, 26);
    C.obb(cx + 22, 5, cz + 2, 0.25, 0.4, 0.55, 12, 9, 26, 8);
    for (let i = 0; i < 7; i++) box(cx + 16 + i * 1.7, 0, cz - 6 + i * 2.2, 4.5, 0.7 + i * 0.55, 4.5, 0x7d8692, 'facade');
    loot(cx + 27, 4.6, cz + 7);
    // holo billboard + giant broken statue head
    sign('ARCOLOGY', '#35e8ff', cx, 22, cz + 4.2, 0, 14, 3.5);
    sign('ยินดีต้อนรับสู่อนาคต', '#ff3fb4', cx - 18, 6, cz + 12, 0.4, 8, 1.6);
    decor(GEO.blob, M.rubble, cx - 20, 2.2, cz + 2, 0.3, 0.6, 0.2, 3.5, 3.2, 3.2);
    collider(cx - 20, 0, cz + 2, 6, 4, 6);
    // fountain with glowing water
    box(cx, 0, cz + 12, 9, 0.7, 9, 0x9a968e, 'conc'); decor(GEO.cyl, Z.pool, cx, 0.72, cz + 12, 0, 0, 0, 3.6, 0.04, 3.6);
    halos.push([cx, 1.5, cz + 12, 'cyan', 8]);
    world.building(cx - 32, cz + 6, 12, 10, 4, 2, 0x8a8f96); world.building(cx + 34, cz - 16, 12, 10, 4, 1, 0x7d838a);
    for (const [x, z] of [[cx - 10, cz + 18], [cx + 10, cz + 18], [cx, cz + 8]]) loot(x, 0.15, z);
  }

  // =================================================================
  // E — THE CRATER: alien crash site
  // =================================================================
  {
    const cx = 165, cz = 0;
    // crater rim of dark rocks (low cover ring)
    for (let i = 0; i < 26; i++) {
      const a = i / 26 * Math.PI * 2, r = 27 + rand(-2, 2), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (Math.abs(Math.sin(a)) < 0.2 && Math.cos(a) < 0) continue;      // west entrance gap
      const s = rand(1.6, 3.2);
      decor(GEO.blob, Z.alienRock, x, s * 0.4, z, R(), R() * 6, R(), s * 1.3, s * 0.8, s);
      collider(x, 0, z, s * 1.6, s * 0.9, s * 1.6);
    }
    // glowing pool + veins radiating out
    decor(GEO.cyl, Z.pool, cx, 0.03, cz, 0, 0, 0, 9, 0.02, 9);
    halos.push([cx, 1, cz, 'cyan', 18]);
    for (let i = 0; i < 14; i++) { const a = R() * Math.PI * 2, L = rand(10, 24); decor(GEO.box, Z.vein, cx + Math.cos(a) * (9 + L / 2), 0.04, cz + Math.sin(a) * (9 + L / 2), 0, -a, 0, L, 0.02, rand(0.12, 0.3)); }
    // crashed monolith (tilted, half buried) — climbable at its low end
    decor(GEO.box, Z.obsidian, cx + 10, 8, cz - 8, 0.15, 0.6, 0.42, 5, 26, 3.2);
    decor(GEO.box, Z.crystalT, cx + 10, 8, cz - 8, 0.15, 0.6, 0.42, 5.1, 0.25, 3.3);
    C.obb(cx + 10, 8, cz - 8, 0.15, 0.6, 0.42, 5, 26, 3.2, 7);
    // crystal clusters
    for (let c = 0; c < 9; c++) {
      const a = R() * Math.PI * 2, r = rand(12, 24), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const mat = R() < 0.5 ? Z.crystalP : Z.crystalT;
      for (let k = 0; k < 4; k++) { const h = rand(1.5, 5); decor(OCT, k === 0 ? mat : (R() < 0.5 ? mat : Z.crystalCore), x + rand(-1, 1), h / 2, z + rand(-1, 1), rand(-0.4, 0.4), R() * 6, rand(-0.4, 0.4), h * 0.22, h * 0.6, h * 0.22); }
      collider(x, 0, z, 2.2, 3, 2.2);
      halos.push([x, 2, z, mat === Z.crystalP ? 'purple' : 'cyan', 7]);
      loot(x + 2.5, 0, z);
    }
    // alien arches
    for (let i = 0; i < 3; i++) { const a = 0.6 + i * 2.1, x = cx + Math.cos(a) * 18, z = cz + Math.sin(a) * 18; decor(ARC, Z.crystalCore, x, 0, z, 0, a, 0, 6, 6, 6); decor(ARC, Z.crystalP, x, 0, z, 0, a, 0, 6.08, 6.08, 2); C.arc(x, 0, z, 0, a, 0, 6, 6, 6, 0.72, Infinity, 20); }
    // rotating portal ring over the pool + floating rocks (animated, not collidable)
    const portal = new THREE.Group(); portal.position.set(cx, 11, cz); scene.add(portal);
    const ringA = new THREE.Mesh(TORUS, Z.crystalT); ringA.scale.set(7, 7, 6); portal.add(ringA);
    const ringB = new THREE.Mesh(TORUS, Z.crystalP); ringB.scale.set(5.6, 5.6, 5); portal.add(ringB);
    const swirl = new THREE.Mesh(new THREE.CircleGeometry(5.4, 48), basic(0x8f5cff, 0.25, true)); portal.add(swirl);
    const floaters = [];
    for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(GEO.blob, Z.alienRock); const a = R() * Math.PI * 2, r = rand(6, 22); m.position.set(cx + Math.cos(a) * r, rand(6, 20), cz + Math.sin(a) * r); m.scale.set(rand(0.8, 2.4), rand(0.6, 1.6), rand(0.8, 2.2)); scene.add(m); floaters.push({ m, y: m.position.y, ph: R() * 6 }); }
    const spN = 160, sp = new Float32Array(spN * 3), spSeed = [];
    for (let i = 0; i < spN; i++) spSeed.push([R() * Math.PI * 2, rand(3, 28), rand(0, 14), R()]);
    const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const spores = new THREE.Points(spGeo, new THREE.PointsMaterial({ color: 0x9dffe8, size: 0.25, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })); spores.frustumCulled = false; scene.add(spores);
    light(cx, 6, cz, 0x3df5e0, 60, 45);
    anims.push((T) => {
      portal.rotation.y = T * 0.25; ringA.rotation.x = T * 0.6; ringB.rotation.y = -T * 0.9; swirl.rotation.z = T * 1.5; swirl.material.opacity = 0.2 + Math.sin(T * 2) * 0.08;
      for (const f of floaters) { f.m.position.y = f.y + Math.sin(T * 0.7 + f.ph) * 0.8; f.m.rotation.y = T * 0.1 + f.ph; }
      const A = spGeo.attributes.position;
      for (let i = 0; i < spN; i++) { const s = spSeed[i]; const a = s[0] + T * 0.05 * (0.5 + s[3]); A.setXYZ(i, cx + Math.cos(a) * s[1], (s[2] + T * 0.4 * (0.3 + s[3])) % 14 + 0.3, cz + Math.sin(a) * s[1]); }
      A.needsUpdate = true;
      const p = 0.75 + 0.25 * Math.sin(T * 1.7); Z.crystalP.color.setRGB(0.71 * p, 0.42 * p, 1.0 * p); Z.crystalT.color.setRGB(0.24 * p, 0.96 * p, 0.88 * p);
    });
  }

  // =================================================================
  // W — OVERGROWN DISTRICT: the forest is eating the city
  // =================================================================
  {
    const x0 = -165;
    for (let i = 0; i < 11; i++) tree(x0 + rand(-25, 25), rand(-110, 110), rand(0.45, 0.8));
    // half-swallowed buildings (lootable) covered in moss + roots
    const bl = [[x0 - 8, -70], [x0 + 12, -20], [x0 - 14, 30], [x0 + 6, 80]];
    for (const [x, z] of bl) {
      world.building(x, z, 12, 10, 4, 2, 0x6f7a6a);
      for (let k = 0; k < 6; k++) decor(GEO.blob, M.moss, x + rand(-6, 6), 8.4 + rand(0, 0.6), z + rand(-5, 5), 0, R() * 6, 0, rand(1.5, 3), rand(0.4, 1), rand(1.5, 3));
      for (let k = 0; k < 4; k++) { const a = R() * Math.PI * 2; decor(GEO.cyl6, M.bark, x + Math.cos(a) * 6, rand(1, 6), z + Math.sin(a) * 5, rand(-0.6, 0.6), a, rand(0.4, 1.2), 0.35, rand(5, 10), 0.35); }
      for (let k = 0; k < 10; k++) { const len = rand(2, 7); decor(GEO.box, M.vine, x + rand(-6, 6), 8.2 - len / 2, z + (R() < 0.5 ? -5.1 : 5.1), 0, 0, rand(-0.05, 0.05), 0.14, len, 0.14); }
    }
    // a building collapsed sideways into the trees
    decor(GEO.box, tmat(0x6f7a6a, 'facade'), x0 + 2, 4, -45, 0, 0.3, 1.2, 9, 18, 9);
    C.obb(x0 + 2, 4, -45, 0, 0.3, 1.2, 9, 18, 9, 7);
    // fallen trunks (cover) and ferns everywhere
    for (let i = 0; i < 12; i++) { const x = x0 + rand(-28, 28), z = rand(-115, 115), ry = R() * Math.PI; const len = rand(8, 14); decor(GEO.cyl, M.bark, x, 0.7, z, 0, ry, Math.PI / 2, 0.75, len, 0.75); C.obb(x, 0.7, z, 0, ry, Math.PI / 2, 1.5, len, 1.5, Math.ceil(len / 1.5)); }
    for (let i = 0; i < 110; i++) { const x = x0 + rand(-32, 32), z = rand(-118, 118); for (let k = 0; k < 3; k++) decor(GEO.cone, Z.fern, x + rand(-0.6, 0.6), 0.5, z + rand(-0.6, 0.6), rand(-0.5, 0.5), R() * 6, rand(-0.5, 0.5), 0.35, rand(0.8, 1.6), 0.35); }
    for (let i = 0; i < 60; i++) decor(GEO.blob, M.moss, x0 + rand(-32, 32), -0.05, rand(-118, 118), 0, R() * 6, 0, rand(2, 6), 0.15, rand(2, 6));
    // fireflies
    const fN = 120, fp = new Float32Array(fN * 3), fs = [];
    for (let i = 0; i < fN; i++) fs.push([x0 + rand(-30, 30), rand(0.5, 6), rand(-110, 110), R() * 6]);
    const fGeo = new THREE.BufferGeometry(); fGeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    const flies = new THREE.Points(fGeo, new THREE.PointsMaterial({ color: 0xd8ff6a, size: 0.18, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); flies.frustumCulled = false; scene.add(flies);
    anims.push((T) => { const A = fGeo.attributes.position; for (let i = 0; i < fN; i++) { const s = fs[i]; A.setXYZ(i, s[0] + Math.sin(T * 0.5 + s[3]) * 1.5, s[1] + Math.sin(T * 1.3 + s[3] * 2) * 0.5, s[2] + Math.cos(T * 0.4 + s[3]) * 1.5); } A.needsUpdate = true; flies.material.opacity = 0.6 + Math.sin(T * 3) * 0.3; });
  }

  // =================================================================
  // S — DEAD PORT
  // =================================================================
  {
    const cz = 168;
    // toxic water strip along the far edge
    decor(GEO.box, Z.water, 0, 0.02, 192, 0, 0, 0, 400, 0.02, 16);
    // gantry cranes (landmarks)
    for (const cx of [-60, 40]) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { box(cx + sx * 6, 0, cz + sz * 9, 1.2, 22, 1.2, 0xc9a23a, 'metal'); }
      decor(GEO.box, Z.paintY, cx, 23, cz, 0, 0, 0, 14, 2, 2); decor(GEO.box, Z.paintY, cx, 23, cz + 9, 0, 0, 0, 14, 2, 2); decor(GEO.box, Z.paintY, cx, 23, cz - 9, 0, 0, 0, 14, 2, 2);
      decor(GEO.box, Z.paintY, cx, 25, cz + 4, 0, 0, 0, 3, 2.5, 34);                       // boom over the water
      decor(GEO.box, M.glass, cx, 21.5, cz - 2, 0, 0, 0, 3, 2, 3);                          // cab
      decor(GEO.cyl6, M.mechDark, cx, 15, cz + 14, 0, 0, 0, 0.05, 18, 0.05);                 // cable
      decor(GEO.box, M.rust, cx, 6, cz + 14, 0, 0.3, 0, 6, 2.6, 2.4);                        // hanging container
      decor(GEO.box, Z.warn, cx, 26.4, cz + 20, 0, 0, 0, 0.6, 0.6, 0.6); halos.push([cx, 26.4, cz + 20, 'red', 4]);
      box(cx, 0, cz - 9.6, 13, 1.2, 1, 0x7a6a60, 'metal');
    }
    // container stacks (2-3 high) along the quay
    const contC = [0x8a4a3a, 0x3a5a7a, 0x4a6a4a, 0x8a7a3a, 0x6a3a6a];
    for (let i = 0; i < 16; i++) {
      const x = rand(-150, 150), z = cz + rand(-14, 8);
      if (world.overlap(x - 4, 0.05, z - 2, x + 4, 3, z + 2)) continue;
      const n = 1 + Math.floor(R() * 3);
      for (let k = 0; k < n; k++) box(x + rand(-0.3, 0.3), k * 2.6, z, 6.1, 2.6, 2.5, pick(contC), 'metal');
      if (n === 1) loot(x, 2.6, z);
    }
    // fuel tanks + pipes
    for (let i = 0; i < 4; i++) { const x = 100 + i * 13, z = cz - 4; decor(GEO.cyl, Z.tank, x, 5, z, 0, 0, 0, 5, 10, 5); decor(GEO.cyl, M.rust, x, 10.2, z, 0, 0, 0, 5.1, 0.4, 5.1); C.circle(x, z, 5, 10.4); }
    decor(GEO.cyl, Z.steel, 119, 2, cz - 4, 0, 0, Math.PI / 2, 0.5, 40, 0.5); decor(GEO.cyl, Z.steel, 119, 3.2, cz + 2, 0, 0, Math.PI / 2, 0.35, 40, 0.35);
    // stranded ship hull (big cover + climbable deck via debris)
    const sx = -125, sz = cz + 4;
    decor(GEO.box, Z.hull, sx, 4, sz, 0, 0.12, 0.08, 46, 8, 11);
    decor(GEO.box, Z.paintR, sx, 0.6, sz, 0, 0.12, 0.08, 46.2, 1.2, 11.2);
    decor(GEO.box, Z.hull, sx + 12, 11, sz, 0, 0.12, 0, 10, 6, 8);                        // bridge
    decor(GEO.box, M.glass, sx + 12, 12.5, sz - 4.05, 0, 0.12, 0, 9, 1.2, 0.2);
    C.obb(sx, 4, sz, 0, 0.12, 0.08, 46, 8, 11, 8); C.obb(sx + 12, 11, sz, 0, 0.12, 0, 10, 6, 8, 2);
    for (let i = 0; i < 9; i++) box(sx + 25 - i * 0.2, 0, sz - 9 + i * 0.95, 4, 0.9 * (i + 1), 2.5, 0x4a4f55, 'metal');   // debris ramp up to the deck
    loot(sx, 8, sz); loot(sx + 12, 14, sz);
    fires.push([sx - 10, 8, sz]); smokes.push([sx + 12, 14, sz]);
  }

  // =================================================================
  // NE — NEON MARKET
  // =================================================================
  {
    const cx = 150, cz = -150;
    const words = ['ラーメン', 'BAR 24', 'ตลาดนัดไซเบอร์', 'NOODLE', 'CHIPS', 'ซ่อมแขนกล', 'DATA', 'SUSHI'];
    const cols = ['#ff3fb4', '#35e8ff', '#ffb43a', '#a45cff', '#4dff9a'];
    for (let gx = 0; gx < 5; gx++) for (let gz = 0; gz < 4; gz++) {
      const x = cx - 24 + gx * 12, z = cz - 18 + gz * 12;
      if (R() < 0.15) continue;
      box(x, 0, z, 4, 1.1, 2.6, 0x6a5a50, 'metal');                                                   // counter
      decor(GEO.box, pick(Z.canopy), x, 2.9, z + 0.4, -0.22, 0, 0, 4.8, 0.06, 3.6);                  // awning
      for (const sx of [-1, 1]) decor(GEO.cyl6, M.mechDark, x + sx * 2.2, 1.5, z + 1.7, 0, 0, 0, 0.05, 3, 0.05);
      for (let k = 0; k < 3; k++) decor(GEO.blob, Z.lantern, x - 1.5 + k * 1.5, 2.45, z + 2, 0, 0, 0, 0.18, 0.22, 0.18);
      halos.push([x, 2.5, z + 2, 'amber', 3]);
      if (R() < 0.6) sign(pick(words), pick(cols), x, 3.6, z + 1.32, 0, 3.6, 0.9);
      loot(x, 0, z - 2.5);
    }
    // overhead cables with lantern strings
    for (let i = 0; i < 8; i++) decor(GEO.box, M.mechDark, cx + rand(-26, 26), 5.5, cz + rand(-20, 20), 0, R() * 3, 0.05, 30, 0.04, 0.04);
    world.building(cx + 34, cz, 10, 12, 4, 2, 0x7d838a);
  }

  // =================================================================
  // NW — BROKEN STADIUM (ribs of a collapsed dome)
  // =================================================================
  {
    const cx = -150, cz = -150, R0 = 26;
    // seating tiers: ring of low steps (cover + height)
    for (let i = 0; i < 32; i++) {
      const a = i / 32 * Math.PI * 2; if (i % 8 === 0) continue;               // entrances
      for (let t = 0; t < 3; t++) { const r = R0 + t * 2.2, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; box(x, 0, z, 4.6, 0.55 * (t + 1), 4.6, 0x6a6f78, 'conc'); }
    }
    // dome ribs (some broken)
    for (let i = 0; i < 8; i++) { if (i === 3 || i === 6) continue; const a = i / 8 * Math.PI; decor(RIB, Z.steel, cx, 0, cz, 0, a, 0, R0 + 4, R0 + 4, 20); C.arc(cx, 0, cz, 0, a, 0, R0 + 4, R0 + 4, 20, 0.5, 7, 60); }
    decor(RIB, Z.steel, cx + 8, 0, cz + 5, 0.9, 1.2, 0.4, 14, 14, 20);                       // fallen rib
    C.arc(cx + 8, 0, cz + 5, 0.9, 1.2, 0.4, 14, 14, 20, 0.5, 8, 30);
    // pitch + a holo scoreboard
    decor(GEO.box, M.moss, cx, 0.03, cz, 0, 0, 0, 34, 0.04, 22);
    for (let i = -2; i <= 2; i++) decor(GEO.box, M.line, cx + i * 7, 0.06, cz, 0, 0, 0, 0.15, 0.02, 22);
    sign('GAME OVER', '#ff3fb4', cx, 14, cz - R0, 0, 12, 3);
    decor(GEO.box, M.mechDark, cx, 8, cz - R0 - 0.6, 0, 0, 0, 12.5, 16, 0.6); collider(cx, 0, cz - R0 - 0.6, 12.5, 16, 0.6);
    for (let i = 0; i < 6; i++) loot(cx + rand(-14, 14), 0, cz + rand(-9, 9));
  }

  // =================================================================
  // SE — POWER PLANT
  // =================================================================
  {
    const cx = 152, cz = 145;
    const tower = (x, z) => {
      const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(9 - Math.sin(t * Math.PI * 0.85) * 3.2, t * 30)); }
      const g = new THREE.LatheGeometry(pts, 28);
      decor(g, Z.tank, x, 0, z);
      C.circle(x, z, 8.6, 30);
      smokes.push([x, 30, z]);
    };
    tower(cx - 18, cz + 8); tower(cx + 12, cz + 14);
    // reactor hall with a glowing core window + beam
    box(cx, 0, cz - 18, 20, 9, 14, 0x7d838a, 'metal');
    decor(GEO.box, Z.core, cx, 4.5, cz - 10.9, 0, 0, 0, 6, 4, 0.1);
    decor(GEO.cyl, basic(0x5ff0ff, 0.35, true), cx, 30, cz - 18, 0, 0, 0, 1.4, 60, 1.4);
    halos.push([cx, 5, cz - 10.6, 'cyan', 10], [cx, 12, cz - 18, 'cyan', 14]);
    light(cx, 6, cz - 8, 0x5ff0ff, 45, 35);
    // fence + transformers
    for (let i = 0; i < 8; i++) { const x = cx - 28 + i * 8; box(x, 0, cz - 32, 7, 2.2, 0.3, 0x5a636e, 'metal'); }
    for (let i = 0; i < 5; i++) { const x = cx - 20 + i * 9; box(x, 0, cz - 4, 3, 3.2, 3, 0x5a636e, 'metal'); decor(GEO.box, Z.warn, x, 3.5, cz - 4, 0, 0, 0, 0.3, 0.3, 0.3); loot(x, 0, cz - 1); }
    sign('DANGER ⚡ HIGH VOLTAGE', '#ffb43a', cx - 8, 3, cz - 32.2, Math.PI, 7, 1.2);
  }

  // =================================================================
  // SW — MECH GRAVEYARD
  // =================================================================
  {
    const cx = -150, cz = 150;
    const list = [[0, 0, 0.4, 'kneel'], [-16, 10, 2.1, 'lying'], [14, -12, 1.2, 'lying'], [10, 16, -0.6, 'kneel'], [-14, -14, 0.9, 'lying']];
    for (const [dx, dz, ry, pose] of list) { const [x, z] = mech(cx + dx, cz + dz, ry, pose); fires.push([x + 1, 0.3, z - 1]); }
    for (let i = 0; i < 18; i++) { const x = cx + rand(-28, 28), z = cz + rand(-28, 28), r = [R(), R() * 6, R()], sc = [rand(1, 3), rand(0.5, 1.5), rand(1, 2.5)]; decor(GEO.box, M.mech, x, 0.4, z, r[0], r[1], r[2], sc[0], sc[1], sc[2]); C.obb(x, 0.4, z, r[0], r[1], r[2], sc[0], sc[1], sc[2], 1); }
    sign('SCRAP YARD', '#ffb43a', cx, 6, cz - 30, 0, 7, 1.6);
    smokes.push([cx, 2, cz]);
  }

  // =================================================================
  // broken elevated highways linking the zones (climb via the ramps)
  // =================================================================
  {
    const H = 7;
    const deck = (x0, x1, z, alongX = true) => {
      const len = Math.abs(x1 - x0), mid = (x0 + x1) / 2;
      if (alongX) box(mid, H, z, len, 0.6, 10, 0x8a8682, 'asphalt'); else box(z, H, mid, 10, 0.6, len, 0x8a8682, 'asphalt');
      for (let t = x0 + 4; t < x1 - 2; t += 14) { if (alongX) { box(t, 0, z, 1.4, H, 1.4, 0x7d7a76, 'conc'); decor(GEO.box, M.line, t, H + 0.61, z, 0, 0, 0, 3, 0.02, 0.18); } else { box(z, 0, t, 1.4, H, 1.4, 0x7d7a76, 'conc'); decor(GEO.box, M.line, z, H + 0.61, t, 0, 0, 0, 0.18, 0.02, 3); } }
      // barriers + neon edge
      if (alongX) { box(mid, H + 0.6, z - 4.8, len, 0.9, 0.3, 0x9a968e, 'conc'); decor(GEO.box, M.neon.cyan, mid, H + 1.55, z + 4.95, 0, 0, 0, len, 0.08, 0.08); }
      else { box(z - 4.8, H + 0.6, mid, 0.3, 0.9, len, 0x9a968e, 'conc'); decor(GEO.box, M.neon.pink, z + 4.95, H + 1.55, mid, 0, 0, 0, 0.08, 0.08, len); }
    };
    const ramp = (x, z, dir, alongX = true) => {      // stair-ramp from the ground up to deck height
      // highest step touches the deck end, lowest step is furthest out; 0.5 m rise per step (walkable)
      const N = 15;
      for (let i = 0; i < N; i++) { const off = -dir * (N - i - 0.5); const hh = (i + 1) * (H + 0.6) / N; if (alongX) box(x + off, 0, z, 1, hh, 8, 0x8a8682, 'asphalt'); else box(z, 0, x + off, 8, hh, 1, 0x8a8682, 'asphalt'); }
    };
    // north highway (z = -128) broken in the middle
    deck(-110, -20, -128); deck(12, 100, -128);
    ramp(-110, -128, 1); ramp(100, -128, -1);
    // west highway (x = -128) with a gap
    deck(-90, -10, -128, false); deck(20, 95, -128, false);
    ramp(-90, -128, 1, false); ramp(95, -128, -1, false);
    for (const [x, z] of [[-60, -128], [50, -128], [-128, -50], [-128, 60]]) loot(x, H + 0.6, z);
    // wrecked cars in the street under the highway
    car(-70, -120, 0.2, true); car(70, -136, -0.3, false); car(-136, 40, Math.PI / 2 + 0.2, true);
  }

  return {
    update(T) { for (const a of anims) a(T); },
  };
}

module.exports = { build };
