'use strict';
// =====================================================================
// Culture districts + extra city / forest filling the gaps between zones
//   NNE (x 50..118, z -197..-140): NEO-KYOTO — Japanese quarter: giant 5-storey pagoda,
//        huge red torii gate, machiya houses with tiled roofs, sakura trees, stone lanterns
//   ESE (x 122..196, z 40..110): SIAM TOWN — Thai quarter: Wat Arun-style prang with four
//        corner prangs, ubosot temple with layered orange/green roofs + chofa, golden chedi,
//        the red Giant Swing, shophouses, tuk-tuks, palms
//   + EAST BLOCKS (x 128..196, z -112..-38): dense cyberpunk blocks between market and crater
//   + SOUTH STRIP (z 122..146): shophouse row between the city and the port
//   + more forest: extra giant trees in the jungle, groves along the cliffs
// Everything is seeded (same for every player) and collidable where you can touch it.
// =====================================================================
const THREE = require('three');

function build(ctx) {
  const { world, box, decor, tmat, M, GEO, halos, R, rand, pick, tree, signTex, scene } = ctx;
  const C = require('./colliders').create(world, ctx.invisible);
  const loot = (x, y, z) => world.lootSpots.push([x, y + 0.02, z]);
  const free = (x, z, w, d, h = 3) => !world.overlap(x - w / 2, 0.05, z - d / 2, x + w / 2, h, z + d / 2);
  const sign = (text, color, x, y, z, ry, w, h) => {
    const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: signTex(text, color), transparent: true, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.y = ry; m.scale.set(w, h, 1); scene.add(m); ctx.signs.push({ m, flick: R() < 0.25, ph: R() * 10 });
    halos.push([x, y, z, null, Math.max(w, h) * 1.2, color]);
  };
  const L = (c, extra = {}) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, extra));
  const D = {
    red: L(0xc0262d), redDark: L(0x8a1a1f), black: L(0x1d1b1c), wood: L(0x5a3a26, { map: ctx.TX.bark }), plaster: L(0xe8e0cf, { map: ctx.TX.conc }),
    tile: L(0x3a4250, { flatShading: true }), gold: L(0xd9a830, { emissive: 0x3a2800, flatShading: true }), stone: L(0x9a958c, { map: ctx.TX.conc }),
    sakura: L(0xf4a8c8, { flatShading: true }), sakura2: L(0xffc8de, { flatShading: true }), lantern: new THREE.MeshBasicMaterial({ color: 0xffb060 }),
    thOrange: L(0xd8641c, { flatShading: true }), thGreen: L(0x1f7a4a, { flatShading: true }), white: L(0xf1ece0, { map: ctx.TX.conc }), cream: L(0xe2d6b8, { map: ctx.TX.conc }),
    tile2: L(0x7a3f2a, { flatShading: true }), palm: L(0x3f8a3a, { flatShading: true, side: THREE.DoubleSide }), palmTrunk: L(0x8a6a4a, { map: ctx.TX.bark }),
    mosaic: [0x3fa0d0, 0xd04a7a, 0x4ad08a, 0xe0c040].map((c) => new THREE.MeshBasicMaterial({ color: c })),
  };
  const G = {
    roof4: new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4),
    cyl8: new THREE.CylinderGeometry(1, 1, 1, 8), cone8: new THREE.ConeGeometry(1, 1, 8), torus: new THREE.TorusGeometry(1, 0.18, 6, 16),
    ball: new THREE.SphereGeometry(1, 10, 8),
  };
  // gable roof: two sloped planes meeting at a ridge; alongZ = ridge runs along z (else along x)
  const gable = (mat, x, y, z, alongZ, len, span, pitch, th = 0.35) => {
    const half = span / 2, slope = half / Math.cos(pitch) + 0.3, yc = y + Math.tan(pitch) * half / 2;
    for (const sd of [-1, 1]) {
      if (alongZ) decor(GEO.box, mat, x + sd * half / 2, yc, z, 0, 0, -sd * pitch, slope, th, len);
      else decor(GEO.box, mat, x, yc, z + sd * half / 2, sd * pitch, 0, 0, len, th, slope);
    }
  };

  // =================================================================
  // NEO-KYOTO (Japanese quarter)
  // =================================================================
  {
    const px = 86, pz = -178;
    // stone plaza
    box(84, 0, -168, 64, 0.12, 50, 0x8f8a82, 'conc', { cast: false });
    // ---- giant five-storey pagoda (landmark)
    let y = 0.12;
    box(px, y, pz, 16, 1.4, 16, 0x9a958c, 'conc'); y += 1.4;                 // stone podium
    for (let i = 0; i < 5; i++) {
      const s = 11 - i * 1.6, h = 4.4 - i * 0.25;
      decor(GEO.box, i === 0 ? D.wood : D.redDark, px, y + h / 2, pz, 0, 0, 0, s, h, s);
      // red columns + white panel band
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) decor(GEO.box, D.red, px + sx * (s / 2 + 0.05), y + h / 2, pz + sz * (s / 2 + 0.05), 0, 0, 0, 0.5, h, 0.5);
      decor(GEO.box, D.plaster, px, y + h * 0.8, pz, 0, 0, 0, s + 0.12, h * 0.18, s + 0.12);
      if (i === 0) C.add(px, y, pz, s, h, s); else C.add(px, y, pz, s, h + 1.4, s);
      y += h;
      // wide eave + tiled hip roof with upturned golden corner tips
      const e = s + 5.2 - i * 0.4;
      decor(GEO.box, D.black, px, y + 0.18, pz, 0, 0, 0, e, 0.36, e);
      decor(G.roof4, D.tile, px, y + 0.36 + 0.7, pz, 0, 0, 0, e * 0.98, 1.4, e * 0.98);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) decor(G.cone8, D.gold, px + sx * e * 0.48, y + 0.5, pz + sz * e * 0.48, sz * 0.7, 0, -sx * 0.7, 0.18, 0.9, 0.18);
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; decor(GEO.blob, D.lantern, px + Math.cos(a) * (e * 0.46), y - 0.5, pz + Math.sin(a) * (e * 0.46), 0, 0, 0, 0.3, 0.42, 0.3); }
      halos.push([px, y - 0.4, pz, 'amber', e * 0.8]);
      y += 1.6;
    }
    // sorin spire: golden mast with nine rings
    decor(GEO.cyl6, D.gold, px, y + 5, pz, 0, 0, 0, 0.3, 10, 0.3);
    for (let k = 0; k < 9; k++) decor(G.torus, D.gold, px, y + 1.5 + k * 0.85, pz, Math.PI / 2, 0, 0, 0.9 - k * 0.05, 0.9 - k * 0.05, 0.9);
    decor(G.ball, D.gold, px, y + 10.4, pz, 0, 0, 0, 0.55, 0.55, 0.55);
    halos.push([px, y + 10, pz, 'amber', 6]);
    loot(px + 9, 0.12, pz); loot(px - 9, 0.12, pz);

    // ---- huge red torii gate at the plaza entrance (landmark)
    const tx = 84, tz = -146, TW = 16, TH = 17;
    for (const sd of [-1, 1]) {
      decor(GEO.cyl, D.red, tx + sd * TW / 2, TH / 2, tz, 0, 0, 0, 0.95, TH, 0.95);
      decor(GEO.cyl, D.black, tx + sd * TW / 2, 0.9, tz, 0, 0, 0, 1.15, 1.8, 1.15);
      C.circle(tx + sd * TW / 2, tz, 1.05, TH);
    }
    decor(GEO.box, D.red, tx, TH - 3.2, tz, 0, 0, 0, TW + 3, 1.0, 1.3);                    // nuki
    decor(GEO.box, D.red, tx, TH + 0.2, tz, 0, 0, 0, TW + 4.5, 1.1, 1.7);                  // shimaki
    decor(GEO.box, D.black, tx, TH + 1.1, tz, 0, 0, 0, TW + 6, 0.9, 2.1);                  // kasagi
    for (const sd of [-1, 1]) decor(GEO.box, D.black, tx + sd * (TW / 2 + 3.6), TH + 1.45, tz, 0, 0, sd * 0.28, 2.6, 0.7, 2.1);   // upturned ends
    decor(GEO.box, D.black, tx, TH - 1.4, tz, 0, 0, 0, 1.6, 3, 0.5);                       // plaque
    sign('新京都', '#ffd27a', tx, TH - 1.4, tz + 0.3, 0, 1.3, 2.4);
    sign('NEO-KYOTO', '#ff3f5a', tx, 4, tz + 1.2, 0, 7, 1.2);

    // ---- machiya houses with tiled roofs (some enterable/lootable)
    const houses = [[58, -190, 10, 8, true], [58, -160, 9, 8, false], [112, -192, 9, 8, true], [113, -158, 10, 8, false], [70, -146, 8, 7, false], [102, -145, 8, 7, false], [56, -175, 8, 6, false], [114, -175, 8, 6, true]];
    for (const [hx, hz, w, d, enter] of houses) {
      if (!free(hx, hz, w + 2, d + 2)) continue;
      if (enter) world.building(hx, hz, w, d, 3.8, 1, 0xd9cfb8);
      else { box(hx, 0, hz, w, 3.6, d, 0x5a3a26, 'facade'); decor(GEO.box, D.plaster, hx, 2.4, hz, 0, 0, 0, w + 0.05, 1.2, d + 0.05); loot(hx + w / 2 + 1, 0, hz); }
      const top = enter ? 3.8 : 3.6;
      decor(GEO.box, D.black, hx, top + 0.15, hz, 0, 0, 0, w + 2.2, 0.3, d + 2.2);
      decor(G.roof4, D.tile, hx, top + 0.3 + 1.1, hz, 0, 0, 0, w + 2, 2.2, d + 2);
      // red paper lanterns + noren curtain at the front
      for (const sd of [-1, 1]) { decor(GEO.blob, D.lantern, hx + sd * (w / 2 - 1), 2.8, hz + d / 2 + 0.7, 0, 0, 0, 0.35, 0.5, 0.35); halos.push([hx + sd * (w / 2 - 1), 2.8, hz + d / 2 + 0.7, 'amber', 2.5]); }
      decor(GEO.box, D.red, hx, 2.6, hz + d / 2 + 0.06, 0, 0, 0, 2.4, 1.0, 0.05);
      if (R() < 0.7) sign(pick(['居酒屋', 'すし', 'ラーメン', '茶屋', '旅館', 'カラオケ']), pick(['#ff3f5a', '#ffd27a', '#35e8ff']), hx, top + 2.6, hz + d / 2 + 1.2, 0, 2.6, 0.9);
    }
    // ---- sakura trees + stone lanterns
    const sakura = (x, z, s) => {
      decor(GEO.cyl6, M.bark, x, 2 * s, z, 0, 0, 0.08, 0.35 * s, 4 * s, 0.35 * s);
      for (let k = 0; k < 3; k++) { const a = R() * 6.28; decor(GEO.cyl6, M.bark, x + Math.cos(a) * 1.2 * s, 4.2 * s, z + Math.sin(a) * 1.2 * s, 0, -a, Math.PI / 2 - 0.6, 0.2 * s, 2.6 * s, 0.2 * s); }
      for (let k = 0; k < 6; k++) decor(GEO.blob, R() < 0.5 ? D.sakura : D.sakura2, x + rand(-2.4, 2.4) * s, rand(4.6, 6.4) * s, z + rand(-2.4, 2.4) * s, R(), R() * 6, 0, rand(1.8, 2.8) * s, rand(1.2, 1.8) * s, rand(1.8, 2.8) * s);
      for (let k = 0; k < 8; k++) decor(GEO.box, D.sakura2, x + rand(-4, 4) * s, 0.03, z + rand(-4, 4) * s, 0, R() * 6, 0, rand(0.6, 1.4), 0.02, rand(0.6, 1.4));   // fallen petals
      C.circle(x, z, 0.4 * s, 4 * s);
    };
    for (const [x, z] of [[66, -170], [102, -170], [70, -194], [100, -196], [60, -150], [110, -152], [76, -158], [94, -158]]) if (free(x, z, 2, 2)) sakura(x, z, rand(0.9, 1.25));
    const toro = (x, z) => { box(x, 0, z, 0.9, 1.1, 0.9, 0x9a958c, 'conc'); decor(GEO.box, D.stone, x, 1.4, z, 0, 0, 0, 0.5, 0.6, 0.5); decor(GEO.box, D.lantern, x, 1.9, z, 0, 0, 0, 0.7, 0.45, 0.7); decor(G.roof4, D.stone, x, 2.5, z, 0, 0, 0, 1.3, 0.6, 1.3); C.add(x, 0, z, 0.7, 2.7, 0.7); halos.push([x, 1.9, z, 'amber', 2]); };
    for (let i = 0; i < 6; i++) { toro(78 - 0, -152 - i * 4.4); toro(90, -152 - i * 4.4); }
    loot(84, 0.12, -162); loot(84, 0.12, -172);
  }

  // =================================================================
  // SIAM TOWN (Thai quarter)
  // =================================================================
  {
    box(160, 0, 76, 74, 0.12, 68, 0x9a8f7e, 'conc', { cast: false });
    // ---- Wat Arun-style prang (landmark): stepped terraces + tall tapered tower + corner prangs
    const wx = 172, wz = 84;
    const prang = (x, z, H, r0, base = 0, col = true) => {
      const N = 14;
      let y = base;
      for (let i = 0; i < N; i++) {
        const t = i / N, r = r0 * (1 - t * 0.78) * (i % 3 === 2 ? 1.08 : 1), h = H / N;
        decor(G.cyl8, i % 3 === 2 ? D.cream : D.white, x, y + h / 2, z, 0, Math.PI / 8, 0, r, h, r);
        if (i % 3 === 2) for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; decor(GEO.box, D.mosaic[k % 4], x + Math.cos(a) * r * 1.01, y + h / 2, z + Math.sin(a) * r * 1.01, 0, -a, 0, 0.12, h * 0.5, r * 0.5); }
        if (col && i < 6) C.circle(x, z, r * 0.95, h + 0.05, y);
        y += h;
      }
      // trident spire
      decor(GEO.cyl6, D.gold, x, y + H * 0.08, z, 0, 0, 0, 0.12 * r0 / 3, H * 0.16, 0.12 * r0 / 3);
      decor(G.cone8, D.gold, x, y + H * 0.18, z, 0, 0, 0, 0.25 * r0 / 3, H * 0.06, 0.25 * r0 / 3);
      halos.push([x, y + H * 0.1, z, 'amber', H * 0.15]);
      return y;
    };
    // terraces with front stairs
    const terr = [[26, 2.2], [20, 2.2], [14, 2.2]];
    let ty = 0.12;
    for (const [s, h] of terr) { box(wx, ty, wz, s, h, s, 0xe2d6b8, 'conc'); for (let k = 0; k < 5; k++) box(wx, ty, wz - s / 2 - 0.5 - (4 - k) * 0.7, 4, (k + 1) * h / 5, 0.7, 0xd8ccb0, 'conc'); ty += h; }
    prang(wx, wz, 38, 5.2, ty);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) prang(wx + sx * 10.5, wz + sz * 10.5, 13, 1.9, 2.32, true);
    sign('วัดอรุณ 2099', '#ffd27a', wx, 10, wz - 13.5, 0, 6, 1.3);
    for (const [x, z] of [[wx + 11, wz - 11], [wx - 11, wz + 11], [wx, wz + 11]]) loot(x, 6.72, z);

    // ---- ubosot (ordination hall) with layered orange/green roofs + chofa finials
    const ux = 138, uz = 62, UL = 20, UW = 11;
    box(ux, 0.12, uz, UW + 4, 1.2, UL + 4, 0xe2d6b8, 'conc');
    box(ux, 1.32, uz, UW, 6, UL, 0xf1ece0, 'conc');
    for (let i = 0; i < 6; i++) for (const sd of [-1, 1]) { const z = uz - UL / 2 + 1.5 + i * (UL - 3) / 5; decor(G.cyl8, D.gold, ux + sd * (UW / 2 + 1.2), 1.32 + 3.2, z, 0, 0, 0, 0.35, 6.4, 0.35); C.circle(ux + sd * (UW / 2 + 1.2), z, 0.35, 6.4, 1.32); }
    const roofY = 7.6;
    gable(D.thOrange, ux, roofY, uz, true, UL + 3, UW + 5, 0.75);
    gable(D.thGreen, ux, roofY - 0.35, uz, true, UL + 4, UW + 6.5, 0.75, 0.2);
    gable(D.thOrange, ux, roofY + 2.6, uz, true, UL - 3, UW + 1, 0.85);
    for (const sd of [-1, 1]) {
      const gz = uz + sd * (UL / 2 + 1.5);
      decor(G.cone8, D.gold, ux, roofY + 6.6, gz, -sd * 0.5, 0, 0, 0.25, 2.2, 0.25);                 // chofa
      decor(GEO.box, D.gold, ux, roofY + 2.4, gz + sd * 0.1, 0, 0, 0, 6, 4.2, 0.2);                  // gable face
      for (const sx of [-1, 1]) decor(GEO.box, D.gold, ux + sx * 3.4, roofY + 2.2, gz, 0, 0, sx * 0.75, 0.25, 6.4, 0.25);   // naga bargeboards
    }
    halos.push([ux, roofY + 6.5, uz - UL / 2 - 1.5, 'amber', 3], [ux, roofY + 6.5, uz + UL / 2 + 1.5, 'amber', 3]);
    sign('โบสถ์', '#ffd27a', ux, 5.2, uz - UL / 2 - 0.1, Math.PI, 3, 1);
    loot(ux, 1.32, uz - UL / 2 - 1.2); loot(ux + UW / 2 + 2, 1.32, uz);

    // ---- golden chedi
    const cx2 = 140, cz2 = 100;
    box(cx2, 0.12, cz2, 14, 1.6, 14, 0xe2d6b8, 'conc'); box(cx2, 1.72, cz2, 10, 1.6, 10, 0xe2d6b8, 'conc');
    const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16; const r = t < 0.15 ? 4.4 : t < 0.55 ? 4.4 * Math.sin((1 - (t - 0.15) / 0.4) * Math.PI / 2 + 0.25) + 0.3 : 1.1 * (1 - (t - 0.55) / 0.45) + 0.08; pts.push(new THREE.Vector2(Math.max(0.08, r), t * 20)); }
    decor(new THREE.LatheGeometry(pts, 18), D.gold, cx2, 3.32, cz2);
    C.circle(cx2, cz2, 4.2, 8, 3.32);
    halos.push([cx2, 12, cz2, 'amber', 10]);

    // ---- the Giant Swing (Sao Ching Cha)
    const gx = 122, gz = 88;
    box(gx, 0.12, gz, 14, 0.8, 5, 0xd8d0c0, 'conc');
    for (const sd of [-1, 1]) { box(gx + sd * 5, 0.92, gz, 1.3, 20, 1.3, 0xb0222a, 'metal'); decor(GEO.box, D.white, gx + sd * 5, 1.6, gz, 0, 0, 0, 1.9, 1.4, 1.9); }
    decor(GEO.box, D.red, gx, 21.3, gz, 0, 0, 0, 12.6, 1.0, 1.2);
    decor(GEO.box, D.red, gx, 19.8, gz, 0, 0, 0, 10.5, 0.5, 0.6);
    for (const sd of [-1, 1]) decor(GEO.box, D.gold, gx + sd * 6.4, 21.8, gz, 0, 0, sd * 0.4, 0.4, 1.4, 0.4);
    sign('เสาชิงช้า', '#ff3f5a', gx, 3.5, gz - 2.6, Math.PI, 3.4, 0.9);

    // ---- shophouses, tuk-tuks, palms, street signs
    const shops = [[150, 46, 12, 8], [182, 46, 12, 8], [190, 66, 8, 12], [126, 106, 10, 8], [160, 106, 12, 8], [186, 106, 10, 8]];
    const pastel = [0xe8c58a, 0x9cc9b8, 0xe8a0a0, 0xa8b8e0, 0xf0e090];
    for (const [x, z, w, d] of shops) if (free(x, z, w + 1, d + 1)) {
      world.building(x, z, w, d, 3.6, 2, pick(pastel));
      decor(GEO.box, D.tile2, x, 7.4, z, 0, 0, 0, w + 0.8, 0.4, d + 0.8);
      sign(pick(['ก๋วยเตี๋ยวเรือ', 'ข้าวมันไก่', 'นวดแผนไทย', 'ส้มตำ', 'ตลาดน้ำ', 'ชาไทย', 'ร้านทอง', 'ซ่อมไซบอร์ก']), pick(['#ff3fb4', '#ffd27a', '#4dff9a', '#35e8ff']), x, 4.6, z - d / 2 - 0.25, Math.PI, Math.min(5, w * 0.45), 1.1);
    }
    const tuk = (x, z, ry) => {
      const col = pick([0x1f7ac0, 0xe0a020, 0x2aa060, 0xc03040]);
      decor(GEO.box, L(col), x, 0.75, z, 0, ry, 0, 2.6, 0.8, 1.4);
      decor(GEO.box, M.mechDark, x, 1.95, z, 0, ry, 0, 2.4, 0.12, 1.5);
      for (const k of [-1, 1]) decor(GEO.box, M.mechDark, x + Math.cos(ry) * k * 1.1, 1.4, z - Math.sin(ry) * k * 1.1, 0, ry, 0, 0.1, 1.1, 1.4);
      for (const [ox, oz] of [[1, 0], [-0.9, 0.6], [-0.9, -0.6]]) decor(GEO.cyl, M.mechDark, x + ox * Math.cos(ry) + oz * Math.sin(ry), 0.32, z - ox * Math.sin(ry) + oz * Math.cos(ry), Math.PI / 2, ry, 0, 0.32, 0.25, 0.32);
      C.obb(x, 1, z, 0, ry, 0, 2.8, 2, 1.5, 1);
    };
    for (const [x, z, r] of [[132, 78, 0.3], [150, 72, -0.5], [158, 58, 1.6], [176, 60, 0.1], [186, 92, 2.4]]) if (free(x, z, 3, 3)) tuk(x, z, r);
    const palm = (x, z, s) => {
      const lean = rand(-0.15, 0.15), H = 10 * s;
      decor(GEO.cyl6, D.palmTrunk, x, H / 2, z, lean, 0, lean, 0.28 * s, H, 0.28 * s);
      const tx = x + Math.sin(lean) * H * 0.5, tz = z - Math.sin(lean) * H * 0.5;
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; decor(GEO.cone, D.palm, tx + Math.cos(a) * 2.2 * s, H + 0.2, tz + Math.sin(a) * 2.2 * s, 0, -a, Math.PI / 2 + 0.35, 0.55 * s, 4.6 * s, 0.08 * s); }
      C.circle(x, z, 0.35 * s, H * 0.6);
    };
    for (const [x, z] of [[128, 50], [128, 70], [160, 64], [188, 52], [194, 82], [152, 96], [130, 96], [176, 102], [196, 100], [166, 46]]) if (free(x, z, 1.5, 1.5)) palm(x, z, rand(0.9, 1.2));
    sign('SIAM TOWN', '#4dff9a', 124, 6, 58, -Math.PI / 2, 6, 1.4);
    sign('สวัสดี', '#ffd27a', 130, 7.5, 44, Math.PI, 4, 1.2);
  }

  // =================================================================
  // EAST BLOCKS: dense cyberpunk city between the market and the crater
  // =================================================================
  {
    const NEON = ['#ff3fb4', '#35e8ff', '#a45cff', '#ffb43a', '#4dff9a'];
    const spots = [[138, -100], [158, -104], [182, -100], [140, -76], [164, -80], [188, -72], [146, -52], [172, -50]];
    for (const [x, z] of spots) {
      const w = rand(9, 13), d = rand(9, 12);
      if (!free(x, z, w + 2, d + 2)) continue;
      if (R() < 0.55) { world.building(x, z, w, d, 4, 2 + Math.floor(R() * 2), pick([0x7d838a, 0x6f7680, 0x8a8f96])); loot(x + w / 2 + 1.2, 0, z); }
      else {
        const H = rand(24, 46);
        box(x, 0, z, w, H, d, 0x6f7680, 'facade');
        const nc = pick(['cyan', 'pink', 'purple']);
        decor(GEO.box, M.neon[nc], x - w / 2 - 0.1, H * 0.5, z, 0, 0, 0, 0.14, H * 0.7, 0.4); halos.push([x - w / 2 - 0.5, H * 0.5, z, nc, 6]);
        sign(pick(['ネオン', 'HOTEL', 'ไซเบอร์', 'DATA', 'カフェ', 'BAR']), pick(NEON), x, H * 0.7, z + d / 2 + 0.15, 0, w * 0.6, 1.4);
        for (let k = 0; k < 4; k++) box(x + rand(-w, w), 0, z + d / 2 + rand(1, 3), rand(1.2, 2.5), rand(0.6, 1.4), rand(1.2, 2.5), 0x86827e, 'conc');
      }
    }
    for (const [x, z] of [[152, -90], [176, -88], [130, -62], [192, -46]]) if (free(x, z, 4, 4)) tree(x, z, rand(0.4, 0.55));
  }

  // =================================================================
  // SOUTH STRIP: shophouse row between the city and the port
  // =================================================================
  {
    for (let x = -100; x <= 110; x += 22) {
      const z = 134 + rand(-3, 3), w = rand(10, 14);
      if (Math.abs(x) < 14 || !free(x, z, w + 2, 10)) continue;
      if (R() < 0.6) { world.building(x, z, w, 9, 3.8, 2, pick([0x8a8f96, 0x9a8f7e, 0x7d838a])); loot(x, 0, z - 6); }
      else { box(x, 0, z, w, rand(8, 16), 9, 0x8a8f96, 'facade'); }
    }
  }

  // =================================================================
  // MORE FOREST: extra giants in the jungle + groves along the cliffs
  // =================================================================
  {
    for (let i = 0; i < 9; i++) { const x = -165 + rand(-26, 26), z = rand(-112, 112); if (free(x, z, 6, 6)) tree(x, z, rand(0.4, 0.65)); }
    const grove = [[-100, -190], [-60, -192], [-190, -100], [-192, 100], [-100, 190], [190, -30], [192, 120], [60, 192], [-30, -194], [128, 190]];
    for (const [x, z] of grove) if (free(x, z, 6, 6)) tree(x, z, rand(0.35, 0.5));
  }
  return {};
}
module.exports = { build };
