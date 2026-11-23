'use strict';
// =====================================================================
// Robot characters (third person) + robot hands (first person)
//
// Like most FPS games there are two models:
//  - full body robot that other players see (built per legend, ~14 draw calls)
//  - detailed first-person arms/hands with fingers that only you see
//
// Each bone is ONE merged mesh with vertex colours (paint / frame / dark),
// plus one emissive "glow" mesh on head and chest. Geometry is cached per
// legend + paint colour, so 60 robots stay cheap.
// =====================================================================
const THREE = require('three');
const V3 = THREE.Vector3;

// ---------- geometry merge helper (parts -> one BufferGeometry with colors)
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new V3(), _p = new V3(), _c = new THREE.Color();
const _proto = new Map();
function proto(kind, a) {
  const k = kind + a.join(',');
  if (!_proto.has(k)) {
    let g;
    if (kind === 'box') g = new THREE.BoxGeometry(a[0], a[1], a[2]);
    else if (kind === 'cyl') g = new THREE.CylinderGeometry(a[0], a[1], a[2], a[3] || 10);
    else if (kind === 'sph') g = new THREE.SphereGeometry(a[0], a[1] || 10, a[2] || 8);
    else if (kind === 'oct') g = new THREE.OctahedronGeometry(a[0], 0);
    else if (kind === 'tor') g = new THREE.TorusGeometry(a[0], a[1], 6, a[2] || 16);
    else if (kind === 'cap') g = new THREE.CapsuleGeometry(a[0], a[1], 3, a[2] || 8);
    g = g.index ? g.toNonIndexed() : g;
    _proto.set(k, g);
  }
  return _proto.get(k);
}
// part: [kind, args, x,y,z, rx,ry,rz, colorHex, sx?,sy?,sz?]
function mergeParts(parts) {
  let n = 0;
  for (const p of parts) n += proto(p[0], p[1]).attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  const nm = new THREE.Matrix3();
  for (const p of parts) {
    const g = proto(p[0], p[1]);
    _e.set(p[5] || 0, p[6] || 0, p[7] || 0);
    _m4.compose(_p.set(p[2], p[3], p[4]), _q.setFromEuler(_e), _s.set(p[9] || 1, p[10] || 1, p[11] || 1));
    nm.getNormalMatrix(_m4);
    _c.setHex(p[8]);
    const P = g.attributes.position, N = g.attributes.normal;
    const v = new V3();
    for (let i = 0; i < P.count; i++, o++) {
      v.fromBufferAttribute(P, i).applyMatrix4(_m4); pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[o * 3] = v.x; nor[o * 3 + 1] = v.y; nor[o * 3 + 2] = v.z;
      col[o * 3] = _c.r; col[o * 3 + 1] = _c.g; col[o * 3 + 2] = _c.b;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

// ---------- materials
const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const glowMats = new Map();
function glowMat(hex) {
  if (!glowMats.has(hex)) glowMats.set(hex, new THREE.MeshBasicMaterial({ color: hex }));
  return glowMats.get(hex);
}
const FRAME = 0x2a2f37, DARK = 0x16191e, STEEL = 0x6c7580, JOINT = 0x3b424c;

// =====================================================================
// Legend designs. Every function returns parts per bone, in bone-local
// space. Bones: hips, spine(torso), head, uArmL, fArmL, uArmR, fArmR,
// thighL, shinL, thighR, shinR. Limbs hang along -y from their pivot.
// paint = main colour, acc = accent glow colour.
// =====================================================================
function limbParts(paint, style) {
  const w = style.limbW || 1, bulk = style.bulk || 1;
  return {
    uArm: [
      ['sph', [0.085 * bulk, 10, 8], 0, 0, 0, 0, 0, 0, JOINT],                              // shoulder joint
      ['box', [0.13 * w * bulk, 0.26, 0.13 * w * bulk], 0, -0.15, 0, 0, 0, 0, paint],        // upper arm armour
      ['box', [0.07, 0.3, 0.07], 0, -0.15, 0, 0, 0, 0, FRAME],                               // inner frame
      ['box', [0.16 * bulk, 0.08, 0.16 * bulk], 0, -0.02, 0, 0, 0, 0, paint],                // shoulder cap
    ],
    fArm: [
      ['sph', [0.06, 8, 6], 0, 0, 0, 0, 0, 0, JOINT],                                         // elbow
      ['box', [0.11 * w, 0.22, 0.12 * w], 0, -0.13, 0, 0, 0, 0, paint],                     // forearm plate
      ['box', [0.05, 0.27, 0.05], 0, -0.13, 0.02, 0, 0, 0, FRAME],                            // piston
      ['box', [0.09, 0.08, 0.04], 0, -0.29, 0, 0, 0, 0, DARK],                                // palm
      ['box', [0.08, 0.06, 0.03], 0, -0.36, -0.01, 0.5, 0, 0, FRAME],                         // fingers
    ],
    thigh: [
      ['sph', [0.09, 10, 8], 0, 0, 0, 0, 0, 0, JOINT],                                        // hip joint
      ['box', [0.15 * w * bulk, 0.34, 0.16 * w * bulk], 0, -0.2, -0.01, 0, 0, 0, paint],     // thigh armour
      ['box', [0.08, 0.44, 0.08], 0, -0.22, 0.02, 0, 0, 0, FRAME],
    ],
    shin: [
      ['sph', [0.075, 8, 6], 0, 0, 0, 0, 0, 0, JOINT],                                        // knee
      ['box', [0.12 * w * bulk, 0.08, 0.06], 0, -0.02, -0.07, 0, 0, 0, paint],                // knee cap
      ['box', [0.13 * w * bulk, 0.3, 0.14 * w * bulk], 0, -0.21, 0.01, 0, 0, 0, paint],      // shin guard
      ['box', [0.06, 0.4, 0.06], 0, -0.2, 0.04, 0, 0, 0, FRAME],
      ['box', [0.13 * bulk, 0.06, 0.26], 0, -0.42, -0.04, 0, 0, 0, DARK],                     // foot
      ['box', [0.11 * bulk, 0.03, 0.1], 0, -0.4, -0.14, 0, 0, 0, FRAME],                      // toe
    ],
  };
}

const DESIGNS = {
  // VEX — skirmisher: slim, long legs, fin crest, slit visor, calf thrusters
  vex(paint, acc) {
    const L = limbParts(paint, { limbW: 0.85 });
    L.shin.push(['cyl', [0.04, 0.05, 0.12, 8], 0, -0.3, 0.1, 0, 0, 0, STEEL]);
    return {
      hips: [['box', [0.3, 0.14, 0.18], 0, 0, 0, 0, 0, 0, FRAME], ['box', [0.24, 0.08, 0.2], 0, -0.06, 0, 0, 0, 0, paint]],
      spine: [
        ['box', [0.16, 0.2, 0.13], 0, 0.1, 0, 0, 0, 0, FRAME],                                // abdomen
        ['box', [0.4, 0.3, 0.22], 0, 0.36, 0, 0, 0, 0, paint],                                // chest
        ['box', [0.3, 0.12, 0.05], 0, 0.42, -0.12, -0.15, 0, 0, FRAME],                       // chest plate
        ['box', [0.22, 0.26, 0.1], 0, 0.36, 0.15, 0, 0, 0, DARK],                             // back pack
        ['cyl', [0.035, 0.04, 0.22, 8], -0.07, 0.3, 0.22, 0, 0, 0, STEEL], ['cyl', [0.035, 0.04, 0.22, 8], 0.07, 0.3, 0.22, 0, 0, 0, STEEL],
        ['cyl', [0.05, 0.06, 0.08, 8], 0, 0.54, 0, 0, 0, 0, JOINT],                           // neck
      ],
      head: [
        ['box', [0.2, 0.17, 0.22], 0, 0.09, 0, 0, 0, 0, paint],
        ['box', [0.03, 0.12, 0.24], 0, 0.2, 0.02, 0, 0, 0, paint],                            // crest fin
        ['box', [0.21, 0.06, 0.12], 0, 0.04, 0.05, 0, 0, 0, FRAME],                           // jaw
        ['box', [0.02, 0.08, 0.1], -0.11, 0.1, 0.02, 0, 0, 0.3, STEEL], ['box', [0.02, 0.08, 0.1], 0.11, 0.1, 0.02, 0, 0, -0.3, STEEL],
      ],
      headGlow: [['box', [0.19, 0.03, 0.02], 0, 0.1, -0.11, 0, 0, 0, acc]],
      spineGlow: [['box', [0.05, 0.05, 0.02], 0, 0.42, -0.15, 0, 0, 0, acc], ['box', [0.24, 0.015, 0.02], 0, 0.3, -0.115, 0, 0, 0, acc]],
      ...L,
    };
  },
  // PULSE — recon: round sensor head with big lens, antenna, shoulder dish
  pulse(paint, acc) {
    const L = limbParts(paint, { limbW: 0.9 });
    return {
      hips: [['box', [0.3, 0.14, 0.18], 0, 0, 0, 0, 0, 0, FRAME], ['box', [0.26, 0.08, 0.2], 0, -0.06, 0, 0, 0, 0, paint]],
      spine: [
        ['box', [0.16, 0.2, 0.13], 0, 0.1, 0, 0, 0, 0, FRAME],
        ['box', [0.42, 0.3, 0.24], 0, 0.36, 0, 0, 0, 0, paint],
        ['cyl', [0.12, 0.12, 0.04, 16], 0, 0.38, -0.13, Math.PI / 2, 0, 0, FRAME],           // chest sensor ring
        ['box', [0.24, 0.28, 0.1], 0, 0.36, 0.16, 0, 0, 0, DARK],
        ['cyl', [0.012, 0.012, 0.5, 6], 0.12, 0.62, 0.18, 0.15, 0, 0, STEEL],                 // antenna
        ['cyl', [0.12, 0.02, 0.06, 12], -0.25, 0.55, 0.02, 0.3, 0, 0.6, STEEL],              // shoulder dish
        ['cyl', [0.05, 0.06, 0.08, 8], 0, 0.54, 0, 0, 0, 0, JOINT],
      ],
      head: [
        ['sph', [0.13, 14, 10], 0, 0.1, 0, 0, 0, 0, paint, 1, 0.9, 1],
        ['cyl', [0.075, 0.085, 0.05, 16], 0, 0.1, -0.12, Math.PI / 2, 0, 0, FRAME],          // lens housing
        ['tor', [0.13, 0.012, 20], 0, 0.1, 0, Math.PI / 2, 0, 0, STEEL],                       // ring
        ['box', [0.03, 0.06, 0.03], 0.12, 0.2, 0, 0, 0, 0, STEEL],
      ],
      headGlow: [['cyl', [0.055, 0.055, 0.02, 16], 0, 0.1, -0.15, Math.PI / 2, 0, 0, acc]],
      spineGlow: [['tor', [0.09, 0.012, 16], 0, 0.38, -0.15, 0, 0, 0, acc]],
      ...L,
    };
  },
  // BLITZ — assault: heavy shoulder plates, mohawk crest, V visor, missile pods
  blitz(paint, acc) {
    const L = limbParts(paint, { bulk: 1.12 });
    L.uArm.push(['box', [0.2, 0.12, 0.22], -0.02, 0.0, 0, 0, 0, 0.25, paint]);
    return {
      hips: [['box', [0.34, 0.15, 0.2], 0, 0, 0, 0, 0, 0, FRAME], ['box', [0.3, 0.1, 0.22], 0, -0.07, 0, 0, 0, 0, paint]],
      spine: [
        ['box', [0.18, 0.2, 0.15], 0, 0.1, 0, 0, 0, 0, FRAME],
        ['box', [0.48, 0.32, 0.26], 0, 0.37, 0, 0, 0, 0, paint],
        ['box', [0.4, 0.14, 0.06], 0, 0.44, -0.14, -0.2, 0, 0, FRAME],
        ['box', [0.12, 0.2, 0.18], -0.2, 0.4, 0.17, 0, 0, 0, DARK], ['box', [0.12, 0.2, 0.18], 0.2, 0.4, 0.17, 0, 0, 0, DARK], // missile pods
        ['cyl', [0.03, 0.03, 0.05, 8], -0.2, 0.52, 0.17, 0, 0, 0, STEEL], ['cyl', [0.03, 0.03, 0.05, 8], 0.2, 0.52, 0.17, 0, 0, 0, STEEL],
        ['cyl', [0.06, 0.07, 0.08, 8], 0, 0.56, 0, 0, 0, 0, JOINT],
      ],
      head: [
        ['box', [0.21, 0.18, 0.21], 0, 0.09, 0, 0, 0, 0, paint],
        ['box', [0.04, 0.08, 0.24], 0, 0.21, 0.01, 0, 0, 0, FRAME],                           // mohawk
        ['box', [0.22, 0.07, 0.08], 0, 0.02, -0.08, 0.2, 0, 0, FRAME],                        // jaw guard
      ],
      headGlow: [['box', [0.09, 0.025, 0.02], -0.045, 0.11, -0.11, 0, 0, -0.35, acc], ['box', [0.09, 0.025, 0.02], 0.045, 0.11, -0.11, 0, 0, 0.35, acc]],
      spineGlow: [['box', [0.06, 0.1, 0.02], 0, 0.36, -0.135, 0, 0, 0, acc]],
      ...L,
    };
  },
  // BASTION — defense: tank build, wide chest, recessed head, big pads, arm shield
  bastion(paint, acc) {
    const L = limbParts(paint, { bulk: 1.3, limbW: 1.1 });
    L.uArm.push(['box', [0.26, 0.16, 0.26], 0, 0.02, 0, 0, 0, 0, paint]);
    L.fArm.push(['box', [0.03, 0.3, 0.22], -0.08, -0.15, 0, 0, 0, 0, STEEL]);               // arm shield
    return {
      hips: [['box', [0.38, 0.16, 0.22], 0, 0, 0, 0, 0, 0, FRAME], ['box', [0.36, 0.12, 0.24], 0, -0.07, 0, 0, 0, 0, paint]],
      spine: [
        ['box', [0.22, 0.2, 0.17], 0, 0.1, 0, 0, 0, 0, FRAME],
        ['box', [0.56, 0.36, 0.3], 0, 0.38, 0, 0, 0, 0, paint],
        ['box', [0.46, 0.2, 0.06], 0, 0.42, -0.17, 0, 0, 0, STEEL],
        ['box', [0.4, 0.3, 0.12], 0, 0.37, 0.2, 0, 0, 0, DARK],
        ['cyl', [0.07, 0.08, 0.06, 8], 0, 0.57, 0, 0, 0, 0, JOINT],
      ],
      head: [
        ['box', [0.22, 0.15, 0.2], 0, 0.06, 0, 0, 0, 0, paint],
        ['box', [0.26, 0.1, 0.22], 0, 0.0, 0.01, 0, 0, 0, FRAME],                             // collar
      ],
      headGlow: [['box', [0.16, 0.035, 0.02], 0, 0.08, -0.105, 0, 0, 0, acc]],
      spineGlow: [['box', [0.2, 0.03, 0.02], 0, 0.42, -0.205, 0, 0, 0, acc], ['box', [0.2, 0.03, 0.02], 0, 0.36, -0.205, 0, 0, 0, acc]],
      ...L,
    };
  },
  // PHASE — skirmisher: slender, angular diamond head, glowing seams, floating shards
  phase(paint, acc) {
    const L = limbParts(paint, { limbW: 0.8 });
    L.thigh.push(['box', [0.02, 0.3, 0.02], -0.08, -0.2, -0.06, 0, 0, 0, acc]);
    return {
      hips: [['box', [0.28, 0.13, 0.17], 0, 0, 0, 0, 0, 0, FRAME], ['oct', [0.12], 0, -0.06, 0, 0, 0, 0, paint, 1.2, 0.6, 0.8]],
      spine: [
        ['box', [0.15, 0.2, 0.12], 0, 0.1, 0, 0, 0, 0, FRAME],
        ['oct', [0.24], 0, 0.36, 0, 0, Math.PI / 4, 0, paint, 1.0, 0.75, 0.55],
        ['box', [0.04, 0.26, 0.04], 0, 0.36, 0.14, 0, 0, 0, DARK],
        ['oct', [0.05], -0.22, 0.6, 0.12, 0, 0, 0, STEEL], ['oct', [0.05], 0.22, 0.62, 0.12, 0, 0, 0, STEEL],    // shards
        ['cyl', [0.045, 0.05, 0.08, 8], 0, 0.54, 0, 0, 0, 0, JOINT],
      ],
      head: [
        ['oct', [0.13], 0, 0.1, 0, 0, Math.PI / 4, 0, paint, 0.9, 1.2, 1],
        ['box', [0.18, 0.05, 0.14], 0, 0.06, 0.02, 0, 0, 0, FRAME],
      ],
      headGlow: [['box', [0.13, 0.02, 0.02], 0, 0.12, -0.09, 0, 0, 0, acc]],
      spineGlow: [['box', [0.02, 0.3, 0.02], 0, 0.36, -0.13, 0, 0, 0, acc], ['box', [0.26, 0.02, 0.02], 0, 0.42, -0.1, 0, 0, 0, acc]],
      ...L,
    };
  },
  // MEND — support: rounded smooth shell, medic cross, drone dock backpack
  mend(paint, acc) {
    const L = limbParts(paint, {});
    return {
      hips: [['box', [0.3, 0.14, 0.19], 0, 0, 0, 0, 0, 0, FRAME], ['cap', [0.11, 0.1, 10], 0, -0.06, 0, 0, 0, Math.PI / 2, paint]],
      spine: [
        ['box', [0.16, 0.2, 0.13], 0, 0.1, 0, 0, 0, 0, FRAME],
        ['cap', [0.17, 0.12, 12], 0, 0.36, 0, 0, 0, Math.PI / 2, paint, 1, 1.1, 0.8],
        ['cyl', [0.15, 0.15, 0.1, 16], 0, 0.36, 0.17, Math.PI / 2, 0, 0, DARK],               // drone dock
        ['cyl', [0.1, 0.1, 0.03, 16], 0, 0.36, 0.23, Math.PI / 2, 0, 0, STEEL],
        ['cyl', [0.05, 0.06, 0.08, 8], 0, 0.54, 0, 0, 0, 0, JOINT],
      ],
      head: [
        ['cap', [0.1, 0.06, 10], 0, 0.1, 0, 0, 0, 0, paint],
        ['box', [0.17, 0.08, 0.06], 0, 0.1, -0.08, 0, 0, 0, FRAME],                           // face plate
      ],
      headGlow: [['box', [0.13, 0.03, 0.02], 0, 0.11, -0.115, 0, 0, 0, acc]],
      spineGlow: [['box', [0.11, 0.03, 0.02], 0, 0.38, -0.15, 0, 0, 0, acc], ['box', [0.03, 0.11, 0.02], 0, 0.38, -0.15, 0, 0, 0, acc]],
      ...L,
    };
  },
};

const _geoCache = new Map();
const _proxyCache = new Map();
function robotGeos(legendId, paint, acc) {
  const key = legendId + ':' + paint + ':' + acc;
  if (_geoCache.has(key)) return _geoCache.get(key);
  const d = (DESIGNS[legendId] || DESIGNS.vex)(paint, acc);
  const out = {};
  for (const k of Object.keys(d)) out[k] = mergeParts(d[k]);
  _geoCache.set(key, out);
  return out;
}

// robot gun held in the hands (third person), simple but readable
const gunGeo = mergeParts([
  ['box', [0.07, 0.1, 0.5], 0, 0, 0, 0, 0, 0, 0x22262c],
  ['box', [0.04, 0.04, 0.26], 0, 0.01, -0.36, 0, 0, 0, 0x16191e],
  ['box', [0.05, 0.12, 0.06], 0, -0.1, 0.02, 0.3, 0, 0, 0x16191e],
  ['box', [0.06, 0.08, 0.16], 0, -0.01, 0.3, 0, 0, 0, 0x2a2f37],
  ['box', [0.04, 0.04, 0.1], 0, 0.07, -0.05, 0, 0, 0, 0x16191e],
]);

// ---------------------------------------------------------------------
// build a robot rig. opts: { legend, paint (hex), accent (hex) }
// ---------------------------------------------------------------------
function makeRobot(opts) {
  const paint = opts.paint, acc = opts.accent;
  const geo = robotGeos(opts.legend, paint, acc);
  const gm = glowMat(acc);
  const mk = (g, cast) => { const m = new THREE.Mesh(g, bodyMat); m.castShadow = !!cast; return m; };
  const g = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.92; g.add(hips);
  hips.add(mk(geo.hips, true));
  const spine = new THREE.Group(); spine.position.y = 0.06; hips.add(spine);
  spine.add(mk(geo.spine, true));
  spine.add(new THREE.Mesh(geo.spineGlow, gm));
  const head = new THREE.Group(); head.position.y = 0.58; spine.add(head);
  head.add(mk(geo.head, false)); head.add(new THREE.Mesh(geo.headGlow, gm));
  const limb = (parent, x, y, gUpper, gLower, lowerY) => {
    const up = new THREE.Group(); up.position.set(x, y, 0); parent.add(up); up.add(mk(gUpper, false));
    const lo = new THREE.Group(); lo.position.y = lowerY; up.add(lo); lo.add(mk(gLower, false));
    return { up, lo };
  };
  const armL = limb(spine, -0.27, 0.5, geo.uArm, geo.fArm, -0.3);
  const armR = limb(spine, 0.27, 0.5, geo.uArm, geo.fArm, -0.3);
  const legL = limb(hips, -0.12, -0.03, geo.thigh, geo.shin, -0.44);
  const legR = limb(hips, 0.12, -0.03, geo.thigh, geo.shin, -0.44);
  const gun = new THREE.Mesh(gunGeo, bodyMat); gun.position.set(0.08, 0.3, -0.4); spine.add(gun);
  const rig = { g, hips, spine, head, armL, armR, legL, legR, gun, glow: gm };
  // far LOD: the whole robot baked into one mesh in its standing pose (1 draw call)
  const key = opts.legend + ':' + paint + ':' + acc;
  if (!_proxyCache.has(key)) {
    poseRobot({}, rig, 0, 0, 0, 'alive', false);
    g.updateMatrixWorld(true);
    const parts = [];
    hips.traverse((o) => { if (o.isMesh) parts.push(o); });
    let n = 0; for (const o of parts) n += o.geometry.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let k = 0; const v = new V3(), nm = new THREE.Matrix3(), gc = new THREE.Color(acc);
    for (const o of parts) {
      const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, C = o.geometry.attributes.color;
      nm.getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < P.count; i++, k++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[k * 3] = v.x; nor[k * 3 + 1] = v.y; nor[k * 3 + 2] = v.z;
        if (C) { col[k * 3] = C.getX(i); col[k * 3 + 1] = C.getY(i); col[k * 3 + 2] = C.getZ(i); } else { col[k * 3] = gc.r * 1.6; col[k * 3 + 1] = gc.g * 1.6; col[k * 3 + 2] = gc.b * 1.6; }
      }
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    pg.computeBoundingSphere();
    _proxyCache.set(key, pg);
  }
  const proxy = new THREE.Mesh(_proxyCache.get(key), bodyMat); proxy.visible = false; g.add(proxy);
  rig.proxy = proxy;
  return rig;
}

// ---------------------------------------------------------------------
// two-bone IK: put the hand of an arm on a target point (spine space).
// a = upper arm length, b = forearm-to-palm length, pole = where the elbow points
const _ikD = new V3(), _ikP = new V3(), _ikE = new V3(), _ikH = new V3(), _ikL = new V3(), _down = new V3(0, -1, 0), _ikQ = new THREE.Quaternion();
function ikArm(arm, target, pole, a = 0.3, b = 0.32) {
  const S = arm.up.position;
  _ikD.copy(target).sub(S);
  let dist = _ikD.length();
  dist = Math.min(Math.max(dist, 0.08), (a + b) * 0.999);
  _ikD.normalize();
  const cosA = Math.max(-1, Math.min(1, (a * a + dist * dist - b * b) / (2 * a * dist))), sinA = Math.sqrt(1 - cosA * cosA);
  _ikP.copy(pole).addScaledVector(_ikD, -pole.dot(_ikD)).normalize();
  _ikE.copy(S).addScaledVector(_ikD, a * cosA).addScaledVector(_ikP, a * sinA);      // elbow
  _ikH.copy(S).addScaledVector(_ikD, dist);                                           // hand
  arm.up.quaternion.setFromUnitVectors(_down, _ikL.copy(_ikE).sub(S).normalize());
  _ikL.copy(_ikH).sub(_ikE).normalize().applyQuaternion(_ikQ.copy(arm.up.quaternion).invert());
  arm.lo.quaternion.setFromUnitVectors(_down, _ikL);
}
// rifle stance: torso bladed (left shoulder forward), stock in the right shoulder pocket,
// right hand on the pistol grip (finger on the trigger), left hand on the handguard
const STANCE_TWIST = -0.5;
const _gp = new V3(), _gf = new V3(), _poleR = new V3(1, -1, 0.3), _poleL = new V3(-1, -1, 0.2), _yq = new THREE.Quaternion(), _yAx = new V3(0, 1, 0);
function gunPoint(r, lx, ly, lz, out) {
  // gun-local point -> spine space (gun only has a y rotation)
  _yq.setFromAxisAngle(_yAx, r.gun.rotation.y);
  return out.set(lx, ly, lz).applyQuaternion(_yq).add(r.gun.position);
}
function holdRifle(r, recoil, aimPitch) {
  const tw = r.spine.rotation.y;
  // gun points straight ahead in body space: undo the spine/hip twist
  r.gun.rotation.set(0, -(tw + r.hips.rotation.y), 0);
  // stock end (gun-local z = +0.38) sits in the right shoulder pocket
  const fx = -Math.sin(r.gun.rotation.y), fz = -Math.cos(r.gun.rotation.y);   // gun forward in spine space
  const pocketX = 0.19, pocketY = 0.47, pocketZ = -0.04;
  r.gun.position.set(pocketX + fx * (0.38 - recoil * 0.06), pocketY, pocketZ + fz * (0.38 - recoil * 0.06));
  r.gun.rotation.x = aimPitch || 0;
  ikArm(r.armR, gunPoint(r, 0, -0.08, 0.03, _gp), _poleR);   // grip + trigger
  ikArm(r.armL, gunPoint(r, 0, -0.045, -0.2, _gf), _poleL);  // handguard
  // head: cheek on the stock, looking down the sights
  r.head.rotation.set(0.08, -(tw + r.hips.rotation.y) * 0.9, 0.12);
}
// ---------------------------------------------------------------------
// animation. c = character state, speed in m/s, crouch 0..1, state string
// ---------------------------------------------------------------------
function poseRobot(c, r, dt, speed, crouch, state, sprint, far) {
  if (r.proxy) {
    r.proxy.visible = !!far; r.hips.visible = !far;
    if (far) {
      // cheap pose for the baked mesh: lie down when knocked, horizontal when skydiving
      if (state === 'knocked') { r.proxy.rotation.set(-1.45, 0, 0); r.proxy.position.set(0, 0.25, 0.85); }
      else if (state === 'sky') { r.proxy.rotation.set(-1.3, 0, 0); r.proxy.position.set(0, 1.1, 0.9); }
      else { r.proxy.rotation.set(0, 0, 0); r.proxy.position.set(0, -0.42 * crouch, 0); }
      return;
    }
  }
  const moving = speed > 0.6;
  const k = Math.min(1, speed / 7);
  c.animT = (c.animT || 0) + dt * (moving ? 4.2 + speed * 0.95 : 0);
  const ph = c.animT;
  c.idleT = (c.idleT || 0) + dt;
  const lerpTo = (obj, prop, v, s) => { obj[prop] += (v - obj[prop]) * Math.min(1, dt * s); };
  // reset
  r.hips.rotation.set(0, 0, 0); r.spine.rotation.set(0, 0, 0); r.head.rotation.set(0, 0, 0);
  r.gun.visible = true; r.gun.rotation.set(0, 0, 0); r.gun.position.set(0.08, 0.3, -0.4);

  if (state === 'knocked') {
    // crawling on the ground
    r.hips.position.y = 0.32; r.hips.rotation.x = -1.35;
    r.spine.rotation.x = 0.15; r.head.rotation.x = 1.0;
    const cw = moving ? Math.sin(ph * 0.6) * 0.5 : 0;
    r.armL.up.rotation.set(2.6 + cw, 0, 0.25); r.armL.lo.rotation.set(-0.6, 0, 0);
    r.armR.up.rotation.set(2.6 - cw, 0, -0.25); r.armR.lo.rotation.set(-0.6, 0, 0);
    r.legL.up.rotation.set(0.1 + cw * 0.4, 0, 0.1); r.legL.lo.rotation.set(-0.5, 0, 0);
    r.legR.up.rotation.set(0.1 - cw * 0.4, 0, -0.1); r.legR.lo.rotation.set(-0.5, 0, 0);
    r.gun.visible = false;
    return;
  }
  if (state === 'sky') {
    // freefall. d = 0: belly-to-earth spread eagle (arms out and bent up, legs apart, knees bent)
    //           d = 1: diving head-first along the flight path, arms swept back, legs together
    const d = c.skyK != null ? c.skyK : Math.min(1, Math.max(0, (Math.hypot(c.vel ? c.vel.x : 0, c.vel ? c.vel.z : 0) - 8) / 10));
    const tilt = c.skyTilt != null ? c.skyTilt : d * 0.6;
    const t = c.idleT, tr = Math.sin(t * 23) * 0.025 + Math.sin(t * 37 + 1) * 0.015;   // small wind tremble
    const L = (a, b) => a + (b - a) * d;
    r.hips.position.y = 0.95;
    r.hips.rotation.x = -1.45 - tilt * 0.95;                 // horizontal -> nose down along the dive
    r.spine.rotation.x = L(0.22, -0.05);                     // arched back while floating
    r.head.rotation.x = L(0.75, 0.35);
    r.armL.up.rotation.set(L(0.05, 0.25), 0, -L(1.5, 0.32) + tr * 0.6); r.armL.lo.rotation.set(L(-0.08, -0.1), 0, 0);
    r.armR.up.rotation.set(L(0.05, 0.25), 0, L(1.5, 0.32) - tr * 0.6); r.armR.lo.rotation.set(L(-0.08, -0.1), 0, 0);
    r.legL.up.rotation.set(L(0.25, 0.05) + tr, 0, -L(0.42, 0.05)); r.legL.lo.rotation.set(L(-0.95, -0.12) - tr * 1.5, 0, 0);
    r.legR.up.rotation.set(L(0.25, 0.05) - tr, 0, L(0.42, 0.05)); r.legR.lo.rotation.set(L(-0.95, -0.12) + tr * 1.5, 0, 0);
    r.gun.visible = false;
    return;
  }
  // ---------- standing / running / crouching
  const crouchA = Math.acos(Math.max(0.3, (0.88 - 0.42 * crouch) / 0.88));
  const sw = moving ? Math.sin(ph) : 0, cw = moving ? Math.cos(ph) : 0;
  const amp = moving ? (sprint ? 0.95 : 0.7) * (0.55 + 0.45 * k) * (1 - 0.5 * crouch) : 0;
  const bob = moving ? Math.abs(Math.sin(ph)) * 0.05 * k : Math.sin(c.idleT * 1.6) * 0.008;
  r.hips.position.y = 0.92 - 0.42 * crouch - bob * (1 - crouch);
  r.hips.rotation.y = moving ? sw * 0.12 * k : 0;
  r.spine.rotation.y = -r.hips.rotation.y * 1.4;               // counter-rotate shoulders
  r.spine.rotation.x = -(sprint ? 0.32 : 0.12) * k - 0.25 * crouch;
  r.head.rotation.x = -r.spine.rotation.x * 0.7;               // keep looking forward
  // legs: thigh swings, knee bends mostly during the swing phase
  const legPose = (leg, s, cph) => {
    leg.up.rotation.x = crouchA + s * amp;
    leg.lo.rotation.x = -2 * crouchA - (moving ? (0.15 + 1.15 * Math.max(0, cph)) * amp * 1.1 : 0);
    leg.up.rotation.z = 0;
  };
  legPose(r.legL, sw, cw);
  legPose(r.legR, -sw, -cw);
  r.legL.up.rotation.z = 0.04; r.legR.up.rotation.z = -0.04;
  // arms: weapon held at the chest; when sprinting the arms pump and the gun drops
  if (sprint && moving) {
    r.gun.rotation.set(0.9, 0.5, 0.3); r.gun.position.set(0.12, 0.18, -0.28);
    r.armR.up.rotation.set(0.5 - sw * 0.6, 0, -0.15); r.armR.lo.rotation.set(1.2, 0, 0);
    r.armL.up.rotation.set(0.5 + sw * 0.6, 0, 0.15); r.armL.lo.rotation.set(1.2, 0, 0);
  } else {
    const recoil = c.recoilT > 0 ? c.recoilT * 6 : 0;
    // bladed shooting stance; hips keep their walk sway, the upper body stays on target
    r.spine.rotation.y = STANCE_TWIST - r.hips.rotation.y * 0.6;
    holdRifle(r, recoil, 0);
  }
}

// =====================================================================
// First-person robot hands
// =====================================================================
const fp = {
  paint: new THREE.MeshLambertMaterial({ color: 0xff8a3d }),
  frame: new THREE.MeshLambertMaterial({ color: 0x2f353e }),
  dark: new THREE.MeshLambertMaterial({ color: 0x15181d }),
  steel: new THREE.MeshLambertMaterial({ color: 0x77818c }),
  glow: new THREE.MeshBasicMaterial({ color: 0xff8a3d }),
};
function setFPColors(paintHex, accentHex) {
  fp.paint.color.setHex(paintHex);
  fp.glow.color.setHex(accentHex);
}
const fpGeo = {
  seg1: new THREE.BoxGeometry(0.017, 0.017, 0.03).translate(0, 0, -0.015),
  seg2: new THREE.BoxGeometry(0.015, 0.015, 0.024).translate(0, 0, -0.012),
  seg3: new THREE.BoxGeometry(0.013, 0.013, 0.018).translate(0, 0, -0.009),
  knuckle: new THREE.CylinderGeometry(0.009, 0.009, 0.019, 8).rotateZ(Math.PI / 2),
  palm: new THREE.BoxGeometry(0.075, 0.025, 0.07),
  palmPlate: new THREE.BoxGeometry(0.07, 0.012, 0.06),
  wrist: new THREE.CylinderGeometry(0.026, 0.026, 0.035, 10).rotateX(Math.PI / 2),
  fore: new THREE.BoxGeometry(0.068, 0.068, 0.26),
  foreFrame: new THREE.BoxGeometry(0.04, 0.04, 0.3),
  forePlate: new THREE.BoxGeometry(0.075, 0.02, 0.2),
  light: new THREE.BoxGeometry(0.012, 0.004, 0.08),
  piston: new THREE.CylinderGeometry(0.006, 0.006, 0.2, 6).rotateX(Math.PI / 2),
};
// one finger: 3 jointed segments, curl = total bend (radians)
function finger(curl) {
  const root = new THREE.Group();
  const k1 = new THREE.Mesh(fpGeo.knuckle, fp.steel); root.add(k1);
  const s1 = new THREE.Group(); root.add(s1); s1.add(new THREE.Mesh(fpGeo.seg1, fp.frame));
  const s2 = new THREE.Group(); s2.position.z = -0.03; s1.add(s2); s2.add(new THREE.Mesh(fpGeo.seg2, fp.paint));
  const s3 = new THREE.Group(); s3.position.z = -0.024; s2.add(s3); s3.add(new THREE.Mesh(fpGeo.seg3, fp.frame));
  const f = { root, s1, s2, s3, base: curl };
  setCurl(f, curl);
  return f;
}
function setCurl(f, curl) { f.s1.rotation.x = -curl * 0.4; f.s2.rotation.x = -curl * 0.35; f.s3.rotation.x = -curl * 0.25; }
// a robot hand + forearm. side: 1 = right, -1 = left. curl: 0 open .. 3 fist
function makeFPHand(side, curl, thumbCurl = 1.2) {
  const g = new THREE.Group();
  const palm = new THREE.Mesh(fpGeo.palm, fp.dark); g.add(palm);
  const plate = new THREE.Mesh(fpGeo.palmPlate, fp.paint); plate.position.y = 0.017; g.add(plate);
  const fingers = [];
  for (let i = 0; i < 4; i++) {
    const f = finger(curl);
    f.root.position.set((-0.027 + i * 0.018) * side, 0, -0.04);
    g.add(f.root); fingers.push(f);
  }
  const th = finger(thumbCurl);
  th.root.position.set(-0.042 * side, -0.005, -0.005);
  th.root.rotation.set(0, 0.9 * side, -0.6 * side);
  g.add(th.root); fingers.push(th);
  const wrist = new THREE.Mesh(fpGeo.wrist, fp.steel); wrist.position.z = 0.045; g.add(wrist);
  const fore = new THREE.Group(); fore.position.z = 0.19; g.add(fore);
  fore.add(new THREE.Mesh(fpGeo.foreFrame, fp.frame));
  const fa = new THREE.Mesh(fpGeo.fore, fp.paint); fa.position.y = 0.006; fore.add(fa);
  const fpl = new THREE.Mesh(fpGeo.forePlate, fp.frame); fpl.position.set(0, 0.04, -0.01); fore.add(fpl);
  const li = new THREE.Mesh(fpGeo.light, fp.glow); li.position.set(0.022 * side, 0.051, -0.02); fore.add(li);
  const li2 = new THREE.Mesh(fpGeo.light, fp.glow); li2.position.set(-0.022 * side, 0.051, -0.02); fore.add(li2);
  const ps = new THREE.Mesh(fpGeo.piston, fp.steel); ps.position.set(0.04 * side, -0.02, 0); fore.add(ps);
  return { g, fingers };
}

// point a hand: forearm (+z local) along dir, back-of-hand plate (+y local) toward up
const _hx = new V3(), _hy = new V3(), _hz = new V3(), _hm = new THREE.Matrix4();
function orientHand(g, dir, up) {
  _hz.set(dir[0], dir[1], dir[2]).normalize();
  _hx.set(up[0], up[1], up[2]).cross(_hz).normalize();
  _hy.copy(_hz).cross(_hx);
  _hm.makeBasis(_hx, _hy, _hz);
  g.quaternion.setFromRotationMatrix(_hm);
}
module.exports = { orientHand, makeRobot, poseRobot, makeFPHand, setFPColors, setCurl, fpMats: fp, mergeParts, glowMat };
