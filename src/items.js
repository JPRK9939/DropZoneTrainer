'use strict';
// =====================================================================
// Loot item models (everything except guns)
// Each item keeps its identity colour (same colour as the ring / HUD)
// but now has a real, readable shape: ammo boxes with bullets on top,
// shotgun shells, syringe, med kit, shield cell, battery, grenades, armour.
// body = lit parts (vertex colours), glow = unlit emissive parts.
// =====================================================================
const THREE = require('three');
const { mergeParts } = require('./robots');

const BRASS = 0xc9a54a, STEEL = 0x8c96a2, DARK = 0x23272d, OLIVE = 0x3d4436, WHITE = 0xeef1f3, GLASS = 0xcfe0e8;
const AMMO_COL = { light: 0xe0a040, heavy: 0x40c0a0, shells: 0xff5a3a, sniper: 0x6a7cff };
const P = Math.PI;

// part: [kind, args, x,y,z, rx,ry,rz, color, sx,sy,sz]
function bullets(out, glow, n, spacing, r, h, tipCol, y0, z0 = 0, tipH = h * 0.45) {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * spacing;
    out.push(['cyl', [r, r, h, 10], x, y0 + h / 2, z0, 0, 0, 0, BRASS]);
    out.push(['cyl', [r * 1.08, r * 1.08, h * 0.08, 10], x, y0 + h * 0.04, z0, 0, 0, 0, 0x9a7a30]); // rim
    glow.push(['cyl', [r * 0.12, r, tipH, 10], x, y0 + h + tipH / 2, z0, 0, 0, 0, tipCol]);
  }
}
function itemParts(kind, key) {
  const body = [], glow = [];
  if (kind === 'ammo') {
    const c = AMMO_COL[key];
    if (key === 'light') {
      body.push(['box', [0.3, 0.13, 0.2], 0, 0.065, 0, 0, 0, 0, OLIVE]);
      body.push(['box', [0.302, 0.04, 0.202], 0, 0.07, 0, 0, 0, 0, c]);                   // colour band
      body.push(['box', [0.08, 0.02, 0.04], 0, 0.14, 0.07, 0, 0, 0, DARK]);               // handle
      bullets(body, glow, 6, 0.045, 0.012, 0.06, c, 0.13, -0.03);
    } else if (key === 'heavy') {
      body.push(['box', [0.32, 0.17, 0.22], 0, 0.085, 0, 0, 0, 0, OLIVE]);
      body.push(['box', [0.322, 0.05, 0.222], 0, 0.09, 0, 0, 0, 0, c]);
      body.push(['box', [0.33, 0.025, 0.23], 0, 0.17, 0, 0, 0, 0, DARK]);                 // lid rim
      bullets(body, glow, 4, 0.07, 0.019, 0.08, c, 0.18, -0.02);
    } else if (key === 'shells') {
      for (let layer = 0; layer < 2; layer++) for (let i = 0; i < 4 - layer; i++) {
        const x = (i - (3 - layer) / 2) * 0.075, y = 0.04 + layer * 0.065;
        body.push(['cyl', [0.034, 0.034, 0.12, 12], x, y, 0, P / 2, 0, 0, c]);             // red hull
        body.push(['cyl', [0.036, 0.036, 0.035, 12], x, y, 0.075, P / 2, 0, 0, BRASS]);    // brass head
        glow.push(['cyl', [0.022, 0.022, 0.004, 10], x, y, -0.061, P / 2, 0, 0, 0xffb090]);
      }
    } else { // sniper
      body.push(['box', [0.26, 0.04, 0.09], 0, 0.02, 0, 0, 0, 0, c]);                    // stripper clip
      body.push(['box', [0.27, 0.012, 0.1], 0, 0.046, 0, 0, 0, 0, DARK]);
      bullets(body, glow, 4, 0.06, 0.016, 0.15, c, 0.05, 0, 0.07);
    }
  } else if (kind === 'heal') {
    if (key === 'syringe') {
      const rz = 0.5;
      body.push(['cyl', [0.034, 0.034, 0.24, 14], 0, 0.1, 0, 0, 0, rz, GLASS]);           // barrel
      glow.push(['cyl', [0.027, 0.027, 0.16, 12], -0.016, 0.07, 0, 0, 0, rz, 0xff4a5a]);  // liquid
      body.push(['cyl', [0.05, 0.05, 0.012, 14], 0.058, 0.205, 0, 0, 0, rz, STEEL]);      // finger flange
      body.push(['cyl', [0.01, 0.01, 0.1, 6], 0.08, 0.245, 0, 0, 0, rz, STEEL]);          // plunger rod
      body.push(['cyl', [0.032, 0.032, 0.012, 12], 0.1, 0.29, 0, 0, 0, rz, 0xff6b6b]);    // thumb press
      body.push(['cyl', [0.004, 0.004, 0.09, 4], -0.08, -0.04, 0, 0, 0, rz, 0xdddddd]);   // needle
      body.push(['cyl', [0.012, 0.03, 0.03, 10], -0.06, -0.012, 0, 0, 0, rz, STEEL]);
    } else if (key === 'medkit') {
      body.push(['box', [0.36, 0.22, 0.13], 0, 0.11, 0, 0, 0, 0, WHITE]);                 // case
      body.push(['box', [0.37, 0.03, 0.14], 0, 0.11, 0, 0, 0, 0, 0xc8ccd0]);             // seam
      body.push(['tor', [0.06, 0.012, 12], 0, 0.235, 0, 0, 0, 0, DARK, 1, 1, 1]);         // handle
      body.push(['box', [0.04, 0.03, 0.03], -0.12, 0.2, 0.066, 0, 0, 0, STEEL]); body.push(['box', [0.04, 0.03, 0.03], 0.12, 0.2, 0.066, 0, 0, 0, STEEL]); // latches
      for (const zf of [1, -1]) { glow.push(['box', [0.12, 0.035, 0.006], 0, 0.11, zf * 0.068, 0, 0, 0, 0xff2a2a]); glow.push(['box', [0.035, 0.12, 0.006], 0, 0.11, zf * 0.068, 0, 0, 0, 0xff2a2a]); }
    } else if (key === 'cell') {
      body.push(['cyl', [0.055, 0.055, 0.17, 14], 0, 0.085, 0, 0, 0, 0, DARK]);
      body.push(['cyl', [0.06, 0.06, 0.03, 14], 0, 0.015, 0, 0, 0, 0, WHITE]);            // caps
      body.push(['cyl', [0.06, 0.06, 0.03, 14], 0, 0.155, 0, 0, 0, 0, WHITE]);
      body.push(['cyl', [0.02, 0.02, 0.03, 8], 0, 0.185, 0, 0, 0, 0, STEEL]);             // contact
      glow.push(['cyl', [0.057, 0.057, 0.08, 14], 0, 0.085, 0, 0, 0, 0, 0x5cb8ff]);       // charge window
    } else { // battery
      body.push(['box', [0.2, 0.26, 0.1], 0, 0.13, 0, 0, 0, 0, DARK]);
      body.push(['box', [0.21, 0.04, 0.11], 0, 0.245, 0, 0, 0, 0, 0x2d5fd0]);             // top band
      body.push(['box', [0.21, 0.04, 0.11], 0, 0.02, 0, 0, 0, 0, 0x2d5fd0]);
      body.push(['cyl', [0.018, 0.018, 0.04, 8], -0.05, 0.285, 0, 0, 0, 0, STEEL]); body.push(['cyl', [0.018, 0.018, 0.04, 8], 0.05, 0.285, 0, 0, 0, 0, STEEL]); // terminals
      for (let i = 0; i < 4; i++) glow.push(['box', [0.12, 0.028, 0.006], 0, 0.07 + i * 0.045, 0.053, 0, 0, 0, 0x3d9dff]); // charge bars
      glow.push(['box', [0.006, 0.16, 0.06], 0.103, 0.13, 0, 0, 0, 0, 0x3d9dff]);
    }
  } else if (kind === 'nade') {
    if (key === 'frag') {
      body.push(['sph', [0.07, 14, 10], 0, 0.08, 0, 0, 0, 0, OLIVE, 1, 1.15, 1]);
      for (const y of [0.05, 0.08, 0.11]) body.push(['tor', [0.069, 0.006, 16], 0, y, 0, P / 2, 0, 0, 0x2c3127]);  // grooves
      body.push(['cyl', [0.022, 0.026, 0.04, 10], 0, 0.165, 0, 0, 0, 0, STEEL]);         // fuse head
      body.push(['box', [0.02, 0.012, 0.11], 0, 0.17, 0.05, -0.5, 0, 0, STEEL]);          // spoon lever
      body.push(['tor', [0.02, 0.004, 12], 0.035, 0.18, 0, 0, P / 2, 0, 0xd8dde2]);       // pin ring
      glow.push(['tor', [0.071, 0.007, 16], 0, 0.115, 0, P / 2, 0, 0, 0xff6a3a]);         // neon band
    } else { // smoke
      body.push(['cyl', [0.052, 0.052, 0.18, 14], 0, 0.09, 0, 0, 0, 0, 0x8c959c]);
      body.push(['cyl', [0.054, 0.054, 0.04, 14], 0, 0.06, 0, 0, 0, 0, WHITE]);           // white band
      body.push(['cyl', [0.045, 0.05, 0.03, 12], 0, 0.195, 0, 0, 0, 0, DARK]);            // cap
      for (const a of [0, 1.6, 3.2, 4.8]) body.push(['cyl', [0.008, 0.008, 0.01, 6], Math.cos(a) * 0.05, 0.15, Math.sin(a) * 0.05, P / 2, -a, 0, DARK]); // vents
      body.push(['box', [0.02, 0.012, 0.1], 0, 0.205, 0.045, -0.4, 0, 0, STEEL]);
      glow.push(['cyl', [0.0535, 0.0535, 0.012, 14], 0, 0.11, 0, 0, 0, 0, 0xd8f4ff]);
    }
  } else if (kind === 'armor') {
    const c = key;
    body.push(['box', [0.36, 0.42, 0.14], 0, 0.21, 0, 0, 0, 0, DARK]);                    // vest
    body.push(['box', [0.1, 0.12, 0.15], -0.13, 0.43, 0, 0, 0, 0, DARK]); body.push(['box', [0.1, 0.12, 0.15], 0.13, 0.43, 0, 0, 0, 0, DARK]); // shoulders
    body.push(['box', [0.28, 0.26, 0.03], 0, 0.24, 0.075, 0, 0, 0, STEEL]);
    glow.push(['box', [0.24, 0.2, 0.01], 0, 0.25, 0.092, 0, 0, 0, c]);
  }
  return { body, glow };
}

const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const cache = new Map();
function itemGeos(kind, key) {
  const k = kind + ':' + key;
  if (!cache.has(k)) {
    const p = itemParts(kind, key);
    cache.set(k, { body: p.body.length ? mergeParts(p.body) : null, glow: p.glow.length ? mergeParts(p.glow) : null });
  }
  return cache.get(k);
}
// group with the lit body + glowing parts; scaled so items read well on the floor
function itemMesh(kind, key, scale = 1.35) {
  const g = new THREE.Group();
  const geo = itemGeos(kind, key);
  if (geo.body) { const m = new THREE.Mesh(geo.body, bodyMat); m.castShadow = true; g.add(m); }
  if (geo.glow) g.add(new THREE.Mesh(geo.glow, glowMat));
  g.scale.setScalar(scale);
  return g;
}

module.exports = { itemMesh };
