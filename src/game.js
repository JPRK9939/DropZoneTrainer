'use strict';
const THREE = require('three');
const { ipcRenderer } = require('electron');
const { WEAPONS, LEGENDS, DIFFS, BOT_GUNS, ITEMS, SHIELD_COLORS, AMMO, ARMOR_NAMES, recoilKick, OPTICS } = require('./data');
const World = require('./world');
const Sfx = require('./audio');
const Robots = require('./robots');
const Items = require('./items');
const SkillFx = require('./skillfx');

const V3 = THREE.Vector3;
const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const approach = (v, t, s) => (v < t ? Math.min(v + s, t) : Math.max(v - s, t));
const DEG = Math.PI / 180;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const r2 = (v) => Math.round(v * 100) / 100;

// =====================================================================
// Settings
// =====================================================================
const GAME_VER = require('../package.json').version;
// current server: set by 'เข้าเซิร์ฟเวอร์' (address from a friend) or by opening a server on this PC
const srv = { ws: '', http: '', addr: '', local: false, ok: false };
function serverFromAddr(input) {
  let a = String(input || '').trim().replace(/\/+$/, '');
  if (!a) return null;
  let ws;
  if (/^wss?:\/\//i.test(a)) ws = a;
  else if (/^https?:\/\//i.test(a)) ws = a.replace(/^http/i, 'ws');
  else if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(a) || /^localhost(:\d+)?$/i.test(a)) ws = 'ws://' + (/:\d+$/.test(a) ? a : a + ':7777');
  else ws = 'wss://' + a;
  return { ws, http: ws.replace(/^ws/i, 'http') };
}
const DEF_SET = { sens: 1.5, adsMult: 1.0, fov: 90, volume: 0.6, music: 0.5, volGun: 1, volStep: 1, volSfx: 1, volUi: 1, volAmb: 0.4, fpsCap: 0, shadows: 'normal', showFps: true, autoSprint: false, xhair: '#7dffb0', name: 'Player', lastIp: '', lastServer: '', port: 7777, roomName: '', roomPw: '' };
const settings = Object.assign({}, DEF_SET);
try { Object.assign(settings, JSON.parse(localStorage.getItem('dzt_settings') || '{}')); } catch (e) { }
const saveSettings = () => { try { localStorage.setItem('dzt_settings', JSON.stringify(settings)); } catch (e) { } };
let loadout = { legend: 'vex', w1: 'vanguard', w2: 'breaker', diff: 'normal', total: 60 };
try { Object.assign(loadout, JSON.parse(localStorage.getItem('dzt_loadout') || '{}')); } catch (e) { }
const saveLoadout = () => { try { localStorage.setItem('dzt_loadout', JSON.stringify(loadout)); } catch (e) { } };

// =====================================================================
// Renderer / scenes
// =====================================================================
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // updated manually (see render) - map is static, so ~20Hz is plenty
let shadowT = 0;
renderer.autoClear = false;

const scene = new THREE.Scene();
// apocalyptic dusk: smoky orange fog, warm low sun (sky is a shader dome, see sky.js)
scene.fog = new THREE.Fog(0x6b3622, 45, 330);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 1200);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xd8a080, 0x6a4a3a, 2.3));
const sun = new THREE.DirectionalLight(0xffb070, 3.0);
sun.position.set(220, 150, -140); // same direction as before, further out for the 400 m map
sun.castShadow = true;
sun.shadow.mapSize.set(3072, 3072);
const sc = sun.shadow.camera; sc.left = -170; sc.right = 170; sc.top = 170; sc.bottom = -170; sc.near = 10; sc.far = 560;
const SUN_DIR = new THREE.Vector3(220, 150, -140);
function followSun(p) {   // keep the shadow box centred on the player, snapped to shadow texels (no shimmer)
  const tex = 340 / sun.shadow.mapSize.x, x = Math.round(p.x / tex) * tex, z = Math.round(p.z / tex) * tex;
  sun.target.position.set(x, 0, z); sun.position.set(x + SUN_DIR.x, SUN_DIR.y, z + SUN_DIR.z); sun.target.updateMatrixWorld();
}
sun.shadow.bias = -0.0008;
function applyShadows() { const on = settings.shadows !== 'off'; if (sun.castShadow !== on) { sun.castShadow = on; scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; }); } shadowT = 0; }
scene.add(sun); scene.add(sun.target);
applyShadows();

const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 10);
vmScene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2));
const vmSun = new THREE.DirectionalLight(0xffffff, 1.5); vmSun.position.set(1, 2, 1); vmScene.add(vmSun);

const sky = require('./sky').createSky(scene, new V3(110, 75, -70).normalize());
const world = new World(scene);
const fx = SkillFx.create(scene, world);
const skyTrails = require('./trails').create(scene, camera); // glowing per-legend skydive trails
world.build();
requestAnimationFrame(() => { try { buildMapImage(); } catch (e) { console.error('map image failed', e); } });
world.mergeStatic();
const sfx = new Sfx();
applyAudioSettings(); sfx.init(); // start decoding the sound bank while the menu is up

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = vmCam.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
});

// =====================================================================
// Input
// =====================================================================
const keys = {}, pressed = {};
const mouse = { l: false, r: false, lp: false, dx: 0, dy: 0, wheel: 0 };
let locked = false;
addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'F11') { ipcRenderer.send('toggle-fullscreen'); return; }
  if (e.repeat) return;
  keys[e.code] = true; pressed[e.code] = true;
  if ((e.code === 'Tab' || e.code === 'KeyI') && state === 'playing' && P && !(match && match.champ)) { if (P.bagOpen) closeBag(); else openBag(); }
  else if (e.code === 'KeyM' && (state === 'playing' || BM.open) && P) { if (BM.open) closeBigMap(); else if (!P.bagOpen) openBigMap(); }
  else if (e.code === 'Escape') escapeUI(e);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; });
canvas.addEventListener('mousedown', (e) => {
  if (state === 'playing' && !locked && !(P && P.bagOpen)) { lockPointer(); return; }
  if (e.button === 0) { mouse.l = true; mouse.lp = true; }
  if (e.button === 2) mouse.r = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
addEventListener('mousemove', (e) => { if (locked) { mouse.dx += e.movementX; mouse.dy += e.movementY; } });
addEventListener('wheel', (e) => { if (locked) mouse.wheel += Math.sign(e.deltaY); });
addEventListener('contextmenu', (e) => e.preventDefault());
function lockPointer() {
  try {
    const p = canvas.requestPointerLock({ unadjustedMovement: true });
    if (p && p.catch) p.catch(() => { try { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => { }); } catch (e) { } });
  } catch (e) { try { canvas.requestPointerLock(); } catch (e2) { } }
}
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  if (locked) { if (state === 'paused') { state = 'playing'; showScreen(null); } }
  else if (state === 'playing' && match && match.champ) showChampResults();
  else if (state === 'playing' && !(P && P.bagOpen) && !BM.open) pauseGame();
});

// =====================================================================
// Shared geometry / materials
// =====================================================================
const G = {
  leg: new THREE.BoxGeometry(0.2, 0.9, 0.22), torso: new THREE.BoxGeometry(0.56, 0.62, 0.34),
  head: new THREE.BoxGeometry(0.32, 0.32, 0.32), arm: new THREE.BoxGeometry(0.15, 0.55, 0.16),
  gun: new THREE.BoxGeometry(0.08, 0.12, 0.6), visor: new THREE.BoxGeometry(0.26, 0.08, 0.02),
  pack: new THREE.BoxGeometry(0.4, 0.42, 0.14), xb: new THREE.BoxGeometry(0.6, 1.5, 0.4), xh: new THREE.BoxGeometry(0.34, 0.34, 0.34),
  plane: new THREE.PlaneGeometry(1, 1), barFill: new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0),
  unitZ: new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5), sphere: new THREE.SphereGeometry(1, 16, 12),
  dbox: new THREE.BoxGeometry(0.9, 0.55, 0.6),
};
const phaseGhostMat = new THREE.MeshBasicMaterial({ color: 0xb36bff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
const xrayMat = new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false });
const gunMat = new THREE.MeshLambertMaterial({ color: 0x26282c });
const skinMat = new THREE.MeshLambertMaterial({ color: 0xd8b48c });
const BOT_COLORS = [0xd94a3a, 0xe08a2a, 0x8a4ad9, 0x3a8ad9, 0x4ad98a, 0xd9c84a, 0xd94a9a, 0x4ad9d0, 0x9a9a9a];
const NAMES = ['Raptor', 'Nova', 'Ghost', 'Viper', 'Echo', 'Ronin', 'Jinx', 'Blaze', 'Cobra', 'Talon', 'Onyx', 'Rook', 'Sable', 'Kilo', 'Drift', 'Fang', 'Halo', 'Ion', 'Jett', 'Lynx', 'Mako', 'Orca', 'Pyro', 'Quill', 'Rift', 'Shade', 'Torque', 'Volt', 'Wisp', 'Zed'];

function nameTag(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const g = c.getContext('2d');
  g.font = 'bold 28px Segoe UI, Leelawadee UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(text, 128, 24);
  g.fillStyle = color; g.fillText(text, 128, 24);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true }));
  s.scale.set(1.6, 0.3, 1);
  return s;
}

// opts: { legend, paint, accent } — see robots.js
function makeCharMesh(opts, tag) {
  const r = Robots.makeRobot(opts);
  const g = r.g;
  const xray = new THREE.Group();
  const xb = new THREE.Mesh(G.xb, xrayMat); xb.position.y = 0.75; xb.renderOrder = 999;
  const xh = new THREE.Mesh(G.xh, xrayMat); xh.position.y = 1.68; xh.renderOrder = 999;
  xray.add(xb, xh); xray.visible = false; g.add(xray);
  let tagS = null;
  if (tag) { tagS = nameTag(tag, '#ffffff'); tagS.position.y = 2.35; g.add(tagS); }
  scene.add(g);
  // floating hp bar (in scene, billboarded)
  const bar = new THREE.Group();
  const bg = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55 }));
  bg.scale.set(0.94, 0.16, 1);
  const sh = new THREE.Mesh(G.barFill, new THREE.MeshBasicMaterial({ color: 0xb05cff })); sh.position.set(-0.45, 0.035, 0.001); sh.scale.set(0.9, 0.05, 1);
  const hp = new THREE.Mesh(G.barFill, new THREE.MeshBasicMaterial({ color: 0xffffff })); hp.position.set(-0.45, -0.035, 0.001); hp.scale.set(0.9, 0.05, 1);
  bar.add(bg, sh, hp); bar.visible = false; scene.add(bar);
  // purple ghost shown while phased (body hidden)
  const ghost = new THREE.Group();
  const gb = new THREE.Mesh(G.xb, phaseGhostMat); gb.position.y = 0.75; const gh = new THREE.Mesh(G.xh, phaseGhostMat); gh.position.y = 1.68;
  ghost.add(gb, gh); ghost.visible = false; g.add(ghost);
  return { g, r, xray, bar, shFill: sh, hpFill: hp, tag: tagS, ghost };
}
const LEGEND_IDS = LEGENDS.map((l) => l.id);
const hexOf = (css) => new THREE.Color(css).getHex();
function disposeChar(m) { scene.remove(m.g); scene.remove(m.bar); }

// speed in m/s; sprint = running fast (arms pump, gun lowered)
function poseChar(c, m, dt, speed, crouch, state, sprint) {
  m.g.position.copy(c.pos);
  m.g.rotation.y = c.yaw;
  if (c.recoilT > 0) c.recoilT -= dt;
  Robots.poseRobot(c, m.r, dt, speed, crouch, state, sprint, c.pos.distanceToSquared(camera.position) > 38 * 38);
}

// =====================================================================
// FX: tracers, puffs, explosions
// =====================================================================
const tracerPool = [], fxList = [];
let tracerNext = 0;
function spawnTracer(a, b, color, life = 0.05, w = 0.025) {
  let t = null;
  for (let i = 0; i < tracerPool.length; i++) { const x = tracerPool[(tracerNext + i) % tracerPool.length]; if (!x.mesh.visible) { t = x; tracerNext = (tracerNext + i + 1) % tracerPool.length; break; } }
  if (!t && tracerPool.length >= 300) { t = tracerPool[tracerNext]; tracerNext = (tracerNext + 1) % tracerPool.length; }
  if (!t) {
    const mesh = new THREE.Mesh(G.unitZ, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    t = { mesh }; tracerPool.push(t); scene.add(mesh);
  }
  const len = a.distanceTo(b); if (len < 0.01) return;
  t.mesh.material.color.setHex(color);
  t.mesh.position.copy(a); t.mesh.lookAt(b); t.mesh.scale.set(w, w, len);
  t.mesh.visible = true; t.life = t.max = life; t.mesh.material.opacity = 0.9;
}
const trail = { pool: [], i: 0, t: 0 };
function trailPuff(p, color, size, life, op) {
  if (!trail.pool.length) for (let k = 0; k < 110; k++) {
    const m = new THREE.Mesh(G.sphere, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
    m.visible = false; m.frustumCulled = false; scene.add(m); trail.pool.push({ m, life: 0, max: 1, op: 0.5, grow: 1 });
  }
  const o = trail.pool[trail.i++ % trail.pool.length];
  o.m.position.copy(p); o.m.material.color.setHex(color); o.m.scale.setScalar(size);
  o.life = o.max = life; o.op = op; o.grow = size * 1.6; o.m.visible = true;
}
function updateTrail(dt) {
  for (const o of trail.pool) if (o.m.visible) {
    o.life -= dt; if (o.life <= 0) { o.m.visible = false; continue; }
    const k = o.life / o.max, dc = o.m.position.distanceTo(camera.position);
    o.m.material.opacity = k * o.op * clamp((dc - 2.5) / 6, 0, 1); o.m.scale.addScalar(o.grow * dt);
  }
  if (P && match && P.state === 'sky' && P.alt > 1) skyTrails.emit('me', P.pos, P.legend.id, true);
  skyTrails.update(dt);
}
function spawnPuff(p, color = 0xdddddd, size = 0.12, life = 0.25) {
  if (fxList.length > 150) { const o = fxList.shift(); scene.remove(o.m); o.m.material.dispose(); }
  const m = new THREE.Mesh(G.sphere, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
  m.position.copy(p); m.scale.setScalar(size); scene.add(m);
  fxList.push({ m, life, max: life, grow: size * 3 });
}
// explosions shake the camera: strong up close, fading out by ~45 m; trauma decays smoothly
let shakeT = 0;
function boomShake(p, power = 1) {
  if (!P || !p) return;
  const d = p.distanceTo(camera.position), k = power * Math.pow(Math.max(0, 1 - d / 45), 1.6);
  if (k > 0.01) shakeT = Math.min(1.25, shakeT + k);
}
function spawnExplosionFx(p) {
  boomShake(p, 1);
  const m = new THREE.Mesh(G.sphere, new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, depthWrite: false }));
  m.position.copy(p); m.scale.setScalar(0.5); scene.add(m);
  fxList.push({ m, life: 0.5, max: 0.5, grow: 9 });
  spawnPuff(p.clone().add(new V3(0, 0.5, 0)), 0x444444, 1.5, 1.0);
}
function updateFx(dt) {
  for (const t of tracerPool) if (t.mesh.visible) { t.life -= dt; if (t.life <= 0) t.mesh.visible = false; else t.mesh.material.opacity = 0.9 * t.life / t.max; }
  for (let i = fxList.length - 1; i >= 0; i--) {
    const f = fxList[i]; f.life -= dt;
    if (f.life <= 0) { scene.remove(f.m); f.m.material.dispose(); fxList.splice(i, 1); continue; }
    const k = f.life / f.max;
    f.m.material.opacity = k * 0.8;
    f.m.scale.addScalar(f.grow * dt);
  }
}

// =====================================================================
// Viewmodel guns
// =====================================================================
// Per-weapon part lists: [geoKind, args, x, y, z, rx, ry, rz, mat]
// Sight line (eye when aiming) is local y = 0.075, x = 0. Keep it clear.
const HP = Math.PI / 2;
function gunParts(id) {
  const P = [];
  const B = (w, h, d, x, y, z, m = 'body', rx = 0, ry = 0, rz = 0) => P.push(['box', [w, h, d], x, y, z, rx, ry, rz, m]);
  const C = (r, len, x, y, z, m = 'dark', r2 = r, open = false) => P.push(['cyl', [r2, r, len, 14, 1, open], x, y, z, HP, 0, 0, m]); // along z
  const CX = (r, len, x, y, z, m = 'dark') => P.push(['cyl', [r, r, len, 16, 1, false], x, y, z, 0, 0, HP, m]); // along x
  const CY = (r, len, x, y, z, m = 'dark') => P.push(['cyl', [r, r, len, 10, 1, false], x, y, z, 0, 0, 0, m]);
  const T = (r, tube, x, y, z, m = 'dark') => P.push(['torus', [r, tube, 6, 20], x, y, z, 0, 0, 0, m]);
  const S = (r, x, y, z, m = 'acc') => P.push(['sph', [r, 8, 6], x, y, z, 0, 0, 0, m]);
  let muzzle = -0.6;
  switch (id) {
    case 'vanguard': // Assault rifle: long receiver, curved mag, open stock, holo ring
      B(0.07, 0.09, 0.36, 0, 0, -0.12);
      B(0.05, 0.018, 0.34, 0, 0.053, -0.14, 'dark');
      B(0.066, 0.072, 0.24, 0, -0.004, -0.42, 'dark');
      B(0.068, 0.012, 0.2, 0, 0.03, -0.42, 'acc');
      C(0.013, 0.2, 0, 0.01, -0.62); C(0.022, 0.06, 0, 0.01, -0.72);
      B(0.045, 0.12, 0.07, 0, -0.1, -0.2, 'dark', 0.25); B(0.045, 0.08, 0.07, 0, -0.19, -0.245, 'dark', 0.55);
      B(0.04, 0.11, 0.05, 0, -0.09, -0.01, 'dark', 0.3);
      B(0.04, 0.03, 0.2, 0, 0.02, 0.14); B(0.04, 0.03, 0.2, 0, -0.06, 0.14, 'body', -0.2); B(0.05, 0.12, 0.035, 0, -0.02, 0.25, 'dark');
      B(0.04, 0.014, 0.06, 0, 0.049, -0.17, 'dark'); T(0.022, 0.0035, 0, 0.075, -0.17, 'acc');
      muzzle = -0.76; break;
    case 'hornet': // SMG: compact boxy, long straight stick mag, wire stock, foregrip
      B(0.08, 0.11, 0.26, 0, -0.005, -0.1);
      B(0.082, 0.02, 0.07, 0, 0.03, -0.2, 'acc');
      C(0.026, 0.12, 0, 0.005, -0.29); C(0.012, 0.06, 0, 0.005, -0.38);
      B(0.034, 0.22, 0.05, 0, -0.16, -0.15, 'dark');
      B(0.04, 0.1, 0.05, 0, -0.09, 0, 'dark', 0.25);
      B(0.03, 0.08, 0.03, 0, -0.09, -0.26, 'dark');
      B(0.008, 0.008, 0.2, 0.025, 0.0, 0.11, 'dark'); B(0.008, 0.008, 0.2, -0.025, 0.0, 0.11, 'dark'); B(0.06, 0.07, 0.012, 0, -0.01, 0.21, 'dark');
      B(0.006, 0.02, 0.006, 0, 0.055, -0.06, 'dark'); T(0.014, 0.003, 0, 0.075, -0.06);
      B(0.006, 0.016, 0.006, 0, 0.058, -0.21, 'acc');
      muzzle = -0.42; break;
    case 'pike': // Pistol: slide + grip, notch sights, no stock
      B(0.045, 0.05, 0.21, 0, 0.03, -0.08);
      B(0.04, 0.035, 0.16, 0, -0.012, -0.07, 'dark');
      B(0.042, 0.13, 0.06, 0, -0.08, 0, 'dark', 0.22);
      B(0.01, 0.01, 0.05, 0, -0.045, -0.07, 'dark');
      C(0.01, 0.03, 0, 0.03, -0.195);
      B(0.008, 0.018, 0.01, 0.013, 0.064, 0.015, 'dark'); B(0.008, 0.018, 0.01, -0.013, 0.064, 0.015, 'dark');
      B(0.005, 0.014, 0.008, 0, 0.062, -0.175, 'acc');
      B(0.047, 0.012, 0.08, 0, 0.03, -0.03, 'acc');
      muzzle = -0.21; break;
    case 'titan': // LMG: bulky receiver, big round drum, heat-shield barrel, carry handle, bipod
      B(0.1, 0.12, 0.4, 0, -0.012, -0.12);
      B(0.09, 0.03, 0.26, 0, 0.058, -0.09, 'dark');
      C(0.032, 0.3, 0, 0, -0.47);
      for (const z of [-0.38, -0.46, -0.54]) C(0.036, 0.016, 0, 0, z, 'acc');
      C(0.015, 0.14, 0, 0, -0.68); C(0.025, 0.06, 0, 0, -0.77);
      CX(0.085, 0.07, 0, -0.14, -0.15, 'dark'); CX(0.06, 0.075, 0, -0.14, -0.15, 'acc');
      B(0.01, 0.035, 0.01, 0.045, 0.085, -0.06, 'dark'); B(0.01, 0.035, 0.01, 0.045, 0.085, -0.18, 'dark'); B(0.012, 0.012, 0.14, 0.045, 0.1, -0.12, 'dark');
      B(0.01, 0.01, 0.24, 0.025, -0.045, -0.52, 'dark'); B(0.01, 0.01, 0.24, -0.025, -0.045, -0.52, 'dark');
      B(0.006, 0.018, 0.008, 0, 0.065, -0.02, 'dark'); T(0.018, 0.003, 0, 0.075, -0.02);
      B(0.006, 0.04, 0.008, 0, 0.05, -0.6, 'acc');
      B(0.045, 0.12, 0.06, 0, -0.1, 0.02, 'dark', 0.3);
      B(0.075, 0.12, 0.22, 0, -0.03, 0.17); B(0.08, 0.14, 0.03, 0, -0.03, 0.29, 'dark');
      muzzle = -0.8; break;
    case 'breaker': // Shotgun: fat barrel over mag tube, big pump forend, solid stock, bead sight
      B(0.07, 0.085, 0.24, 0, 0, -0.08);
      C(0.025, 0.46, 0, 0.018, -0.42);
      C(0.019, 0.36, 0, -0.035, -0.37);
      B(0.075, 0.065, 0.17, 0, -0.035, -0.38, 'acc');
      for (const z of [-0.33, -0.38, -0.43]) B(0.078, 0.01, 0.012, 0, -0.035, z, 'dark');
      B(0.03, 0.006, 0.4, 0, 0.046, -0.4, 'dark');
      S(0.006, 0, 0.055, -0.62);
      B(0.04, 0.11, 0.05, 0, -0.085, 0.02, 'dark', 0.35);
      B(0.065, 0.11, 0.28, 0, -0.045, 0.17, 'body', -0.12); B(0.07, 0.13, 0.03, 0, -0.06, 0.31, 'dark', -0.12);
      muzzle = -0.66; break;
    case 'ranger': // DMR: slim long, box mag, thumbhole stock, 2x hollow scope
      B(0.06, 0.08, 0.34, 0, 0, -0.12);
      B(0.055, 0.06, 0.32, 0, -0.005, -0.43, 'dark');
      for (const z of [-0.33, -0.4, -0.47, -0.54]) B(0.057, 0.025, 0.03, 0, -0.005, z, 'acc');
      C(0.012, 0.22, 0, 0.01, -0.68); B(0.036, 0.03, 0.06, 0, 0.01, -0.8, 'dark');
      B(0.045, 0.1, 0.08, 0, -0.09, -0.16, 'dark');
      B(0.04, 0.11, 0.05, 0, -0.09, -0.01, 'dark', 0.3);
      B(0.05, 0.04, 0.24, 0, 0.02, 0.16); B(0.05, 0.04, 0.22, 0, -0.075, 0.16, 'body', -0.2); B(0.055, 0.13, 0.04, 0, -0.025, 0.28, 'dark');
      B(0.02, 0.03, 0.02, 0, 0.045, -0.12, 'dark'); B(0.02, 0.03, 0.02, 0, 0.045, -0.24, 'dark');
      B(0.006, 0.02, 0.006, 0, 0.068, -0.3, 'acc'); B(0.02, 0.016, 0.01, 0, 0.066, 0.0, 'dark');   // iron sights
      muzzle = -0.84; break;
    case 'kestrel': // Sniper: very long fluted barrel, muzzle brake, bolt handle, big scope, bipod, skeleton stock
      B(0.065, 0.08, 0.3, 0, 0, -0.08);
      C(0.018, 0.52, 0, 0.01, -0.48);
      for (const z of [-0.3, -0.42, -0.54]) C(0.021, 0.02, 0, 0.01, z, 'acc');
      B(0.05, 0.04, 0.09, 0, 0.01, -0.78, 'dark'); B(0.056, 0.012, 0.012, 0, 0.01, -0.76, 'acc');
      CX(0.006, 0.07, 0.055, 0.0, 0.02); S(0.016, 0.09, 0.0, 0.02, 'dark');
      B(0.04, 0.06, 0.07, 0, -0.07, -0.1, 'dark');
      B(0.04, 0.11, 0.05, 0, -0.085, 0.02, 'dark', 0.3);
      B(0.012, 0.2, 0.012, 0.03, -0.1, -0.52, 'dark', 0.35); B(0.012, 0.2, 0.012, -0.03, -0.1, -0.52, 'dark', 0.35);
      B(0.05, 0.035, 0.26, 0, 0.005, 0.17); B(0.05, 0.035, 0.22, 0, -0.085, 0.18); B(0.05, 0.14, 0.035, 0, -0.04, 0.3, 'dark'); B(0.012, 0.012, 0.12, 0, -0.12, 0.22, 'dark');
      B(0.02, 0.03, 0.02, 0, 0.043, -0.04, 'dark'); B(0.02, 0.03, 0.02, 0, 0.043, -0.2, 'dark');
      B(0.006, 0.02, 0.006, 0, 0.066, -0.5, 'acc'); B(0.02, 0.016, 0.01, 0, 0.066, 0.0, 'dark');    // iron sights
      muzzle = -0.83; break;
  }
  cyberDetail(id, B, C, CX, T);
  return { parts: P, muzzle };
}
// neon strips, energy cells, vents, cables and coils on top of each base shape
function cyberDetail(id, B, C, CX, T) {
  const G = 'glow', S = 'steel';
  const strip = (x, y, z, len) => { B(0.004, 0.01, len, x, y, z, G); B(0.004, 0.01, len, -x, y, z, G); };
  const vents = (x0, y, z0, n, step, w = 0.05) => { for (let i = 0; i < n; i++) B(w, 0.008, 0.012, x0, y, z0 - i * step, S); };
  switch (id) {
    case 'vanguard':
      strip(0.037, 0.012, -0.12, 0.3);
      vents(0, 0.042, -0.33, 5, 0.035, 0.055);
      CX(0.022, 0.074, 0, -0.035, 0.05, 'dark'); CX(0.023, 0.012, 0, -0.035, 0.05, G);     // energy cell + ring
      C(0.006, 0.22, 0.03, -0.03, -0.18, S);                                                   // cable
      B(0.012, 0.012, 0.012, 0.03, 0.03, -0.6, G);                                             // muzzle light
      break;
    case 'hornet':
      B(0.004, 0.06, 0.004, 0.041, 0.0, -0.1, G, 0, 0, 0.6); B(0.004, 0.06, 0.004, 0.041, 0.0, -0.1, G, 0, 0, -0.6);   // X on the side
      B(0.004, 0.012, 0.2, -0.041, 0.02, -0.1, G);
      for (const z of [-0.27, -0.29, -0.31]) C(0.028, 0.006, 0, 0.005, z, S);
      B(0.036, 0.006, 0.05, 0, -0.03, -0.15, G);                                              // mag window
      break;
    case 'pike':
      strip(0.0235, 0.04, -0.08, 0.18);
      B(0.03, 0.012, 0.012, 0, -0.145, 0.01, G);                                              // grip cell
      vents(0, 0.057, -0.06, 4, 0.025, 0.035);
      break;
    case 'titan':
      CX(0.05, 0.078, 0, -0.14, -0.15, G);                                                    // glowing drum core
      strip(0.051, 0.03, -0.12, 0.34);
      for (const z of [-0.42, -0.5]) C(0.037, 0.008, 0, 0, z, G);
      C(0.008, 0.3, 0.05, -0.06, -0.3, S);                                                    // feed cable
      vents(0, 0.075, -0.05, 6, 0.03, 0.08);
      break;
    case 'breaker':
      for (const z of [-0.33, -0.38, -0.43]) B(0.08, 0.005, 0.006, 0, -0.003, z, G);           // pump neon ribs
      strip(0.036, 0.02, -0.08, 0.2);
      C(0.02, 0.012, 0, -0.035, -0.56, G);                                                    // tube tip glow
      B(0.05, 0.02, 0.05, 0, 0.045, -0.02, S);
      break;
    case 'ranger':
      for (const z of [-0.6, -0.64, -0.68, -0.72]) T(0.018, 0.004, 0, 0.01, z, G);            // rail coils
      strip(0.031, 0.015, -0.12, 0.3);
      C(0.006, 0.26, -0.03, -0.03, -0.3, S);
      break;
    case 'kestrel':
      strip(0.02, 0.02, -0.48, 0.5);                                                          // rail-gun barrel lights
      for (const z of [-0.36, -0.48, -0.6]) T(0.026, 0.005, 0, 0.01, z, G);
      CX(0.03, 0.06, 0, -0.07, -0.1, G);                                                       // power cell window
      break;
  }
}
function opticParts(key) {
  const P = [];
  const B = (w, h, d, x, y, z, m = 'dark', rx = 0, rz = 0) => P.push(['box', [w, h, d], x, y, z, rx, 0, rz, m]);
  const C = (r, len, x, y, z, m = 'dark', r2 = r, open = true) => P.push(['cyl', [r2, r, len, 16, 1, open], x, y, z, HP, 0, 0, m]);
  const CY = (r, len, x, y, z, m = 'dark') => P.push(['cyl', [r, r, len, 10, 1, false], x, y, z, 0, 0, 0, m]);
  const T = (r, tube, x, y, z, m = 'dark') => P.push(['torus', [r, tube, 6, 20], x, y, z, 0, 0, 0, m]);
  const Y = 0.077;
  switch (key) {
    case 'reddot':   // open reflex sight: two posts with red tips, glowing curved window edge, dot floats in the middle
      B(0.07, 0.014, 0.05, 0, 0.051, -0.15);
      B(0.1, 0.014, 0.05, 0, 0.051, -0.15);
      for (const sd of [-1, 1]) {
        B(0.014, 0.034, 0.044, sd * 0.044, Y - 0.024, -0.15);                       // side cheeks
        B(0.008, 0.07, 0.012, sd * 0.046, Y + 0.004, -0.15);                        // posts
        B(0.01, 0.014, 0.013, sd * 0.046, Y + 0.042, -0.15, 'red');                 // red tips
        B(0.024, 0.005, 0.008, sd * 0.026, Y - 0.017, -0.15, 'cyan', 0, -sd * 0.45);   // curved glow edge (sides)
      }
      B(0.03, 0.005, 0.008, 0, Y - 0.023, -0.15, 'cyan');                           // curved glow edge (bottom)
      break;
    case '2x':       // tall two-prong holo sight with a glowing bar in its base; reticle is projected (HUD)
      B(0.11, 0.03, 0.06, 0, Y - 0.033, -0.13);
      B(0.03, 0.01, 0.03, 0, Y - 0.013, -0.13);
      B(0.084, 0.005, 0.012, 0, Y - 0.017, -0.104, 'cyan');
      for (const sd of [-1, 1]) {
        B(0.014, 0.07, 0.016, sd * 0.052, Y + 0.005, -0.13, 'dark', 0, -sd * 0.16);  // prong
        B(0.014, 0.024, 0.016, sd * 0.045, Y + 0.043, -0.13, 'dark', 0, sd * 0.7);   // hooked tip
      }
      break;
    case '4x':
      B(0.03, 0.016, 0.12, 0, 0.05, -0.14); C(0.022, 0.18, 0, Y, -0.13); C(0.022, 0.05, 0, Y, -0.245, 'dark', 0.032); T(0.032, 0.004, 0, Y, -0.27, 'acc');
      CY(0.01, 0.025, 0, Y + 0.03, -0.13); C(0.026, 0.03, 0, Y, -0.03, 'dark', 0.026);
      break;
    case '8x':
      B(0.02, 0.03, 0.02, 0, 0.045, -0.04); B(0.02, 0.03, 0.02, 0, 0.045, -0.2);
      C(0.032, 0.3, 0, Y, -0.13); C(0.032, 0.08, 0, Y, -0.31, 'dark', 0.046); T(0.046, 0.006, 0, Y, -0.35, 'acc');
      C(0.036, 0.06, 0, Y, 0.04, 'dark', 0.036); CY(0.013, 0.03, 0, Y + 0.04, -0.13);
      P.push(['cyl', [0.012, 0.012, 0.03, 10, 1, false], 0.045, Y, -0.13, 0, 0, HP, 'dark']);
      break;
  }
  return P;
}
function opticAllowed(gunId, key) { const o = OPTICS[key]; return !!o && (!o.only || o.only.includes(gunId)); }
function weaponZoom(w) { return w && w.optic && OPTICS[w.optic] ? OPTICS[w.optic].zoom : (w ? w.def.zoom : 1); }
// put an optic model on a gun's view model (or remove it)
function setOptic(w, key) {
  if (!w || !w.model) return;
  w.optic = key || null;
  const m = w.model;
  if (m.opticG) { m.group.remove(m.opticG); m.opticG = null; }
  for (const o of m.group.userData.sight || []) o.visible = !key;
  if (key) {
    const g = new THREE.Group();
    m.mats.red = m.mats.red || new THREE.MeshBasicMaterial({ color: 0xff3030 });
    m.mats.cyan = m.mats.cyan || new THREE.MeshBasicMaterial({ color: 0x8ff8ff });
    for (const [kind, a, x, y, z, rx, ry, rz, mm] of opticParts(key)) { const o = new THREE.Mesh(partGeo(kind, a), m.mats[mm] || m.mats.dark); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); }
    m.group.add(g); m.opticG = g;
  }
}
const _gGeo = new Map();
function partGeo(kind, a) {
  const k = kind + a.join(',');
  if (!_gGeo.has(k)) {
    let g;
    if (kind === 'box') g = new THREE.BoxGeometry(a[0], a[1], a[2]);
    else if (kind === 'cyl') g = new THREE.CylinderGeometry(a[0], a[1], a[2], a[3], a[4], a[5]);
    else if (kind === 'torus') g = new THREE.TorusGeometry(a[0], a[1], a[2], a[3]);
    else g = new THREE.SphereGeometry(a[0], a[1], a[2]);
    _gGeo.set(k, g);
  }
  return _gGeo.get(k);
}
// one merged geometry per weapon (for floor loot: 1 draw call each)
const _floorGunGeo = new Map();
const _floorOptGeo = new Map();
function floorOpticGeo(key) {
  if (_floorOptGeo.has(key)) return _floorOptGeo.get(key);
  const pos = [], nor = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new V3(1, 1, 1);
  for (const [kind, a, x, y, z, rx, ry, rz] of opticParts(key)) {
    let g = partGeo(kind, a); g = g.index ? g.toNonIndexed() : g.clone();
    m4.compose(new V3(x, y - 0.06, z + 0.14), q.setFromEuler(e.set(rx, ry, rz)), one); g.applyMatrix4(m4);
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    for (let i = 0; i < pa.length; i++) { pos.push(pa[i]); nor.push(na[i]); }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.scale(3.2, 3.2, 3.2); out.rotateY(Math.PI / 2); out.computeBoundingSphere();
  _floorOptGeo.set(key, out); return out;
}
function floorGunGeo(id) {
  if (_floorGunGeo.has(id)) return _floorGunGeo.get(id);
  const pos = [], nor = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new V3(1, 1, 1);
  for (const [kind, a, x, y, z, rx, ry, rz] of gunParts(id).parts) {
    let g = partGeo(kind, a); g = g.index ? g.toNonIndexed() : g.clone();
    m4.compose(new V3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
    g.applyMatrix4(m4);
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    for (let i = 0; i < pa.length; i++) { pos.push(pa[i]); nor.push(na[i]); }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.scale(1.5, 1.5, 1.5); out.rotateY(Math.PI / 2); out.computeBoundingSphere();
  _floorGunGeo.set(id, out);
  return out;
}
function buildGunModel(def) {
  const g = new THREE.Group();
  const ac = new THREE.Color(AMMO[def.ammo].color);
  const mats = {
    body: new THREE.MeshLambertMaterial({ color: def.color }),
    dark: new THREE.MeshLambertMaterial({ color: 0x1e2024, side: THREE.DoubleSide }),
    acc: new THREE.MeshLambertMaterial({ color: ac, emissive: ac, emissiveIntensity: 0.25 }),
    glow: new THREE.MeshBasicMaterial({ color: ac.clone().lerp(new THREE.Color(0xffffff), 0.35) }),
    steel: new THREE.MeshLambertMaterial({ color: 0x8c96a2 }),
  };
  const spec = gunParts(def.id);
  for (const [kind, a, x, y, z, rx, ry, rz, m] of spec.parts) {
    const o = new THREE.Mesh(partGeo(kind, a), mats[m]); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o);
    if (kind === 'torus' && Math.abs(y - 0.075) < 0.012) (g.userData.sight = g.userData.sight || []).push(o);   // built-in sight ring
  }
  // right hand wraps the grip (fingers curl around it), left hand supports the handguard
  // forearms aimed like a real FPS: right arm to the bottom-right corner, left arm to the bottom-left
  const hR = Robots.makeFPHand(1, 2.3, 1.4);
  hR.g.scale.setScalar(1.3);
  hR.g.position.set(0.045, -0.1, 0.0); Robots.orientHand(hR.g, [0.55, -0.6, 0.6], [1, 0.2, 0]); g.add(hR.g);
  const fzMap = { pike: -0.02, hornet: -0.26, breaker: -0.38, titan: -0.3 };
  const fz = fzMap[def.id] !== undefined ? fzMap[def.id] : -def.len * 0.5;
  const hL = Robots.makeFPHand(-1, 1.7, 1.0);
  hL.g.scale.setScalar(1.3);
  if (def.id === 'pike') { hL.g.position.set(-0.03, -0.12, 0.0); Robots.orientHand(hL.g, [-0.45, -0.65, 0.6], [0, -1, 0.2]); }
  else { hL.g.position.set(0.0, -0.08, fz); Robots.orientHand(hL.g, [-0.6, -0.45, 0.65], [0, -1, 0]); }
  g.add(hL.g);
  const flash = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const fy = def.id === 'titan' ? 0 : def.id === 'pike' ? 0.03 : 0.01;
  flash.position.set(0, fy, spec.muzzle - 0.03);
  flash.scale.setScalar(def.id === 'breaker' || def.id === 'kestrel' ? 0.26 : def.id === 'hornet' || def.id === 'pike' ? 0.13 : 0.18);
  flash.visible = false;
  g.add(flash);
  g.visible = false;
  vmScene.add(g);
  return { group: g, flash, muzzleZ: spec.muzzle, hands: [hR, hL], mats };
}

// =====================================================================
// Game state
// =====================================================================
let state = 'menu'; // menu | playing | paused | over
let mode = 'solo';  // solo | host | client
let match = null, P = null;
let now = 0;
let bots = [];
const humans = new Map(); // remote humans (id -> obj)
let bullets = [];
let lootBoxes = [];
let ab = { domes: [], pads: [], strikes: [], walls: [], drops: [] };
let rope = null;
let myId = 0;

function hipVfov() { return 2 * Math.atan(Math.tan(settings.fov * DEG / 2) * 0.75) / DEG; }
function legendOf(id) { return LEGENDS.find((l) => l.id === id) || LEGENDS[0]; }

function makeWeapon(id) {
  const def = WEAPONS[id] || WEAPONS.vanguard;
  return { def, mag: def.mag, reloadT: 0, nextShot: 0, shotIdx: 0, lastShot: -9, model: buildGunModel(def) };
}

function createPlayer() {
  const L = legendOf(loadout.legend);
  P = {
    kind: 'local', id: myId, name: settings.name, legend: L,
    pos: new V3(), vel: new V3(), hw: 0.32, h: 1.8, eyeH: 1.62, onGround: false, wasGround: false, wallN: null,
    yaw: 0, pitch: 0, state: 'sky', lives: 3,
    hp: 100, shield: 50, shieldMax: 50, evoLvl: 0, evo: 0, knockHP: 100, bleed: 0, selfRevUsed: false, revT: 0, respawnT: 0,
    weapons: [null, null], cur: 2, fists: makeFists(), ammo: { light: 0, heavy: 0, shells: 0, sniper: 0 }, punchT: 0, nextPunch: 0, punchSide: false, bagOpen: false, ads: 0, swapT: 0,
    heal: null, inv: { syringe: 0, medkit: 0, cell: 0, battery: 0 }, nades: { frag: 0, smoke: 0 }, nadeCd: 0, throwT: 0,
    tacCd: 0, ult: 0, stimT: 0, phaseT: 0, droneT: 0, grapple: null, spawnProtect: 0,
    sliding: false, slideReady: 0, climbing: false, climbT: 0, climbDone: false, justLanded: false,
    landDip: 0, bobT: 0, vmKick: 0, swayX: 0, swayY: 0, lastFire: -9, sprinting: false, alt: 0, dmgFlash: 0,
    crouchAmt: 0, placement: 0, lastAttacker: null, deathPos: new V3(),
  };
  P.fists.model.group.visible = true;
  Robots.setFPColors(hexOf(L.color), 0x9ff6ff);
}
// respawn loadout: the guns you had (full mags), one pack of every ammo type, one of every heal
function respawnKit() {
  const ids = P.keptGuns || [null, null];
  for (let i = 0; i < 2; i++) { const k = ids[i]; if (k && WEAPONS[k.id || k]) { P.weapons[i] = makeWeapon(k.id || k); if (k.optic) setOptic(P.weapons[i], k.optic); } }
  for (const k in AMMO) P.ammo[k] = AMMO[k].pickup;
  for (const k in ITEMS) P.inv[k] = 1;
  const slot = P.weapons[0] ? 0 : P.weapons[1] ? 1 : -1;
  if (slot >= 0) { P.fists.model.group.visible = false; P.cur = slot; P.weapons[slot].model.group.visible = true; }
  P.keptGuns = null;
}
function resetLife() {
  P.dmgLog = new Map();
  P.hp = 100; resetEvo(P); P.knockHP = 100; P.selfRevUsed = false; P.revT = 0;
  P.inv = { syringe: 0, medkit: 0, cell: 0, battery: 0 };
  P.nades = { frag: 0, smoke: 0 };
  P.ammo = { light: 0, heavy: 0, shells: 0, sniper: 0 };
  P.heal = null; P.grapple = null; P.stimT = 0; P.phaseT = 0; P.droneT = 0;
  for (const w of P.weapons) if (w) vmScene.remove(w.model.group);
  P.weapons = [null, null]; P.cur = 2; P.ads = 0; P.fists.model.group.visible = true;
  P.optics = [];
}
const OPT_MAX = 4;
function stashOrDrop(key) { if (!key) return; if ((P.optics || (P.optics = [])).length < OPT_MAX) P.optics.push(key); else dropFloor('optic', key, 1); }
// a gun you just got: put the best fitting optic from the stash on it (if it has none)
function autoOptic(w) {
  if (!w || w.optic || !P.optics || !P.optics.length) return;
  const order = ['8x', '4x', '2x', 'reddot'], i = P.optics.map((k, j) => [k, j]).filter(([k]) => opticAllowed(w.def.id, k)).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))[0];
  if (i) { setOptic(w, i[0]); P.optics.splice(i[1], 1); }
}
function randomSpawn(minDist = 0, from = null) {
  if (match && match.time > 5 && ring.stages.length) return ringSpawnPoint();
  for (let i = 0; i < 40; i++) {
    const s = pick(world.spawns);
    if (!from || s.distanceTo(from) >= minDist) return s.clone();
  }
  return pick(world.spawns).clone();
}
function skydiveLocal() {
  if (!P.mesh) { P.mesh = makeCharMesh({ legend: P.legend.id, paint: hexOf(P.legend.color), accent: 0xe8fbff }); P.mesh.g.visible = false; }
  P.tpCam = 1;
  const s = randomSpawn();
  P.pos.set(s.x, 190 + rand(0, 40), s.z);
  P.vel.set(0, -10, 0);
  P.yaw = Math.atan2(s.x, s.z); // face toward center
  P.pitch = -35 * DEG;
  P.state = 'sky';
  P.h = 1.8;
}

// ---------------------------------------------------------------------
// Bots
// ---------------------------------------------------------------------
function createBot(id, look) {
  const diff = DIFFS[match.cfg.diff];
  const color = pick(BOT_COLORS);
  const name = pick(NAMES) + '-' + String(id + 1).padStart(2, '0');
  const b = {
    kind: 'bot', id, name, color, pos: new V3(), vel: new V3(), hw: 0.3, h: 1.8, onGround: false, wasGround: false, wallN: null,
    yaw: 0, state: 'sky', lives: 3, hp: 100, shield: 50, shieldMax: 50, evoLvl: 0, evo: 0, knockHP: 100, bleed: 0, selfRevUsed: false, revT: 0, respawnT: 0,
    gun: pick(['ar', 'ar', 'smg', 'dmr']), target: null, thinkT: Math.random() * 0.3, pickT: Math.random(), canSee: false, seenT: 0,
    strafeT: 0, strafeDir: 1, burst: 0, fireCd: 0, crouch: 0, crouchT: 0, detourT: 0, detour: new V3(), stuckT: 0, lastCheck: new V3(),
    offset: new V3(rand(-4, 4), 0, rand(-4, 4)), revealT: 0, lastHitT: -9, lastAttacker: null, lastPos: new V3(), moving: false,
    puppet: mode === 'client', tpos: new V3(), tyaw: 0,
  };
  b.legend = legendOf(look ? look.legend : pick(LEGEND_IDS));
  if (look && look.color !== undefined) b.color = look.color;
  b.mesh = makeCharMesh({ legend: b.legend.id, paint: b.color, accent: hexOf(b.legend.color) }, null);
  if (!b.puppet) botSkydive(b, true);
  return b;
}
function botSkydive(b, first) {
  // same drop as the player: start 190-230 m up, glide toward a chosen landing spot
  const s = randomSpawn(first ? 0 : 30, P ? P.pos : null);
  let a = Math.random() * Math.PI * 2, off = rand(15, 70);
  for (let k = 0; k < 6 && world.island && !world.island.inside(s.x + Math.cos(a) * off, s.z + Math.sin(a) * off, 20); k++) { a = Math.random() * Math.PI * 2; off *= 0.6; }
  b.skyTarget = new V3(s.x, 0, s.z);
  b.pos.set(s.x + Math.cos(a) * off, 190 + rand(0, 40), s.z + Math.sin(a) * off);
  b.skyDive = Math.random() < 0.8 ? rand(0.55, 1) : rand(0.2, 0.5);    // how hard this bot dives (look-down amount)
  b.vel.set(0, -10, 0);
  b.state = 'sky';
  b.hp = 100; resetEvo(b); b.lootT = -1; b.knockHP = 100; b.selfRevUsed = false; b.revT = 0;
  b.target = null; b.canSee = false; b.seenT = 0;
  b.tacCd = rand(4, 14); b.ultC = rand(0, 40); b.stimT = 0; b.phaseT = 0; b.droneT = 0; b.nadeCd = 6; b.frags = 0; b.smokesN = 0; b.wallhackT = 0;
  b.mesh.g.visible = true;
}

// combatant helpers -----------------------------------------------------
function allCombatants() {
  const out = [];
  if (P) out.push(P);
  for (const b of bots) out.push(b);
  for (const h of humans.values()) out.push(h);
  return out;
}
function isTargetable(c) {
  if (c.state !== 'alive' && c.state !== 'knocked') return false;
  if (c.kind === 'local') return P.phaseT <= 0 && now > P.spawnProtect;
  if (c.kind === 'human') return !c.phase;
  if (c.kind === 'bot' && (c.phaseT > 0 || c.phase)) return false;
  return true;
}
function chestOf(c, out) {
  const h = c.state === 'knocked' ? 0.4 : c.kind === 'local' ? P.eyeH - 0.4 : c.kind === 'human' ? (c.h || 1.8) - 0.6 : 1.25 - 0.45 * c.crouch;
  return out.set(c.pos.x, c.pos.y + h, c.pos.z);
}
function labelOf(c) { return c.kind === 'bot' ? 'b' + c.id : 'h' + c.id; }
function findByLabel(l) {
  if (!l) return null;
  const id = +l.slice(1);
  if (l[0] === 'b') return bots[id] || null;
  if (id === myId) return P;
  return humans.get(id) || null;
}
function nameOfLabel(l) { if (!l) return 'เลือดหมด'; if (l === 'ring') return '🌀 วงบีบ'; const c = findByLabel(l); return c ? c.name : '???'; }
function aliveCount() {
  let n = 0;
  for (const c of allCombatants()) if (c.state !== 'out') n++;
  return n;
}

// =====================================================================
// Match lifecycle
// =====================================================================
function clearMatch() {
  if ($('champBanner')) $('champBanner').style.display = 'none';
  if (P && P.mesh) { disposeChar(P.mesh); P.mesh = null; }
  for (const o of trail.pool) o.m.visible = false;
  skyTrails.clear();
  for (const b of bots) disposeChar(b.mesh);
  bots = [];
  for (const h of humans.values()) disposeChar(h.mesh);
  humans.clear();
  for (const b of bullets) { } bullets = [];
  for (const x of lootBoxes) scene.remove(x.mesh); lootBoxes = [];
  while (graves.length) removeGrave(graves[0]);
  for (const d of ab.domes) scene.remove(d.mesh);
  for (const p of ab.pads) scene.remove(p.mesh);
  for (const s of ab.strikes) scene.remove(s.mesh);
  for (const w of ab.walls) world.removeBox(w.box);
  for (const d of ab.drops) scene.remove(d.mesh);
  ab = { domes: [], pads: [], strikes: [], walls: [], drops: [] };
  for (const n of nades) scene.remove(n.mesh); nades.length = 0;
  for (const sm of smokes) scene.remove(sm.pts); smokes.length = 0;
  if (rope) { rope.remove(); rope = null; }
  fx.clear();
  if (P) { for (const w of P.weapons) if (w) vmScene.remove(w.model.group); vmScene.remove(P.fists.model.group); }
  clearFloorItems();
  ringMesh.visible = ringNextMesh.visible = false;
  $('bag').style.display = 'none';
  P = null;
  $('feed').innerHTML = '';
}

function startMatch(cfg) {
  clearMatch();
  sfx.init();
  now = 0;
  match = { cfg, kills: 0, knocks: 0, dmg: 0, shots: 0, hits: 0, heads: 0, time: 0, over: false, snapT: 0, stT: 0, tr: [], endT: -1 };
  if (!cfg.seed) cfg.seed = Math.floor(Math.random() * 1e9);
  initRing(cfg.seed); ringPrevIdx = -1;
  createPlayer();
  generateFloorLoot(cfg.seed);
  skydiveLocal();
  if (mode !== 'client') {
    const nHumans = 1 + (mode === 'host' ? lobby.players.length - 1 : 0);
    const nBots = Math.max(0, cfg.total - nHumans);
    for (let i = 0; i < nBots; i++) bots.push(createBot(i));
  }
  if (mode === 'host') for (const p of lobby.players) if (p.id !== myId) ensureHuman(p.id, p.name, p.legend);
  state = 'playing';
  showScreen(null);
  $('hud').style.display = 'block';
  buildHudStatic();
  lockPointer();
  sfx.music(null); sfx.matchStart(); // no music while fighting; the final ring brings a quiet tension track
  sfx.preloadMusic(['victory', 'champ', 'final', 'defeat']);
  // warm up the champion effects (shaders / buffers) while the match loads, far below the map
  { const w = new V3(0, -400, 0); fx.pillar(w, 0xffd24a, 1, 0.05); fx.ring(w, 0xffd24a, 0.1, 0.2, 0.05); fx.sphereWave(w, 0xfff0b0, 0.2, 0.05); fx.sparks(w, 0xffd24a, 4, 1, 0.05, 0.3); }
  toast('กระโดดร่ม! กด W พุ่งไปทางที่มอง (ก้มหน้า = ดิ่งเร็ว) · ไม่กด = ลอยลงช้าๆ', 3.5);
}

// Esc = back / close for every window: bag, wheels, password box, settings, controls, setup, online, lobby, pause, results
let pausedAt = -1;
function visibleScreen() { return screens.find((id) => $(id).style.display === 'flex') || null; }
function escapeUI(e) {
  if (BM.open) { closeBigMap(); return; }
  if (P && P.bagOpen) { closeBag(); return; }
  if (wheel.open) { closeWheel(); return; }
  if ($('pwBox') && $('pwBox').style.display !== 'none' && visibleScreen() === 'online') { $('pwBox').style.display = 'none'; return; }
  const sc = visibleScreen();
  const press = (id) => { const b = $(id); if (b && b.offsetParent !== null) b.click(); };
  if (sc === 'settings') press('btnSetBack');
  else if (sc === 'controls') press('btnCtrlBack');
  else if (sc === 'setup') press('btnBack');
  else if (sc === 'online') press('btnOnlineBack');
  else if (sc === 'lobby') press('btnLobbyLeave');
  else if (sc === 'over') press('btnOverMenu');
  else if (sc === 'pause') { if (performance.now() - pausedAt > 350) { sfx.ui('back'); resumeGame(); } }
  else return;
  e.preventDefault();
}
function pauseGame() {
  if (state !== 'playing') return;
  pausedAt = performance.now();
  state = mode === 'solo' ? 'paused' : 'paused';
  showScreen('pause');
}
function resumeGame() { showScreen(null); lockPointer(); }
function quitToMenu() {
  if (net) { net.close(); net = null; }
  mode = 'solo';
  clearMatch();
  match = null; state = 'menu';
  $('hud').style.display = 'none';
  if (document.pointerLockElement) document.exitPointerLock();
  showScreen('mainMenu');
}

const REMATCH_SECS = 12;
// personal end (out of lives) or final result. final = the whole match is decided.
// Winning does not end your control: you keep running, shooting and healing to music while a CHAMPION
// banner shows. Bag, pickups, skills and grenades are locked. Enter or Esc opens the results.
function beginChampion(winnerName, final) {
  match.champ = { name: winnerName, final, left: 4 };   // results open by themselves after 4 s
  P.spawnProtect = now + 99999;
  if (P.bagOpen) closeBag();
  if (wheel.open) closeWheel();
  if (P.nadeEquip) unequipNade();
  sfx.music('victory');
  flashScreen('rgba(255,205,80,0.55)');
  const at = P.pos.clone();
  fx.pillar(at, 0xffd24a, 40, 2.5, 1.6); fx.ring(at, 0xffd24a, 0.5, 14, 1.4); fx.sphereWave(new V3(at.x, at.y + 1, at.z), 0xfff0b0, 9, 1.2);
  for (let i = 0; i < 6; i++) setTimeout(() => { if (!match || !match.champ || !P) return; const a = Math.random() * 6.28, d = 6 + Math.random() * 8; if (!process.env.DZT_NOFW) fx.sparks(new V3(P.pos.x + Math.cos(a) * d, P.pos.y + 10 + Math.random() * 8, P.pos.z + Math.sin(a) * d), [0xffd24a, 0x5fe3ff, 0xff5ccf, 0x5dffb0][i % 4], 40, 9, 1.4, 0.3); if (!process.env.DZT_NOEXP) sfx.explosion(0.25, P.pos); }, 500 + i * 650);
  $('toast').className = ''; toastT = 0;
  const b = $('champBanner'); b.classList.remove('small'); b.style.display = process.env.DZT_NOBANNER ? 'none' : 'block';
}
function showChampResults() {
  if (!match || !match.champ || match.over) return;
  const c = match.champ;
  $('champBanner').style.display = 'none';
  match.champShown = true;
  endMatch(true, c.name, c.final);
}
function endMatch(win, winnerName, final = mode === 'solo') {
  if (!match) return;
  if (win && !match.over && !match.champShown && P && P.state === 'alive' && state === 'playing') {
    if (!match.champ) beginChampion(winnerName, final);
    else if (final) match.champ.final = true;
    return;
  }
  if (match.over) { if (final) finalizeMatch(win, winnerName); return; }
  match.over = true;
  state = 'over';
  sfx.ambientOff(); if (!win || !match.champ) sfx.music(win ? 'victory' : 'defeat');
  if (document.pointerLockElement) document.exitPointerLock();
  const acc = match.shots ? (match.hits / match.shots * 100) : 0;
  const hs = match.hits ? (match.heads / match.hits * 100) : 0;
  const place = win ? 1 : (P.placement || aliveCount() + 1);
  match.place = place;
  $('overTitle').textContent = win ? 'CHAMPION' : 'ELIMINATED';
  $('overTitle').className = win ? 'champ' : '';
  $('overEyebrow').textContent = win ? 'Last one standing' : 'Match result';
  $('overSub').textContent = win ? 'คุณคือผู้รอดชีวิตคนสุดท้าย' : (winnerName ? `ผู้ชนะ: ${winnerName}` : `อันดับ #${place}`);
  $('overStats').innerHTML = [
    ['อันดับ', '#' + place], ['Kills', match.kills], ['Knocks', match.knocks], ['Damage', Math.round(match.dmg)],
    ['Accuracy', acc.toFixed(1) + '%'], ['Headshot', hs.toFixed(1) + '%'], ['เวลารอด', fmtTime(match.time)], ['Legend', P.legend.name],
  ].map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
  setOverButtons();
  showScreen('over');
  if (final) finalizeMatch(win, winnerName);
  else if (mode !== 'solo') { $('overSub').textContent = 'แมตช์ยังไม่จบ — รอดูผลได้ แล้วจะกลับห้องพร้อมเพื่อนอัตโนมัติ'; $('overCount').textContent = ''; }
}
function finalizeMatch(win, winnerName) {
  if (!match || match.final) return;
  match.final = true;
  if (win) { $('overTitle').textContent = 'CHAMPION'; $('overTitle').className = 'champ'; $('overEyebrow').textContent = 'Last one standing'; }
  $('overSub').textContent = win ? 'คุณคือผู้รอดชีวิตคนสุดท้าย' : (winnerName ? 'ผู้ชนะแมตช์นี้: ' + winnerName : 'แมตช์จบแล้ว');
  if (mode !== 'solo') match.backAt = performance.now() + REMATCH_SECS * 1000;
  setOverButtons();
}
function setOverButtons() {
  const online = mode !== 'solo';
  $('btnAgain').style.display = !online || (match && match.final) ? '' : 'none';
  $('btnAgain').textContent = online ? (mode === 'host' ? 'กลับห้องเลย (ทุกคน)' : 'กลับห้องเลย') : 'เล่นอีกครั้ง';
  $('btnOverMenu').textContent = online ? 'ออกจากห้อง' : 'เมนูหลัก';
}
// everyone returns to the same room after an online match (no need to create a new room)
function returnToLobby() {
  if (mode === 'solo') return;
  clearMatch();
  match = null; state = 'menu';
  $('hud').style.display = 'none';
  if (document.pointerLockElement) document.exitPointerLock();
  if (mode === 'host') { if (net) net.send({ t: 'relobby' }); broadcastLobby(); }
  showLobby();
  setLobbyStatus(mode === 'host' ? 'กลับมาที่ห้องแล้ว — กดเริ่มเกมเพื่อเล่นอีกรอบ' : 'กลับมาที่ห้องแล้ว — รอโฮสต์เริ่มรอบใหม่');
}
setInterval(() => {
  if (state !== 'over' || !match || !match.backAt) return;
  const left = Math.max(0, Math.ceil((match.backAt - performance.now()) / 1000));
  $('overCount').textContent = 'กลับเข้าห้องอัตโนมัติใน ' + left + ' วิ';
  // the host brings everyone back; clients follow the host's 'relobby' (or go back themselves a bit later)
  if (left <= 0 && (mode === 'host' || performance.now() > match.backAt + 4000)) returnToLobby();
}, 250);
function fmtTime(s) { s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

// =====================================================================
// Player update
// =====================================================================
function updatePlayer(dt) {
  const w = curW();
  // ---- look
  const curV = camera.fov;
  const sensScale = Math.tan(curV * DEG / 2) / Math.tan(hipVfov() * DEG / 2);
  if (wheel.open) {
    wheel.vx += mouse.dx; wheel.vy += mouse.dy; mouse.dx = mouse.dy = 0;
    const L = Math.hypot(wheel.vx, wheel.vy);
    if (L > 18) { const ps = wheel.sel; wheel.sel = wheelPick(); if (ps !== wheel.sel) sfx.wheelTick(); if (L > 120) { wheel.vx *= 120 / L; wheel.vy *= 120 / L; } renderWheel(); }
  }
  const k = 0.022 * settings.sens * DEG * lerp(1, sensScale * settings.adsMult, P.ads);
  P.yaw -= mouse.dx * k; P.pitch -= mouse.dy * k;
  P.pitch = clamp(P.pitch, -89 * DEG, 89 * DEG);
  P.swayX = clamp(P.swayX + mouse.dx * 0.0004, -0.06, 0.06);
  P.swayY = clamp(P.swayY + mouse.dy * 0.0004, -0.06, 0.06);
  P.swayX *= Math.exp(-dt * 10); P.swayY *= Math.exp(-dt * 10);
  mouse.dx = mouse.dy = 0;

  // ---- timers
  if (P.tacCd > 0) P.tacCd -= dt;
  if (P.state === 'alive' || P.state === 'knocked') P.ult = Math.min(100, P.ult + dt * 100 / P.legend.ult.charge);
  if (P.stimT > 0) P.stimT -= dt;
  if (P.phaseT > 0) P.phaseT -= dt;
  if (P.droneT > 0) { P.droneT -= dt; if (P.state === 'alive') P.hp = Math.min(100, P.hp + 6 * dt); }
  if (P.dmgFlash > 0) P.dmgFlash -= dt;

  if (P.state === 'dead') {
    P.respawnT -= dt;
    if (P.respawnT <= 0) { resetLife(); respawnKit(); skydiveLocal(); toast('เกิดใหม่! ได้ปืนเดิมคืน + กระสุนอย่างละแพ็ค + ยาอย่างละ 1', 3); }
    setCamera(dt);
    return;
  }
  if (P.state === 'out') { setCamera(dt); return; }
  if (P.state === 'knocked') updateKnocked(dt);
  if (P.state === 'dead') { setCamera(dt); return; }

  const champ = !!(match && match.champ);
  if (P.state === 'alive' && !champ) {
    if (pressed.KeyQ) useTac();
    if (pressed.KeyZ) useUlt();
    if (pressed.KeyE) {
      const zn = zipNear(), it = nearestFloorItem();
      if (zn && (!it || Math.hypot(it.pos.x - P.pos.x, it.pos.z - P.pos.z) > 1.2)) startZip(zn); else tryPickup();
    }
  }
  if (P.zip && P.state !== 'alive') P.zip = null;
  if (champ && !match.over) {
    const c = match.champ, before = Math.ceil(c.left);
    c.left -= dt;
    const n = Math.max(0, Math.ceil(c.left));
    if (n !== before) $('cbCount').textContent = n;
    if (c.left <= 0 || pressed.Enter || pressed.NumpadEnter) showChampResults();
  }
  if (P.zip) updateZip(dt); else updateMovement(dt);
  if (pressed.KeyC) startInspect();
  if (P.nadeCd > 0) P.nadeCd -= dt;
  if (P.throwT > 0) P.throwT -= dt;
  if (!champ) nadeInput(dt);
  healInput();
  if (P.state === 'alive') { updateWeapon(dt); updateHeal(dt); }
  else { P.ads = approach(P.ads, 0, dt * 6); }
  if (P.pos.y < -30) { const s = randomSpawn(); P.pos.copy(s); P.vel.set(0, 0, 0); }
  setCamera(dt);
}

function setCamera(dt) {
  if (P.state === 'dead' || P.state === 'out') {
    const kc = P.killer && findByLabel(P.killer);
    if (kc && kc !== P && (kc.state === 'alive' || kc.state === 'knocked') && kc.pos.distanceTo(P.deathPos) < 150) {
      // behind the death box, looking at the killer
      _v1.set(kc.pos.x - P.deathPos.x, 0, kc.pos.z - P.deathPos.z).normalize();
      camera.position.set(P.deathPos.x - _v1.x * 3, P.deathPos.y + 3.2, P.deathPos.z - _v1.z * 3);
      camera.lookAt(kc.pos.x, kc.pos.y + 1.3, kc.pos.z);
    } else {
      camera.position.set(P.deathPos.x, P.deathPos.y + 4, P.deathPos.z + 3);
      camera.rotation.set(-55 * DEG, 0, 0);
    }
  } else {
    const bob = (P.onGround && !P.sliding && P.state === 'alive') ? Math.sin(P.bobT * 2) * 0.025 * Math.min(1, Math.hypot(P.vel.x, P.vel.z) / 7) * (1 - P.ads) : 0;
    camera.position.set(P.pos.x, P.pos.y + P.eyeH - P.landDip + bob, P.pos.z);
    camera.rotation.set(P.pitch, P.yaw, P.sliding ? -0.04 : 0);
    const tpT = P.state === 'sky' ? clamp(((P.alt || 99) - 5) / 16, 0, 1) : 0;
    P.tpCam = approach(P.tpCam || 0, tpT, dt * (tpT > (P.tpCam || 0) ? 3 : 1.6));
    const k = ease(clamp(P.tpCam || 0, 0, 1));
    if (k > 0.002) {
      camera.getWorldDirection(_v1);
      camera.position.addScaledVector(_v1, -7.5 * k);
      camera.position.y += 3.2 * k;
      _v2.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw)); camera.position.addScaledVector(_v2, 2.6 * k); // a bit to the side: see your trail at an angle
    }
    if (P.mesh) {
      P.mesh.g.visible = k > 0.06;
      if (P.mesh.g.visible) poseChar(P, P.mesh, dt, Math.hypot(P.vel.x, P.vel.z), 0, P.state === 'sky' ? 'sky' : 'alive', false);
    }
  }
  if (process.env.DZT_CAMSIDE && P.state === 'sky') { camera.position.set(P.pos.x + 22, P.pos.y + 6, P.pos.z + 4); camera.lookAt(P.pos.x, P.pos.y + 8, P.pos.z); }
  if (shakeT > 0.001) {
    const t = performance.now() / 1000, a = shakeT * shakeT;
    camera.rotation.x += (Math.sin(t * 61) + Math.sin(t * 37.3) * 0.6) * 0.022 * a;
    camera.rotation.y += (Math.sin(t * 53.7 + 1) + Math.sin(t * 29.1) * 0.6) * 0.022 * a;
    camera.rotation.z += Math.sin(t * 44.9 + 2) * 0.03 * a;
    camera.position.y += Math.sin(t * 71) * 0.06 * a;
    shakeT = Math.max(0, shakeT - dt * 1.5);
  }
  const base = hipVfov();
  const zoom = lerp(1, weaponZoom(curW()), P.ads);
  let target = 2 * Math.atan(Math.tan(base * DEG / 2) / zoom) / DEG;
  if (P.sprinting) target += 3;
  if (P.phaseT > 0) target += 8;
  camera.fov = lerp(camera.fov, target, Math.min(1, dt * 18));
  camera.updateProjectionMatrix();
}

function updateKnocked(dt) {
  P.bleed -= dt;
  if (!P.selfRevUsed && keys.KeyE) {
    P.revT += dt;
    if (P.revT >= 5) {
      P.state = 'alive'; P.selfRevUsed = true; P.hp = 30; P.shield = 0; P.revT = 0;
      toast('ชุบตัวเองสำเร็จ! (ใช้สิทธิ์ของชีวิตนี้แล้ว)', 2.5); sfx.revive();
      netFeed(`${P.name} ชุบตัวเองสำเร็จ`);
    }
  } else P.revT = 0;
  if (P.bleed <= 0) killLocal(P.lastAttacker);
}

function updateMovement(dt) {
  const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
  const fx = -sy, fz = -cy, rx = cy, rz = -sy;
  const ix = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), iz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  let wx = fx * iz + rx * ix, wz = fz * iz + rz * ix;
  const wl = Math.hypot(wx, wz); if (wl > 0) { wx /= wl; wz /= wl; }
  if (P.state === 'knocked' && P.revT > 0) { wx = wz = 0; }
  const crouchHeld = !!(keys.ControlLeft || keys.ControlRight);
  const crouchPressed = !!(pressed.ControlLeft || pressed.ControlRight);
  const hspd = Math.hypot(P.vel.x, P.vel.z);
  const L = P.legend.id;
  const grounded = P.onGround;

  if (P.state === 'sky') {
    // no W: float down slowly in a spread-eagle; hold W: dive the way you look (look down = steeper, faster)
    const fwd = keys.KeyW ? 1 : 0;
    const dive = clamp(-P.pitch / (75 * DEG), 0, 1);
    P.skyK = approach(P.skyK || 0, fwd, dt * 2.2);
    P.skyTilt = approach(P.skyTilt || 0, fwd * (0.3 + 0.7 * dive), dt * 2);
    const gy = world.groundY(P.pos.x, P.pos.z, P.pos.y);
    P.alt = P.pos.y - gy;
    let vt = fwd ? -lerp(18, 52, dive) : -10;
    if (P.alt < 25) vt = Math.max(vt, -14);
    P.vel.y = approach(P.vel.y, vt, (fwd ? 35 : 22) * dt);
    const hMax = fwd ? lerp(24, 10, dive) : 7;
    const tx = wx * hMax, tz = wz * hMax;
    P.vel.x = approach(P.vel.x, tx, 14 * dt); P.vel.z = approach(P.vel.z, tz, 14 * dt);
    P.wasGround = false;
    world.moveBody(P, dt);
    if (P.onGround) {
      P.state = 'alive'; P.spawnProtect = now + 1.5; sfx.land(null, 1, true); P.landDip = 0.25;
      P.vel.x *= 0.3; P.vel.z *= 0.3;
      toast('ลงจอดแล้ว — สู้!', 1.8);
    }
    return;
  }

  // ---- speed
  const w = curW().def;
  let spd = 4.3;
  P.sprinting = false;
  const knocked = P.state === 'knocked';
  if (knocked) spd = 1.4;
  else {
    // Shift only ever turns sprint ON (tap, spam or hold) — releasing W / aiming / shooting / healing stops it
  if (pressed.ShiftLeft || pressed.ShiftRight || keys.ShiftLeft || keys.ShiftRight) P.sprintOn = true;
    if (iz <= 0 || P.ads > 0.3 || now - P.lastFire < 0.1 || P.heal) P.sprintOn = false;
    const wantSprint = (P.sprintOn || settings.autoSprint) && iz > 0 && P.ads < 0.2 && !P.heal && now - P.lastFire > 0.25 && !crouchHeld;
    if (wantSprint) { spd = P.cur === 2 ? 7.4 : 6.9; P.sprinting = true; }
    if (P.ads > 0.3) spd = 2.9;
    if (P.heal) spd = Math.min(spd, 2.6);
    spd *= w.move;
    if (P.stimT > 0) spd *= 1.35;
    if (P.phaseT > 0) spd *= 1.5;
  }
  // ---- slide / crouch
  if (!knocked) {
    if (grounded && !P.sliding && crouchHeld && hspd > 5.4 && (crouchPressed || P.justLanded)) {
      P.sliding = true; sfx.slide();
      if (now >= P.slideReady) { const ns = Math.min(hspd + 3.0, 10.8); P.vel.x *= ns / hspd; P.vel.z *= ns / hspd; P.slideReady = now + 1.6; }
    }
    if (P.sliding && (!crouchHeld || (grounded && hspd < 3.4))) P.sliding = false;
  } else P.sliding = false;
  const wantH = knocked ? 0.85 : (crouchHeld || P.sliding) ? 1.15 : 1.8;
  if (wantH > P.h) { if (world.isFree(P.pos.x, P.pos.y + 0.01, P.pos.z, P.hw, wantH)) P.h = wantH; }
  else P.h = wantH;
  const crouched = P.h < 1.5;
  if (crouched && !P.sliding && !knocked) spd = Math.min(spd, 2.3 * (P.stimT > 0 ? 1.35 : 1));
  P.eyeH = lerp(P.eyeH, P.h - 0.17, Math.min(1, dt * 14));

  // ---- jump
  let jumped = false;
  if (pressed.Space && grounded && !knocked) { P.vel.y = 7.1; P.sliding = false; jumped = true; sfx.jump(); }

  if (grounded && !jumped) {
    if (P.sliding) {
      const ns = Math.max(0, hspd - 3.6 * dt);
      if (hspd > 0) { P.vel.x *= ns / hspd; P.vel.z *= ns / hspd; }
      if (wl > 0) { P.vel.x += wx * 3 * dt; P.vel.z += wz * 3 * dt; }
    } else {
      const tx = wx * spd, tz = wz * spd;
      let a = 55;
      if (hspd > spd + 0.2) a = (wl > 0 && (P.vel.x * wx + P.vel.z * wz) / hspd > 0.3) ? 10 : 30;
      if (wl === 0) a = hspd > spd ? 22 : 45;
      const dx = tx - P.vel.x, dz = tz - P.vel.z, dl = Math.hypot(dx, dz), s = a * dt;
      if (dl <= s) { P.vel.x = tx; P.vel.z = tz; } else { P.vel.x += dx / dl * s; P.vel.z += dz / dl * s; }
    }
  } else if (!P.climbing && !P.grapple && wl > 0) {
    const cur = P.vel.x * wx + P.vel.z * wz;
    const add = 2.6 - cur;
    if (add > 0) { const as = Math.min(add, 40 * dt); P.vel.x += wx * as; P.vel.z += wz * as; }
  }

  // ---- wall climb
  const maxClimb = L === 'vex' ? 1.9 : 1.05;
  if (grounded) { P.climbT = 0; P.climbDone = false; }
  if (!grounded && !P.climbing && !P.climbDone && keys.KeyW && P.wallN && !knocked && !P.grapple) {
    const facing = fx * P.wallN.x + fz * P.wallN.z;
    if (facing < -0.6 && P.vel.y > -4) P.climbing = true;
  }
  if (P.climbing) {
    P.climbT += dt;
    if (!keys.KeyW || P.climbT >= maxClimb) { P.climbing = false; P.climbDone = true; }
    else { P.vel.y = 5.6; if (P.wallN) { P.vel.x = -P.wallN.x * 2; P.vel.z = -P.wallN.z * 2; } }
  }

  // ---- gravity / grapple
  if (!P.climbing) { P.vel.y -= 20 * (P.grapple ? 0.35 : 1) * dt; if (P.vel.y < -60) P.vel.y = -60; }
  if (P.grapple) updateGrapple(dt);

  const vyBefore = P.vel.y;
  P.wasGround = grounded;
  world.moveBody(P, dt);
  P.justLanded = P.onGround && !grounded;
  if (P.justLanded && vyBefore < -7) { P.landDip = Math.min(0.22, -vyBefore * 0.012); sfx.land(); }
  if (P.climbing && !P.wallN) {
    P.climbing = false; P.climbDone = true;
    P.vel.y = Math.max(P.vel.y, 2.5); P.vel.x = fx * 3.2; P.vel.z = fz * 3.2;
  }
  P.landDip = approach(P.landDip, 0, dt * 0.8);
  if (P.onGround) {
    const hsp = Math.hypot(P.vel.x, P.vel.z), ph = Math.floor(P.bobT / Math.PI);
    P.bobT += dt * hsp * 0.9;
    if (Math.floor(P.bobT / Math.PI) !== ph && hsp > 1.5 && !P.sliding && P.state === 'alive') sfx.step(null, P.crouchAmt > 0.5 ? 0.08 : P.sprinting ? 0.3 : 0.2, P.sprinting, P.legend.id);
  }
  // separation from other characters
  for (const c of allCombatants()) {
    if (c === P || c.state === 'dead' || c.state === 'out' || c.state === 'sky') continue;
    const dx = P.pos.x - c.pos.x, dz = P.pos.z - c.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.6 && d > 0.001 && Math.abs(P.pos.y - c.pos.y) < 1.5) { const push = (0.6 - d) * 0.5; const nx = P.pos.x + dx / d * push, nz = P.pos.z + dz / d * push; if (world.isFree(nx - 0, P.pos.y + 0.05, nz, P.hw, P.h - 0.05)) { P.pos.x = nx; P.pos.z = nz; } }
  }
}

function updateGrapple(dt) {
  const g = P.grapple; g.t += dt;
  const ex = P.pos.x, ey = P.pos.y + P.eyeH, ez = P.pos.z;
  const dx = g.p.x - ex, dy = g.p.y - ey, dz = g.p.z - ez, d = Math.hypot(dx, dy, dz);
  if (d < 1.6 || g.t > 1.4 || (pressed.Space && g.t > 0.1) || P.state !== 'alive') {
    if (pressed.Space) P.vel.y += 4;
    P.grapple = null; if (rope) rope.set(null, null, false); return;
  }
  P.vel.x += dx / d * 55 * dt; P.vel.y += dy / d * 55 * dt; P.vel.z += dz / d * 55 * dt;
  const s = P.vel.length(); if (s > 25) P.vel.multiplyScalar(25 / s);
  if (!rope) rope = fx.grappleRope();
  rope.set(new V3(ex + Math.cos(P.yaw) * 0.25, ey - 0.4, ez - Math.sin(P.yaw) * 0.25), g.p, true);
}

// ---------------------------------------------------------------------
// Weapons
// ---------------------------------------------------------------------
function eyePos(out) { return out.set(P.pos.x, P.pos.y + P.eyeH, P.pos.z); }
function camFwd(out) { return out.set(0, 0, -1).applyQuaternion(camera.quaternion); }
function switchWeapon(i) {
  if (i === P.cur) return;
  if (i < 2 && !P.weapons[i]) return;
  const old = curW(); if (old) { old.reloadT = 0; old.model.group.visible = false; }
  P.cur = i; P.swapT = i === 2 ? 0.15 : 0.32; P.heal = null;
  curW().model.group.visible = true;
  sfx.draw();
}
function trySwitch(i) { if (!P.weapons[i]) { toast('ช่อง ' + (i + 1) + ' ว่าง — หาปืนบนพื้นแล้วกด E', 1.2); return; } switchWeapon(i); }
function startReload(w) {
  if (!w || w.def.id === 'fists' || w.reloadT > 0 || w.mag >= w.def.mag) return false;
  if (P.ammo[w.def.ammo] <= 0) { toast('ไม่มี ' + AMMO[w.def.ammo].name, 1); return false; }
  w.reloadT = w.def.reload * (P.legend.id === 'blitz' ? 0.75 : 1);
  w.reloadMax = w.reloadT;
  sfx.reload(w.def.snd);
  return true;
}
function finishReload(w) { const take = Math.min(w.def.mag - w.mag, P.ammo[w.def.ammo]); w.mag += take; P.ammo[w.def.ammo] -= take; }
function updateWeapon(dt) {
  if (P.nadeEquip || P.throwT > 0) { P.ads = approach(P.ads, 0, dt * 8); return; }
  if (pressed.Digit1) trySwitch(0);
  if (pressed.Digit2) trySwitch(1);
  if (pressed.Digit3) switchWeapon(2);
  if (mouse.wheel !== 0) {
    const order = [0, 1, 2].filter((i) => i === 2 || P.weapons[i]);
    const idx = Math.max(0, order.indexOf(P.cur));
    switchWeapon(order[(idx + (mouse.wheel > 0 ? 1 : order.length - 1)) % order.length]); mouse.wheel = 0;
  }
  if (P.swapT > 0) P.swapT -= dt;
  if (P.punchT > 0) P.punchT -= dt;
  if (P.cur === 2) {
    P.ads = approach(P.ads, 0, dt * 8);
    if (mouse.lp && P.phaseT <= 0 && P.swapT <= 0) { if (P.heal) { P.heal = null; toast('ยกเลิกการใช้ไอเทม', 1); } else if (now >= P.nextPunch) punch(); }
    return;
  }
  const w = curW(), d = w.def;
  if (w.reloadT > 0) { w.reloadT -= dt; if (w.reloadT <= 0) { w.reloadT = 0; finishReload(w); } }
  const canAct = P.phaseT <= 0;
  if (pressed.KeyR && canAct && !P.heal) startReload(w);
  const wantAds = mouse.r && canAct && !P.heal && P.swapT <= 0;
  P.ads = approach(P.ads, wantAds ? 1 : 0, dt / d.adsTime);
  const trig = d.auto ? mouse.l : mouse.lp;
  if (trig && canAct) {
    if (P.heal) { if (mouse.lp) { P.heal = null; toast('ยกเลิกการใช้ไอเทม', 1); } }
    else if (w.reloadT <= 0 && P.swapT <= 0 && now >= w.nextShot) {
      if (w.mag > 0) fire(w);
      else if (mouse.lp && !startReload(w)) sfx.dry();
    }
  }
  if (!mouse.l && now - w.lastShot > 0.32) w.shotIdx = 0;
  if (w.mag === 0 && w.reloadT <= 0 && !mouse.l && P.ammo[d.ammo] > 0) startReload(w);
}

const _fd = new V3(), _eye = new V3(), _q = new THREE.Quaternion();
const _v1 = new V3(), _v2 = new V3(), _v3 = new V3();
function currentSpread() {
  const d = curW().def;
  let s = lerp(d.hip, d.ads, P.ads);
  if (P.zip) s *= 3.2;                       // shooting while hanging on a zipline: wild
  else if (!P.onGround) s *= 1.6;
  else if (Math.hypot(P.vel.x, P.vel.z) > 5 && P.ads < 0.5) s *= 1.25;
  return s;
}
function fire(w) {
  const d = w.def;
  w.mag--; w.nextShot = now + 60 / d.rpm; w.lastShot = now; P.lastFire = now;
  eyePos(_eye);
  const spread = currentSpread() * DEG;
  const muzzle = camera.localToWorld(new V3(lerp(0.2, 0, P.ads), lerp(-0.17, -0.07, P.ads), -0.7));
  for (let i = 0; i < d.pellets; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * Math.tan(spread);
    const dir = new V3(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(camera.quaternion);
    bullets.push({ p: _eye.clone(), v: dir.multiplyScalar(d.speed), dmg: d.dmg, head: d.head, life: 0, tail: muzzle.clone(), first: true });
  }
  match.shots += d.pellets;
  const kick = recoilKick(d, w.shotIdx);
  const f = lerp(1, 0.8, P.ads) * (P.crouchAmt > 0.5 ? 0.85 : 1);
  P.pitch += kick[0] * DEG * f;
  P.yaw -= kick[1] * DEG * f;
  w.shotIdx++;
  P.vmKick = Math.min(1.5, P.vmKick + (d.pellets > 1 || weaponZoom(w) > 3 ? 1.2 : 0.45));
  w.model.flash.visible = true; w.model.flash.rotation.z = Math.random() * 3; w.flashT = 0.035;
  sfx.shot(d.snd, 1, null);
  if (mode === 'client') match.tr.push([r2(muzzle.x), r2(muzzle.y), r2(muzzle.z), r2(muzzle.x + _fd.copy(camFwd(_fd)).x * 60), r2(muzzle.y + _fd.y * 60), r2(muzzle.z + _fd.z * 60), d.snd]);
  else if (mode === 'host') { camFwd(_fd); match.tr.push([r2(muzzle.x), r2(muzzle.y), r2(muzzle.z), r2(muzzle.x + _fd.x * 60), r2(muzzle.y + _fd.y * 60), r2(muzzle.z + _fd.z * 60), d.snd, myId]); }
}

// ray vs a character hitbox -> {t, head}
// ---------------- hitboxes: head / torso / limbs ----------------
// Boxes live in the character's local frame (they turn with the body and shrink when crouching).
// Damage: head = weapon head multiplier, torso = x1, arms & legs = x LIMB_MULT
const LIMB_MULT = 0.75;
function _sphereT(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const px = ox - cx, py = oy - cy, pz = oz - cz;
  const b = px * dx + py * dy + pz * dz, cc = px * px + py * py + pz * pz - r * r, disc = b * b - cc;
  if (disc <= 0) return -1;
  const t = -b - Math.sqrt(disc); return t >= 0 ? t : -1;
}
function charRayHit(c, o, dir, maxT) {
  const crouch = c.kind === 'bot' ? (c.crouch || 0) : (c.h ? clamp((1.8 - c.h) / 0.65, 0, 1) : 0);
  const knocked = c.state === 'knocked';
  // ray into local space (inverse yaw)
  const yaw = c.kind === 'local' ? P.yaw : (c.yaw || 0), cs = Math.cos(yaw), sn = Math.sin(yaw);
  const wx = o.x - c.pos.x, wy = o.y - c.pos.y, wz = o.z - c.pos.z;
  const ox = wx * cs - wz * sn, oy = wy, oz = wx * sn + wz * cs;
  const dx = dir.x * cs - dir.z * sn, dy = dir.y, dz = dir.x * sn + dir.z * cs;
  let best = maxT, zone = null;
  const tryBox = (x0, y0, z0, x1, y1, z1, zn) => {
    const r = World.rayAABB(ox, oy, oz, dx, dy, dz, { x: x0, y: y0, z: z0 }, { x: x1, y: y1, z: z1 }, best);
    if (r && r.t < best) { best = r.t; zone = zn; }
  };
  if (knocked) {
    const th = _sphereT(ox, oy, oz, dx, dy, dz, 0, 0.42, -0.75, 0.18); if (th >= 0 && th < best) { best = th; zone = 'head'; }
    tryBox(-0.3, 0, -0.6, 0.3, 0.55, 0.45, 'body');
    tryBox(-0.25, 0, 0.45, 0.25, 0.35, 1.25, 'limb');
  } else {
    const k = crouch;
    const hy = 1.66 - 0.45 * k, tTop = 1.5 - 0.45 * k, hip = 0.92 - 0.42 * k;
    const th = _sphereT(ox, oy, oz, dx, dy, dz, 0, hy, -0.02, 0.17); if (th >= 0 && th < best) { best = th; zone = 'head'; }
    tryBox(-0.22, hip, -0.16, 0.22, tTop, 0.16, 'body');                           // torso
    tryBox(-0.21, 0, -0.2, 0.21, hip, 0.18, 'limb');                               // legs
    // forearms in the rifle stance (the gun itself does not absorb hits)
    tryBox(0.06, hip + 0.25, -0.45, 0.3, hip + 0.48, -0.16, 'limb');                // right forearm to the grip
    tryBox(-0.3, hip + 0.38, -0.6, 0.05, hip + 0.52, -0.16, 'limb');                // left arm to the handguard
    tryBox(0.22, hip + 0.15, -0.16, 0.36, tTop, 0.14, 'limb');                      // right upper arm
    tryBox(-0.36, hip + 0.15, -0.16, -0.22, tTop, 0.14, 'limb');                    // left upper arm
  }
  return zone ? { t: best, head: zone === 'head', limb: zone === 'limb' } : null;
}
function charRayHitOld(c, o, dir, maxT) {
  let crouch = c.kind === 'bot' ? c.crouch : (c.h ? clamp((1.8 - c.h) / 0.65, 0, 1) : 0);
  const knocked = c.state === 'knocked';
  const hy = knocked ? 0.45 : 1.66 - 0.45 * crouch;
  const cx = c.pos.x, cy = c.pos.y + hy, cz = c.pos.z;
  let best = maxT, head = false;
  // head sphere
  const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
  const b = ox * dir.x + oy * dir.y + oz * dir.z, cc = ox * ox + oy * oy + oz * oz - 0.2 * 0.2;
  const disc = b * b - cc;
  if (disc > 0) { const t = -b - Math.sqrt(disc); if (t >= 0 && t < best) { best = t; head = true; } }
  const top = knocked ? 0.6 : 1.5 - 0.45 * crouch;
  const mn = knocked ? { x: cx - 0.45, y: c.pos.y, z: cz - 0.45 } : { x: cx - 0.3, y: c.pos.y, z: cz - 0.3 };
  const mx = knocked ? { x: cx + 0.45, y: c.pos.y + top, z: cz + 0.45 } : { x: cx + 0.3, y: c.pos.y + top, z: cz + 0.3 };
  const r = World.rayAABB(o.x, o.y, o.z, dir.x, dir.y, dir.z, mn, mx, best);
  if (r && r.t < best) { best = r.t; head = false; }
  return best < maxT ? { t: best, head } : null;
}

function updateBullets(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.v.y -= 12 * dt;
    const len = b.v.length() * dt;
    const dir = _v1.copy(b.v).normalize();
    const wh = world.raycast(b.p, dir, len);
    let best = wh ? wh.t : len, hitC = null, head = false, limb = false;
    for (const c of allCombatants()) {
      if (c === P || (c.state !== 'alive' && c.state !== 'knocked')) continue;
      if (c.kind === 'human' && c.phase) continue;
      const dx = c.pos.x - b.p.x, dz = c.pos.z - b.p.z;
      if (dx * dx + dz * dz > (len + 3) * (len + 3)) continue;
      const r = charRayHit(c, b.p, dir, best);
      if (r) { best = r.t; hitC = c; head = r.head; limb = r.limb; }
    }
    // dome blocks
    for (const dm of ab.domes) {
      const a = b.p.distanceTo(dm.pos) < dm.r, e = _v2.copy(b.p).addScaledVector(dir, best).distanceTo(dm.pos) < dm.r;
      if (a !== e) { const end = _v2.clone(); spawnTracer(b.tail, end, 0xfff0a0, 0.04); spawnPuff(end, 0x80c0ff, 0.15); if (dm.fxo) dm.fxo.hit(); sfx.domeHit(end); bullets.splice(i, 1); hitC = 'x'; break; }
    }
    if (hitC === 'x') continue;
    const end = _v2.copy(b.p).addScaledVector(dir, best);
    spawnTracer(b.tail, end, 0xfff0a0, 0.04, 0.02);
    b.tail.copy(end);
    if (hitC) {
      playerHit(hitC, b.dmg, head, b.head, end, limb);
      bullets.splice(i, 1);
    } else if (wh) {
      spawnPuff(end, 0xbbbbbb, 0.07, 0.25);
      if ((updateBullets.n = (updateBullets.n || 0) + 1) % 2 === 0) sfx.impact(end, false);
      bullets.splice(i, 1);
    } else {
      b.p.copy(end); b.life += dt;
      if (b.life > 2.5) bullets.splice(i, 1);
    }
  }
}

// local player's bullet hits a character
function playerHit(c, base, head, mult, point, limb = false) {
  const dmg = base * (head ? mult : limb ? LIMB_MULT : 1);
  match.hits++; if (head) match.heads++;
  // predicted damage number color
  let shown = dmg, col = '#ffffff';
  if (c.state === 'alive' && c.shield > 0) col = SHIELD_COLORS[c.shieldMax] || '#b05cff';
  if (c.state === 'knocked') col = '#ff7070';
  if (limb && col === '#ffffff') col = '#b8c2cc';
  dmgNumber(point, shown, col, head);
  hitMarker(head, false);
  sfx.hit(head);
  match.dmg += dmg;
  addEvo(P, dmg);
  const wn = P.cur === 2 ? 'หมัด' : curW().def.name;
  if (mode === 'client') { net.send({ t: 'hit', tk: c.kind === 'bot' ? 'b' : 'h', ti: c.id, dmg, head, w: wn }); return; }
  applyDamage(c, dmg, head, labelOf(P), P.pos, wn);
}

// authoritative damage (host/solo). attacker = label
function applyDamage(c, dmg, head, attacker, fromPos, w) {
  if (w === PUNCH_W && c.kind === 'bot' && fromPos && attacker !== labelOf(P)) meleeShove(c, fromPos);
  { const a = findByLabel(attacker); if (a && a !== c && a.kind === 'bot') addEvo(a, dmg); }
  if (c.kind === 'local') { damageLocal(dmg, fromPos, attacker, w, head); return; }
  if (c.kind === 'human') { const a = findByLabel(attacker); net.send({ t: 'dmg', to: c.id, amt: dmg, fx: r2(fromPos.x), fy: r2(fromPos.y), fz: r2(fromPos.z), by: attacker, w, hd: head ? 1 : 0, ah: a && a.kind === 'bot' ? [Math.round(Math.max(0, a.hp)), Math.round(a.shield), a.shieldMax] : undefined }); return; }
  // bot
  if (c.state !== 'alive' && c.state !== 'knocked') return;
  if (c.phaseT > 0) return;
  c.lastHitT = now; c.lastAttacker = attacker;
  const atk = findByLabel(attacker);
  if (atk && atk !== c && isTargetable(atk) && (!c.target || Math.random() < 0.7)) { c.target = atk; c.seenT = Math.max(c.seenT, 0.1); }
  if (c.state === 'knocked') {
    c.knockHP -= dmg;
    if (c.knockHP <= 0) killBot(c, attacker);
    return;
  }
  const s = Math.min(c.shield, dmg); c.shield -= s;
  if (s > 0 && c.shield <= 0 && attacker === labelOf(P)) sfx.shieldBreak();
  c.hp -= dmg - s;
  if (c.hp <= 0) knockBot(c, attacker);
}

function credit(attacker, kind) {
  if (!attacker || attacker[0] !== 'h') return;
  const id = +attacker.slice(1);
  if (id === myId) creditLocal(kind);
  else if (net) net.send({ t: 'credit', to: id, kind });
}
function creditLocal(kind) {
  if (!match) return;
  if (kind === 'knock') { match.knocks++; hitMarker(false, true); toast('KNOCKED!', 0.8, 'knock'); }
  else { match.kills++; P.ult = Math.min(100, P.ult + 8); sfx.kill(); toast('ELIMINATED', 1.0, 'kill'); hitMarker(false, true); }
}

function knockBot(b, attacker) {
  b.state = 'knocked'; b.hp = 0; b.shield = 0; b.knockHP = 100;
  b.revT = 0; b.bleed = b.selfRevUsed ? 25 : 60;
  b.reviveDelay = rand(0.6, 1.8);
  sfx.botDown(b.pos);
  addFeed(`${nameOfLabel(attacker)} 🔻 ${b.name}`, attacker === labelOf(P) ? 'me' : '');
  credit(attacker, 'knock');
}
function killBot(b, attacker) {
  b.lives--;
  b.state = b.lives > 0 ? 'dead' : 'out';
  b.respawnT = 4;
  b.mesh.g.visible = false; b.mesh.bar.visible = false;
  spawnDeathDrop(b.pos.clone(), b.color, botContents(b), b.name, b.yaw);
  sfx.botDown(b.pos);
  addFeed(`${nameOfLabel(attacker)} ☠ ${b.name}${b.lives > 0 ? ` (เหลือ ${b.lives} ชีวิต)` : ' — ตกรอบ'}`, attacker === labelOf(P) ? 'me' : '');
  credit(attacker, 'kill');
}

// ---------------------------------------------------------------------
// Local player damage / knock / death
// ---------------------------------------------------------------------
const lastBotHP = new Map(); // client: attacker bot hp/shield as reported by host
function logDamage(by, amt, w, head, from) {
  if (!P.dmgLog) P.dmgLog = new Map();
  const k = by || '?';
  const e = P.dmgLog.get(k) || { dmg: 0, hits: 0, heads: 0, w: null };
  e.dmg += amt; e.hits++; if (head) e.heads++; if (w) e.w = w; if (from) e.dist = from.distanceTo(P.pos);
  P.dmgLog.set(k, e);
}
function damageLocal(amt, from, by, w, head) {
  if (!P || (P.state !== 'alive' && P.state !== 'knocked')) return;
  if (P.phaseT > 0 || now < P.spawnProtect) return;
  if (P.legend.id === 'bastion') amt *= 0.9;
  P.lastAttacker = by;
  logDamage(by, amt, w, head, from);
  if (P.state === 'knocked') {
    P.knockHP -= amt;
    if (P.knockHP <= 0) { killLocal(by); }
  } else {
    const s = Math.min(P.shield, amt); P.shield -= s;
    if (s > 0 && P.shield <= 0) sfx.shieldBreak();
    P.hp -= amt - s;
    if (P.hp <= 0) knockLocal(by);
  }
  if (from) damageIndicator(from, amt);
  if (w === PUNCH_W) {                                          // got punched: screen jolt + light shove
    shakeT = Math.min(1.25, shakeT + 0.55);
    P.pitch += (1.5 + Math.random()) * DEG; P.yaw += (Math.random() - 0.5) * 4 * DEG;
    if (from) meleeShove(P, from);
    if (P.zip) P.zip = null;
  }
  P.dmgFlash = 0.25;
  sfx.hurt();
}
function knockLocal(by) {
  P.hp = 0; P.shield = 0; P.state = 'knocked'; P.knockHP = 100;
  P.bleed = P.selfRevUsed ? 25 : 60; P.revT = 0;
  P.heal = null; P.sliding = false; P.grapple = null; P.climbing = false;
  for (const w of P.weapons) if (w) w.reloadT = 0;
  sfx.knock();
  netFeed(`${nameOfLabel(by)} 🔻 ${P.name}`);
  if (by && by[0] === 'h') credit(by, 'knock');
  toast(P.selfRevUsed ? 'ถูกล้ม! ใช้สิทธิ์ชุบตัวไปแล้ว' : 'ถูกล้ม! กด E ค้าง 5 วิ เพื่อชุบตัวเอง', 2.5, 'bad');
}
function killLocal(by) {
  if (P.state === 'dead' || P.state === 'out') return;
  P.lives--;
  P.deathPos.copy(P.pos);
  buildDeathCard(by);
  const keptGuns = P.weapons.map((w) => (w ? { id: w.def.id, optic: w.optic } : null));
  spawnDeathDrop(P.pos.clone(), hexOf(P.legend.color), playerContents().filter((e) => e[0] !== 'gun'), P.name, P.yaw);
  if (P.bagOpen) closeBag();
  resetLife();
  P.keptGuns = keptGuns;
  P.state = P.lives > 0 ? 'dead' : 'out';
  P.respawnT = 4;
  P.grapple = null; P.heal = null;
  sfx.death();
  netFeed(`${nameOfLabel(by)} ☠ ${P.name}${P.lives > 0 ? ` (เหลือ ${P.lives} ชีวิต)` : ' — ตกรอบ'}`);
  if (by && by[0] === 'h') credit(by, 'kill');
  if (P.lives <= 0) {
    P.placement = aliveCount() + 1;
    setTimeout(() => { if (match && !match.over) endMatch(false, null, mode === 'solo'); }, 2500);
  }
}

// ---------------------------------------------------------------------
// Healing
// ---------------------------------------------------------------------
function startHeal(id) {
  const it = ITEMS[id];
  if (P.heal || P.inv[id] <= 0) { if (P.inv[id] <= 0) toast(`ไม่มี ${it.name}`, 1); return; }
  if (it.hp && P.hp >= 100) { toast('HP เต็มแล้ว', 1); return; }
  if (it.sh && P.shieldMax <= 0) { toast('ยังไม่มีเกราะ — หา Armor บนพื้นก่อน', 1.2); return; }
  if (it.sh && P.shield >= P.shieldMax) { toast('ชิลด์เต็มแล้ว', 1); return; }
  if (P.nadeEquip) unequipNade();
  P.heal = { id, t: 0, dur: it.dur * (P.legend.id === 'mend' ? 0.7 : 1) }; sfx.healStart(id);
  curW().reloadT = 0;
}
function updateHeal(dt) {
  if (!P.heal) return;
  P.heal.t += dt;
  if (P.heal.t >= P.heal.dur) {
    const it = ITEMS[P.heal.id];
    P.inv[P.heal.id]--;
    if (it.hp) P.hp = Math.min(100, P.hp + it.hp);
    if (it.sh) P.shield = Math.min(P.shieldMax, P.shield + it.sh);
    sfx.heal();
    P.heal = null;
  }
}

// ---------------------------------------------------------------------
// Loot boxes
// ---------------------------------------------------------------------
function randomLoot(big) {
  if (big) return { syringe: 4, medkit: 2, cell: 4, battery: 2 };
  return { syringe: randi(0, 2), medkit: randi(0, 1), cell: randi(1, 3), battery: randi(0, 1) };
}
function spawnLootBox(pos, color, withLoot, big = false) {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.25) });
  const m = new THREE.Mesh(G.dbox, mat); m.position.y = 0.275; m.castShadow = true;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(G.dbox), new THREE.LineBasicMaterial({ color: withLoot ? 0xffd040 : 0x888888 }));
  edges.position.y = 0.275;
  g.add(m, edges);
  const y = world.groundY(pos.x, pos.z, pos.y + 1);
  g.position.set(pos.x, y, pos.z);
  scene.add(g);
  const box = { mesh: g, pos: g.position, loot: withLoot ? randomLoot(big) : null, looted: !withLoot, until: now + 120, edges };
  lootBoxes.push(box);
  return box;
}
function nearestBox() {
  let best = null, bd = 2.6;
  for (const b of lootBoxes) {
    if (b.looted || b.falling) continue;
    const d = Math.hypot(b.pos.x - P.pos.x, b.pos.z - P.pos.z);
    if (d < bd && Math.abs(b.pos.y - P.pos.y) < 1.8) { bd = d; best = b; }
  }
  return best;
}
function tryLoot() {
  const b = nearestBox(); if (!b) return;
  const got = [];
  for (const k in b.loot) {
    const n = Math.min(b.loot[k], ITEMS[k].max - P.inv[k]);
    if (n > 0) { P.inv[k] += n; b.loot[k] -= n; got.push(`+${n} ${ITEMS[k].name}`); }
  }
  if (!got.length) { toast('ช่องเก็บเต็ม', 1); return; }
  if (Object.values(b.loot).every((v) => v <= 0)) { b.looted = true; b.edges.material.color.setHex(0x666666); }
  toast(got.join('  '), 1.6, 'loot'); sfx.loot();
}
function updateLootBoxes(dt) {
  for (let i = lootBoxes.length - 1; i >= 0; i--) {
    const b = lootBoxes[i];
    if (b.falling) {
      b.pos.y -= 25 * dt;
      if (b.pos.y <= b.groundY) { b.pos.y = b.groundY; b.falling = false; spawnPuff(b.pos.clone(), 0xcccccc, 1, 0.5); sfx.land(b.pos, 1); if (b.dropLoot) { sfx.thud(b.pos); fx.ring(b.pos, SkillFx.COLORS.mend, 0.5, 5, 0.6, 0.05); fx.sparks(b.pos.clone().add(new V3(0, 0.3, 0)), SkillFx.COLORS.mend, 24, 7, 0.7); } if (b.dropLoot) { scatterItems(b.pos.clone(), b.dropLoot); b.dropLoot = null; } }
    }
    if (now > b.until) { scene.remove(b.mesh); lootBoxes.splice(i, 1); }
  }
}

// ---------------- Evo armor ----------------
const EVO = [{ max: 50, need: 150, name: 'ขาว' }, { max: 75, need: 300, name: 'ฟ้า' }, { max: 100, need: Infinity, name: 'ม่วง' }];
function resetEvo(c) { c.evoLvl = 0; c.evo = 0; c.shieldMax = EVO[0].max; c.shield = EVO[0].max; }
function addEvo(c, dmg) {
  if (!c || c.evoLvl === undefined || c.evoLvl >= EVO.length - 1) return;
  if (c.state !== 'alive' && c.state !== 'knocked') return;
  c.evo += dmg;
  while (c.evoLvl < EVO.length - 1 && c.evo >= EVO[c.evoLvl].need) {
    c.evo -= EVO[c.evoLvl].need; c.evoLvl++;
    c.shieldMax = EVO[c.evoLvl].max; c.shield = c.shieldMax;
    if (c === P) { toast('เกราะอัปเกรด → ' + EVO[c.evoLvl].name + ' (' + (c.shieldMax / 25) + ' ขีด) ชิลด์เต็ม!', 2, 'loot'); sfx.ult(); flashScreen(SHIELD_COLORS[c.shieldMax]); }
  }
  if (c.evoLvl >= EVO.length - 1) c.evo = 0;
}

// =====================================================================
// Fists / floor loot / backpack
// =====================================================================
const FISTS = { id: 'fists', name: 'Fists', cls: 'Melee', zoom: 1, adsTime: 0.15, move: 1.08, hip: 0, ads: 0, mag: 0, ammo: null };
function makeFists() {
  const g = new THREE.Group();
  const left = new THREE.Group(); left.position.set(-0.15, -0.17, -0.36);
  const right = new THREE.Group(); right.position.set(0.15, -0.17, -0.36);
  const hl = Robots.makeFPHand(-1, 3.0, 2.2), hr = Robots.makeFPHand(1, 3.0, 2.2);
  hl.g.scale.setScalar(1.3); hr.g.scale.setScalar(1.3);
  Robots.orientHand(hl.g, [-0.35, -0.45, 0.8], [0.3, 1, 0]); Robots.orientHand(hr.g, [0.35, -0.45, 0.8], [-0.3, 1, 0]);
  left.add(hl.g); right.add(hr.g);
  g.add(left, right); g.visible = false; vmScene.add(g);
  return { def: FISTS, mag: 0, reloadT: 0, shotIdx: 0, lastShot: -9, nextShot: 0, model: { group: g, flash: new THREE.Object3D(), left, right, hands: [hr, hl] } };
}
function curW() { return P.cur === 2 ? P.fists : P.weapons[P.cur]; }
// melee impact: a light shove away from the puncher (+ a small hop), the target's own movement damps it out
const PUNCH_W = 'หมัด';
function meleeShove(c, fromPos, power = 1) {
  if (!c || !fromPos || !c.vel) return;
  let dx = c.pos.x - fromPos.x, dz = c.pos.z - fromPos.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  const k = (c.state === 'knocked' ? 0.5 : 1) * power;
  c.vel.x += dx * 4.2 * k; c.vel.z += dz * 4.2 * k;
  if (c.state !== 'knocked') { c.vel.y = Math.max(c.vel.y, 1.8 * k); c.onGround = false; }
}
function punch() {
  P.nextPunch = now + 0.5; P.punchT = 0.3; P.punchSide = !P.punchSide; P.lastFire = now;
  eyePos(_eye); camFwd(_fd);
  let best = null, bt = 2.3;
  for (const c of allCombatants()) { if (c === P || (c.state !== 'alive' && c.state !== 'knocked')) continue; const r = charRayHit(c, _eye, _fd, bt); if (r) { bt = r.t; best = c; } }
  if (!best) for (const c of allCombatants()) {
    if (c === P || (c.state !== 'alive' && c.state !== 'knocked')) continue;
    const to = chestOf(c, new V3()).sub(_eye); const dd = to.length();
    if (dd < 2.3 && to.normalize().dot(_fd) > 0.8) { best = c; break; }
  }
  sfx.punch();
  if (best) {
    match.shots++; playerHit(best, 30, false, 1, chestOf(best, new V3()));
    shakeT = Math.min(1.25, shakeT + 0.28); P.pitch += 0.6 * DEG; P.yaw += (P.punchSide ? -0.5 : 0.5) * DEG;   // the jolt of connecting
    if (mode !== 'client' && best.kind === 'bot') meleeShove(best, P.pos);                                   // client: host applies it
  }
}
function smartHealPick() {
  const shMiss = P.shieldMax - P.shield, hpMiss = 100 - P.hp;
  if (shMiss > 0 && (P.inv.cell > 0 || P.inv.battery > 0)) return ((shMiss > 50 && P.inv.battery > 0) || P.inv.cell <= 0) ? 'battery' : 'cell';
  if (hpMiss > 0 && (P.inv.syringe > 0 || P.inv.medkit > 0)) return ((hpMiss > 50 && P.inv.medkit > 0) || P.inv.syringe <= 0) ? 'medkit' : 'syringe';
  return null;
}
function smartHeal() {
  const shMiss = P.shieldMax - P.shield, hpMiss = 100 - P.hp;
  let id = null;
  if (shMiss > 0 && (P.inv.cell > 0 || P.inv.battery > 0)) id = ((shMiss > 50 && P.inv.battery > 0) || P.inv.cell <= 0) ? 'battery' : 'cell';
  else if (hpMiss > 0 && (P.inv.syringe > 0 || P.inv.medkit > 0)) id = ((hpMiss > 50 && P.inv.medkit > 0) || P.inv.syringe <= 0) ? 'medkit' : 'syringe';
  if (!id) { toast(shMiss <= 0 && hpMiss <= 0 ? 'เลือดและชิลด์เต็มแล้ว' : 'ไม่มีไอเทมฮีลที่ใช้ได้', 1.2); return; }
  startHeal(id);
}

// ---------------- grenades ----------------
const NADES = {
  frag: { name: 'Frag Grenade', key: 'G', color: '#ff6a3a', max: 3, fuse: 2.6 },
  smoke: { name: 'Smoke Grenade', key: 'G', color: '#c3ccd4', max: 2, fuse: 1.4 },
};
const IG = {
  nade: new THREE.CylinderGeometry(0.11, 0.13, 0.22, 10),
  gun: new THREE.BoxGeometry(0.14, 0.18, 0.85), ammo: new THREE.BoxGeometry(0.32, 0.2, 0.26),
  heal: new THREE.BoxGeometry(0.26, 0.26, 0.26), armor: new THREE.BoxGeometry(0.5, 0.6, 0.22),
  ring: new THREE.RingGeometry(0.42, 0.55, 24).rotateX(-Math.PI / 2),
};
const imats = new Map();
function imat(color, basic) {
  const k = color + (basic ? 'b' : '');
  if (!imats.has(k)) imats.set(k, basic
    ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false })
    : new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.35) }));
  return imats.get(k);
}
let floorItems = [];
const floorById = new Map();
let dropSeq = 0;
function addFloorItem(kind, key, n, x, y, z, mag, id) {
  if (id === undefined) id = 'd' + myId + '_' + (dropSeq++);
  let col, ringCol;
  if (kind === 'gun') { col = ringCol = AMMO[WEAPONS[key].ammo].color; }
  else if (kind === 'ammo') col = ringCol = AMMO[key].color;
  else if (kind === 'heal') col = ringCol = ITEMS[key].color;
  else if (kind === 'nade') col = ringCol = NADES[key].color;
  else if (kind === 'optic') col = ringCol = OPTICS[key].color;
  else col = ringCol = SHIELD_COLORS[key];
  const g = new THREE.Group();
  const body = kind === 'gun' ? new THREE.Mesh(floorGunGeo(key), imat(new THREE.Color(col).getHex())) : kind === 'optic' ? new THREE.Mesh(floorOpticGeo(key), imat(new THREE.Color(col).getHex())) : Items.itemMesh(kind, key);
  const baseY = kind === 'gun' ? 0.35 : kind === 'optic' ? 0.3 : 0.16;
  body.position.y = baseY;
  const ring = new THREE.Mesh(IG.ring, imat(new THREE.Color(ringCol).getHex(), true)); ring.position.y = 0.03;
  g.add(body, ring); g.position.set(x, y, z); scene.add(g);
  const it = { id, kind, key, n, mag, pos: g.position, mesh: g, body, baseY, ph: Math.random() * 6 };
  floorItems.push(it); floorById.set(id, it);
  return it;
}
function removeFloorItem(id) {
  const it = floorById.get(id); if (!it) return;
  scene.remove(it.mesh); floorById.delete(id);
  const i = floorItems.indexOf(it); if (i >= 0) floorItems.splice(i, 1);
}
function takeFloorItem(id) {
  removeFloorItem(id);
  if (net) net.send({ t: 'pk', id });
}
// drop something in front of you (fanned out a little) and tell everyone else
function dropFloor(kind, key, n, mag) {
  camFwd(_fd); const a = rand(-0.6, 0.6), ca = Math.cos(a), sa = Math.sin(a);
  const x = P.pos.x + (_fd.x * ca - _fd.z * sa) * 1.1, z = P.pos.z + (_fd.z * ca + _fd.x * sa) * 1.1;
  const y = world.groundY(x, z, P.pos.y + 1) + 0.02;
  const it = addFloorItem(kind, key, n, x, y, z, mag);
  if (net) net.send({ t: 'fd', k: kind, key, n, mag, p: [r2(x), r2(y), r2(z)], id: it.id });
  return it;
}
function clearFloorItems() { for (const it of floorItems) scene.remove(it.mesh); floorItems = []; floorById.clear(); }
function generateFloorLoot(seed) {
  clearFloorItems();
  const R = World.mulberry32(seed);
  const spots = world.lootSpots.slice();
  for (let i = 0; i < 300; i++) { const s = world.spawns[Math.floor(R() * world.spawns.length)]; spots.push([s.x, 0.02, s.z]); }
  const guns = ['vanguard', 'vanguard', 'hornet', 'hornet', 'breaker', 'breaker', 'ranger', 'titan', 'pike', 'pike', 'kestrel'];
  const ammoKeys = Object.keys(AMMO);
  let id = 1;
  for (const s of spots) {
    const r = R();
    if (r < 0.3) {
      const g = guns[Math.floor(R() * guns.length)], a = WEAPONS[g].ammo;
      addFloorItem('gun', g, 1, s[0], s[1], s[2], WEAPONS[g].mag, id++);
      addFloorItem('ammo', a, AMMO[a].pickup, s[0] + 0.7, s[1], s[2] + 0.3, undefined, id++);
    } else if (r < 0.58) {
      const a = ammoKeys[Math.floor(R() * ammoKeys.length)];
      addFloorItem('ammo', a, AMMO[a].pickup, s[0], s[1], s[2], undefined, id++);
    } else if (r < 0.66) {
      const q = R(), ok = q < 0.38 ? 'reddot' : q < 0.68 ? '2x' : q < 0.9 ? '4x' : '8x';
      addFloorItem('optic', ok, 1, s[0], s[1], s[2], undefined, id++);
    } else if (r < 0.86) {
      const hk = ['syringe', 'syringe', 'cell', 'cell', 'medkit', 'battery'][Math.floor(R() * 6)];
      addFloorItem('heal', hk, (hk === 'syringe' || hk === 'cell') ? 2 : 1, s[0], s[1], s[2], undefined, id++);
    } else if (r < 0.93) {
      const sk = R() < 0.65 ? 'cell' : 'battery';
      addFloorItem('heal', sk, sk === 'cell' ? 2 : 1, s[0], s[1], s[2], undefined, id++);
    } else {
      const nk = R() < 0.65 ? 'frag' : 'smoke';
      addFloorItem('nade', nk, nk === 'frag' ? 2 : 1, s[0], s[1], s[2], undefined, id++);
    }
  }
}
function updateFloorItems(dt) {
  const cx = camera.position.x, cz = camera.position.z;
  for (const it of floorItems) {
    const dx = it.pos.x - cx, dz = it.pos.z - cz;
    const vis = dx * dx + dz * dz < 4900;
    it.mesh.visible = vis;
    if (vis) { it.body.rotation.y += dt * 1.2; it.body.position.y = it.baseY + Math.sin(now * 2 + it.ph) * 0.05; }
  }
}
function itemLabel(it) {
  if (it.kind === 'gun') return WEAPONS[it.key].name + ' (' + WEAPONS[it.key].cls + ')';
  if (it.kind === 'ammo') return AMMO[it.key].name + ' ×' + it.n;
  if (it.kind === 'heal') return ITEMS[it.key].name + ' ×' + it.n;
  if (it.kind === 'nade') return NADES[it.key].name + ' ×' + it.n + '  (G = ถือ · ค้าง G = เลือก)';
  if (it.kind === 'optic') return OPTICS[it.key].name + (OPTICS[it.key].only ? '  (สไนเปอร์เท่านั้น)' : '');
  return ARMOR_NAMES[it.key];
}
// ---------------- ziplines: building lifts + jump towers ----------------
// E at the bottom rides up (lift: onto the roof, tower: launched into the sky). E on a roof by a lift rides down.
// While riding: you can look and shoot (very inaccurate); Space = jump off from that height, Ctrl = let go and drop.
function zipNear() {
  if (!world.ziplines || !P || P.state !== 'alive' || P.zip) return null;
  let best = null, bd = 2.4;
  for (const L of world.ziplines) {
    const db = Math.hypot(P.pos.x - L.a[0], P.pos.z - L.a[2]);
    if (db < bd && Math.abs(P.pos.y - L.a[1]) < 2.2) { bd = db; best = { L, up: true }; }
    if (L.kind === 'lift') { const de = Math.hypot(P.pos.x - L.exit[0], P.pos.z - L.exit[2]); if (de < bd && Math.abs(P.pos.y - L.exit[1]) < 1.5) { bd = de; best = { L, up: false }; } }
  }
  return best;
}
function startZip(z) {
  const L = z.L;
  P.zip = { L, u: z.up ? 0 : 1, dir: z.up ? 1 : -1, speed: L.kind === 'tower' ? 24 : 9, len: L.b[1] - L.a[1] };
  P.vel.set(0, 0, 0); P.sliding = false; P.heal = null; P.inspectT = 0;
  sfx.grapple();
}
function updateZip(dt) {
  const z = P.zip, L = z.L;
  const cableY = L.a[1] + (L.b[1] - L.a[1]) * clamp(z.u, 0, 1);
  if (pressed.Space) {                         // jump off from where you are (with a hop)
    P.zip = null; P.vel.set(-Math.sin(P.yaw) * 4, 6.5, -Math.cos(P.yaw) * 4); sfx.jump(); return;
  }
  if (pressed.ControlLeft || pressed.ControlRight) {   // let go: just drop, no hop
    P.zip = null; P.vel.set(-Math.sin(P.yaw) * 1.2, -1, -Math.cos(P.yaw) * 1.2); return;
  }
  z.u += z.dir * z.speed * dt / z.len;
  P.pos.set(L.a[0], Math.max(L.a[1] + 0.05, cableY - 2.0), L.a[2]);
  P.vel.set(0, 0, 0); P.onGround = false;
  if (z.dir > 0 && z.u >= 1) {
    P.zip = null;
    if (L.kind === 'tower') {                  // launch: up into the air, then normal skydive / glide controls
      P.pos.set(L.exit[0], L.exit[1], L.exit[2]);
      P.state = 'sky'; P.vel.set(-Math.sin(P.yaw) * 6, 46, -Math.cos(P.yaw) * 6); P.skyK = 0;
      sfx.padLaunch(); boomShake(P.pos, 0.35); toast('ดีดตัว! กด W พุ่งไปทางที่มอง · ไม่กด = ลอยร่อนช้าๆ', 3);
    } else { P.pos.set(L.exit[0], L.exit[1], L.exit[2]); P.vel.set(0, 0, 0); sfx.land(null, 0.6); }
  } else if (z.dir < 0 && z.u <= 0) { P.zip = null; P.pos.set(L.a[0], L.a[1] + 0.05, L.a[2]); sfx.land(null, 0.6); }
}
function nearestFloorItem() {
  eyePos(_eye); camFwd(_fd);
  let best = null, bs = 1e9;
  for (const it of floorItems) {
    const dx = it.pos.x - P.pos.x, dz = it.pos.z - P.pos.z, dy = it.pos.y - P.pos.y;
    if (Math.abs(dy) > 1.6) continue;
    const d = Math.hypot(dx, dz); if (d > 2.4) continue;
    const tx = it.pos.x - _eye.x, ty = it.pos.y + 0.35 - _eye.y, tz = it.pos.z - _eye.z, tl = Math.hypot(tx, ty, tz) || 1;
    const s = d - (tx * _fd.x + ty * _fd.y + tz * _fd.z) / tl * 2;
    if (s < bs) { bs = s; best = it; }
  }
  return best;
}
function nearestFloorTo(pos, r) {
  let best = null, bd = r;
  for (const it of floorItems) {
    const d = Math.hypot(it.pos.x - pos.x, it.pos.z - pos.z);
    if (d < bd && Math.abs(it.pos.y - pos.y) < 1.5) { bd = d; best = it; }
  }
  return best;
}
function tryPickup() {
  const it = nearestFloorItem(); if (!it) return;
  if (it.kind === 'gun') {
    const slot = !P.weapons[0] ? 0 : !P.weapons[1] ? 1 : (P.cur === 2 ? 0 : P.cur);
    if (P.weapons[slot]) dropWeapon(slot);
    const w = makeWeapon(it.key); w.mag = it.mag !== undefined ? it.mag : w.def.mag;
    P.weapons[slot] = w;
    takeFloorItem(it.id);
    autoOptic(w);
    switchWeapon(slot);
    toast('เก็บ ' + w.def.name + '  [ช่อง ' + (slot + 1) + ']', 1.2, 'loot');
  } else if (it.kind === 'ammo' || it.kind === 'heal') {
    const isAmmo = it.kind === 'ammo';
    const have = isAmmo ? P.ammo[it.key] : P.inv[it.key];
    const room = (isAmmo ? AMMO[it.key].cap : ITEMS[it.key].max) - have;
    if (room <= 0) { toast(isAmmo ? 'กระสุนเต็มกระเป๋า' : 'ช่องเก็บเต็ม', 1); return; }
    const take = Math.min(room, it.n);
    if (isAmmo) P.ammo[it.key] += take; else P.inv[it.key] += take;
    it.n -= take;
    toast('+' + take + ' ' + (isAmmo ? AMMO[it.key].name : ITEMS[it.key].name), 1, 'loot');
    if (it.n <= 0) takeFloorItem(it.id);
  } else if (it.kind === 'nade') {
    const room = NADES[it.key].max - P.nades[it.key];
    if (room <= 0) { toast(NADES[it.key].name + ' เต็มแล้ว', 1); return; }
    const take = Math.min(room, it.n);
    P.nades[it.key] += take; it.n -= take;
    toast('+' + take + ' ' + NADES[it.key].name + '  (G = หยิบ · กดค้าง G = เลือกชนิด)', 1.6, 'loot');
    if (it.n <= 0) takeFloorItem(it.id);
  } else if (it.kind === 'optic') {
    const key = it.key, order = P.cur < 2 ? [P.cur, 1 - P.cur] : [0, 1];
    const slot = order.find((i) => P.weapons[i] && !P.weapons[i].optic && opticAllowed(P.weapons[i].def.id, key));
    if (slot !== undefined) { setOptic(P.weapons[slot], key); toast('ติด ' + OPTICS[key].name + ' บน ' + P.weapons[slot].def.name, 1.4, 'loot'); }
    else if ((P.optics || (P.optics = [])).length < OPT_MAX) { P.optics.push(key); toast('เก็บ ' + OPTICS[key].name + ' — Tab แล้วลากใส่ปืน', 1.6, 'loot'); }
    else { toast('ช่องของแต่งปืนเต็ม (' + OPT_MAX + ')', 1.2); return; }
    takeFloorItem(it.id);
  } else if (it.kind === 'armor') {
    if (it.key < P.shieldMax || (it.key === P.shieldMax && P.shield >= P.shieldMax)) { toast('เกราะที่ใส่อยู่ดีกว่าหรือเท่ากัน', 1); return; }
    const old = P.shieldMax;
    takeFloorItem(it.id);
    if (old > 0) dropFloor('armor', old, 1);
    P.shieldMax = it.key; P.shield = it.key;
    toast('ใส่ ' + ARMOR_NAMES[it.key], 1.2, 'loot');
  }
  if (it.kind !== 'gun') sfx.pickup(it.kind === 'ammo' ? 'ammo' : 'item');
}
function dropWeapon(slot) {
  const w = P.weapons[slot]; if (!w) return;
  if (w.optic) { const o = w.optic; setOptic(w, null); stashOrDrop(o); }   // keep the optic
  dropFloor('gun', w.def.id, 1, w.mag);
  vmScene.remove(w.model.group);
  P.weapons[slot] = null;
  if (P.cur === slot) { P.cur = 2; P.fists.model.group.visible = true; P.swapT = 0.15; }
}
function scatterItems(c, list) {
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, r = n > 6 ? 1.1 : 0.8;
    const e = list[i];
    addFloorItem(e[0], e[1], e[2], c.x + Math.cos(a) * r, c.y + 0.02, c.z + Math.sin(a) * r, e[3]);
  }
}
function playerContents() {
  const out = [];
  for (const w of P.weapons) if (w) out.push(['gun', w.def.id, 1, w.mag]);
  for (const k in P.ammo) if (P.ammo[k] > 0) out.push(['ammo', k, P.ammo[k]]);
  for (const k in P.inv) if (P.inv[k] > 0) out.push(['heal', k, P.inv[k]]);
  for (const k in P.nades) if (P.nades[k] > 0) out.push(['nade', k, P.nades[k]]);
  for (const k of P.optics || []) out.push(['optic', k, 1]);
  return out;
}
function botContents(b) {
  const g = BOT_GUNS[b.gun].drop, a = WEAPONS[g].ammo;
  const out = [['gun', g, 1, WEAPONS[g].mag], ['ammo', a, AMMO[a].pickup], ['heal', pick(['syringe', 'cell']), randi(1, 3)]];
  if (Math.random() < 0.3) out.push(['heal', pick(['battery', 'medkit']), 1]);
  out.push(['heal', 'cell', randi(1, 2)]);
  if (Math.random() < 0.35) out.push(['nade', Math.random() < 0.7 ? 'frag' : 'smoke', 1]);
  if (Math.random() < 0.3) out.push(['optic', pick(['reddot', 'reddot', '2x', '2x', '4x', g === 'kestrel' ? '8x' : '4x']), 1]);
  return out;
}
function supplyContents() { return [['heal', 'battery', 2], ['heal', 'medkit', 2], ['heal', 'cell', 4], ['heal', 'syringe', 4]]; }
// death: a small grave (stone slab, dirt mound, headstone with a glowing line in the player's colour,
// name plate at the foot); the dead player's items fall on the ground around it
const graves = [];
const GRV = {
  slab: new THREE.BoxGeometry(1.5, 0.16, 2.3), mound: new THREE.BoxGeometry(1.05, 0.2, 1.6),
  stone: new THREE.BoxGeometry(1.0, 0.95, 0.2), cap: new THREE.CylinderGeometry(0.5, 0.5, 0.2, 18, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2),
  line: new THREE.BoxGeometry(0.62, 0.05, 0.02), post: new THREE.BoxGeometry(0.07, 0.5, 0.07), plate: new THREE.PlaneGeometry(0.95, 0.3),
};
const GRM = {
  slab: new THREE.MeshLambertMaterial({ color: 0x6b6863 }), stone: new THREE.MeshLambertMaterial({ color: 0x8a8781 }),
  dirt: new THREE.MeshLambertMaterial({ color: 0x4a3626 }), post: new THREE.MeshLambertMaterial({ color: 0x3a3c40 }),
};
function namePlateTex(name, color) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 120;
  const g = c.getContext('2d');
  g.fillStyle = '#15181d'; g.fillRect(0, 0, 384, 120);
  g.strokeStyle = color; g.lineWidth = 8; g.strokeRect(6, 6, 372, 108);
  g.fillStyle = '#9aa3ad'; g.font = '600 22px sans-serif'; g.textAlign = 'center'; g.fillText('R.I.P.', 192, 38);
  g.fillStyle = '#ffffff'; let fs2 = 46; g.font = '700 ' + fs2 + 'px sans-serif';
  while (g.measureText(name).width > 350 && fs2 > 20) { fs2 -= 2; g.font = '700 ' + fs2 + 'px sans-serif'; }
  g.fillText(name, 192, 92);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function spawnGrave(pos, color, name, yaw = 0) {
  const css = '#' + new THREE.Color(color).getHexString();
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
  add(GRV.slab, GRM.slab, 0, 0.08, 0);
  add(GRV.mound, GRM.dirt, 0, 0.2, 0.15);
  add(GRV.stone, GRM.stone, 0, 0.16 + 0.475, -0.98);
  add(GRV.cap, GRM.stone, 0, 0.16 + 0.95, -0.98);
  const glow = new THREE.MeshBasicMaterial({ color });
  add(GRV.line, glow, 0, 0.75, -0.87).castShadow = false;
  add(GRV.line, glow, 0, 0.62, -0.87).castShadow = false;
  // name plate on a post in front of the grave, facing outwards
  add(GRV.post, GRM.post, 0, 0.25, 1.32);
  const pm = new THREE.MeshBasicMaterial({ map: namePlateTex(name || '???', css), side: THREE.DoubleSide });
  const plate = add(GRV.plate, pm, 0, 0.55, 1.36); plate.castShadow = false;
  const y = world.groundY(pos.x, pos.z, pos.y + 1);
  g.position.set(pos.x, y, pos.z); g.rotation.y = yaw;
  scene.add(g);
  graves.push({ g, until: now + 150, pm });
  while (graves.length > 30) removeGrave(graves[0]);
  return g;
}
function removeGrave(gr) { scene.remove(gr.g); gr.pm.map.dispose(); gr.pm.dispose(); const i = graves.indexOf(gr); if (i >= 0) graves.splice(i, 1); }
function updateGraves() { for (let i = graves.length - 1; i >= 0; i--) if (now > graves[i].until) removeGrave(graves[i]); }
function spawnDeathDrop(pos, color, list, name, yaw) {
  const gp = pos.clone(); gp.y = world.groundY(pos.x, pos.z, pos.y + 1);
  spawnGrave(gp, color, name, yaw || 0);
  // items around the grave (not on top of it): fanned out to the sides and the foot end
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const a = (yaw || 0) + Math.PI * (0.15 + 0.7 * (n > 1 ? i / (n - 1) : 0.5)) + (i % 2 ? Math.PI : 0), r = 1.6 + (i % 3) * 0.45;
    const e = list[i], x = gp.x + Math.sin(a) * r, z = gp.z + Math.cos(a) * r;
    addFloorItem(e[0], e[1], e[2], x, world.groundY(x, z, gp.y + 1) + 0.02, z, e[3]);
  }
}

let bagT = 0;
function peekOptic(src) { const [k, n] = src.split(':'); return k === 'osock' ? (P.weapons[+n] && P.weapons[+n].optic) : (P.optics || [])[+n]; }
function takeOptic(src) {
  const [k, n] = src.split(':');
  if (k === 'osock') { const w = P.weapons[+n]; if (!w || !w.optic) return null; const o = w.optic; setOptic(w, null); return o; }
  const o = P.optics[+n]; if (!o) return null; P.optics.splice(+n, 1); return o;
}
function opticToGun(src, slot) {
  const w = P.weapons[slot]; if (!w || src === 'osock:' + slot) return;
  const key = peekOptic(src); if (!key) return;
  if (!opticAllowed(w.def.id, key)) { toast(OPTICS[key].name + ' ใส่ ' + w.def.name + ' ไม่ได้ (สไนเปอร์เท่านั้น)', 1.6); return; }
  takeOptic(src);
  const old = w.optic; setOptic(w, key);
  if (old) {   // swap: the old optic goes back where the new one came from
    if (src.startsWith('osock:')) { const w2 = P.weapons[+src.slice(6)]; if (w2 && opticAllowed(w2.def.id, old)) setOptic(w2, old); else stashOrDrop(old); }
    else P.optics.splice(Math.min(+src.slice(7), P.optics.length), 0, old);
  }
  sfx.pickup('item');
}
function opticToStash(src) {
  if (!src.startsWith('osock:')) return;
  if ((P.optics || []).length >= OPT_MAX) { toast('ช่องของแต่งปืนเต็ม', 1.2); return; }
  const k = takeOptic(src); if (k) { P.optics.push(k); sfx.pickup('item'); }
}
function swapGuns(a, b) {
  if (a === b || a > 1 || b > 1) return;
  const wa = P.weapons[a]; P.weapons[a] = P.weapons[b]; P.weapons[b] = wa;
  if (P.cur === a) P.cur = b; else if (P.cur === b) P.cur = a;
  sfx.draw();
}
// drop from the bag: whole stack, or Shift = one (one box for ammo)
function dropFromBag(key, one) {
  const [kind, k] = key.split(':');
  if (kind === 'gun') { const w = P.weapons[+k]; if (!w) return; dropWeapon(+k); toast('ทิ้ง ' + w.def.name, 1.2); sfx.pickup('weapon'); return; }
  if (kind === 'osock' || kind === 'ostash') { const o = takeOptic(key); if (o) { dropFloor('optic', o, 1); toast('ทิ้ง ' + OPTICS[o].name, 1.2); sfx.pickup('item'); } return; }
  let n = 0, name = '';
  if (kind === 'ammo') { n = one ? Math.min(P.ammo[k], AMMO[k].pickup) : P.ammo[k]; P.ammo[k] -= n; name = AMMO[k].name; }
  else if (kind === 'heal') { n = one ? Math.min(1, P.inv[k]) : P.inv[k]; P.inv[k] -= n; name = ITEMS[k].name; if (P.heal && P.heal.id === k && P.inv[k] <= 0) P.heal = null; }
  else if (kind === 'nade') { n = one ? Math.min(1, P.nades[k]) : P.nades[k]; P.nades[k] -= n; name = NADES[k].name; if (P.nadeEquip === k && P.nades[k] <= 0) unequipNade(); }
  else if (kind === 'armor') { if (P.shieldMax <= 0) return; n = 1; name = ARMOR_NAMES[P.shieldMax] || 'Armor'; dropFloor('armor', P.shieldMax, 1); P.shieldMax = 0; P.shield = 0; toast('ทิ้ง ' + name, 1.2); sfx.pickup('item'); return; }
  if (n <= 0) return;
  dropFloor(kind, k, n);
  toast('ทิ้ง ' + name + ' ×' + n, 1.2); sfx.pickup(kind === 'ammo' ? 'ammo' : 'item');
}
const bagDrag = { key: null, src: null, on: false, x0: 0, y0: 0, ghost: null, suppress: false };
function bagDragEnd() {
  if (bagDrag.ghost) bagDrag.ghost.remove();
  if (bagDrag.src) bagDrag.src.classList.remove('dragging');
  for (const e of document.querySelectorAll('.bslot.dropok')) e.classList.remove('dropok');
  $('bag').classList.remove('dropout'); if ($('bagOptics')) $('bagOptics').classList.remove('dropok');
  bagDrag.key = null; bagDrag.src = null; bagDrag.on = false; bagDrag.ghost = null;
}
$('bag').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  const d = e.target.closest('[data-drag]'); if (!d) return;
  bagDrag.key = d.dataset.drag; bagDrag.src = d; bagDrag.x0 = e.clientX; bagDrag.y0 = e.clientY; bagDrag.on = false;
});
window.addEventListener('pointermove', (e) => {
  if (!bagDrag.key) return;
  if (!bagDrag.on) {
    if (Math.hypot(e.clientX - bagDrag.x0, e.clientY - bagDrag.y0) < 6) return;
    bagDrag.on = true; bagDrag.src.classList.add('dragging');
    const g = bagDrag.ghost = document.createElement('div'); g.className = 'bghost';
    const img = bagDrag.src.querySelector('img'); g.innerHTML = img ? '<img src="' + img.src + '">' : '<b>' + (bagDrag.src.querySelector('b') || {}).textContent + '</b>';
    document.body.appendChild(g);
  }
  bagDrag.ghost.style.left = e.clientX + 'px'; bagDrag.ghost.style.top = e.clientY + 'px';
  const t = document.elementFromPoint(e.clientX, e.clientY);
  const out = !t || !t.closest('#bag .win');
  $('bag').classList.toggle('dropout', out);
  bagDrag.ghost.classList.toggle('out', out);
  const isOpt = bagDrag.key.startsWith('osock:') || bagDrag.key.startsWith('ostash:');
  for (const el of document.querySelectorAll('.bslot[data-slot]')) el.classList.toggle('dropok', !out && (bagDrag.key.startsWith('gun:') || isOpt) && t.closest('.bslot') === el && el !== bagDrag.src && (!isOpt || (P.weapons[+el.dataset.slot] && opticAllowed(P.weapons[+el.dataset.slot].def.id, peekOptic(bagDrag.key)))));
  $('bagOptics').classList.toggle('dropok', !out && isOpt && !!t.closest('#bagOptics'));
});
window.addEventListener('pointerup', (e) => {
  if (!bagDrag.key) return;
  const key = bagDrag.key, was = bagDrag.on;
  bagDragEnd();
  if (!was || !P || !P.bagOpen) return;
  bagDrag.suppress = true; setTimeout(() => { bagDrag.suppress = false; }, 0);
  const t = document.elementFromPoint(e.clientX, e.clientY);
  if (!t || !t.closest('#bag .win')) dropFromBag(key, e.shiftKey);
  else if (key.startsWith('gun:')) { const sl = t.closest('[data-slot]'); if (sl) swapGuns(+key.slice(4), +sl.dataset.slot); }
  else if (key.startsWith('osock:') || key.startsWith('ostash:')) {
    const sl = t.closest('[data-slot]');
    if (sl) opticToGun(key, +sl.dataset.slot);
    else if (t.closest('#bagOptics')) opticToStash(key);
  }
  renderBag();
});
function openBag() {
  if (match && match.champ) return; // champion lap: bag locked
  if (!P || (P.state !== 'alive' && P.state !== 'knocked')) return;
  P.bagOpen = true; renderBag(); $('bag').style.display = 'flex'; sfx.bag();
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeBag() {
  if (!P) return;
  P.bagOpen = false; $('bag').style.display = 'none'; sfx.bag(); bagDragEnd(); bagDrag.suppress = false;
  mouse.l = mouse.r = false; mouse.lp = false; mouse.dx = mouse.dy = 0;          // nothing stays held from inside the bag
  if (state === 'playing') relockSoon();
}
// re-grab the mouse after a window closes; Chromium can refuse a lock right after one was released,
// so retry a few times while the key press still counts as a user gesture (then 'click to control' shows)
function relockSoon() {
  lockPointer(); let n = 0;
  const again = () => { if (locked || state !== 'playing' || (P && P.bagOpen) || BM.open || ++n > 4) return; lockPointer(); setTimeout(again, 250); };
  setTimeout(again, 250);
}
let ICONS = null;
function gunIconModel(id) {
  const def = WEAPONS[id], g = new THREE.Group(), ac = new THREE.Color(AMMO[def.ammo].color);
  const mats = {
    body: new THREE.MeshLambertMaterial({ color: def.color }), dark: new THREE.MeshLambertMaterial({ color: 0x2a2d33 }),
    acc: new THREE.MeshLambertMaterial({ color: ac, emissive: ac, emissiveIntensity: 0.35 }), glow: new THREE.MeshBasicMaterial({ color: ac.clone().lerp(new THREE.Color(0xffffff), 0.35) }),
    steel: new THREE.MeshLambertMaterial({ color: 0x9aa4b0 }),
  };
  for (const [kind, a, x, y, z, rx, ry, rz, m] of gunParts(id).parts) { const o = new THREE.Mesh(partGeo(kind, a), mats[m] || mats.body); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); }
  return g;
}
function buildIcons() {
  ICONS = {};
  const W = 200, H = 120;
  let r;
  try { r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); } catch (e) { return; }
  r.setPixelRatio(1); r.setSize(W, H, false); r.setClearColor(0x000000, 0);
  const sc = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x3a4250, 2.4); sc.add(hemi);
  const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(2, 3, 4); sc.add(dl);
  const cam = new THREE.PerspectiveCamera(24, W / H, 0.01, 100);
  const hf = 2 * Math.atan(Math.tan(12 * DEG) * W / H);
  const shot = (key, obj, gun) => {
    const pivot = new THREE.Group(); pivot.add(obj); sc.add(pivot);
    if (gun) pivot.rotation.set(0.12, -Math.PI / 2, 0); else pivot.rotation.set(0.5, -0.65, 0);
    hemi.intensity = gun ? 4.2 : 2.4; dl.intensity = gun ? 3.2 : 2.2;
    pivot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(pivot), c = box.getCenter(new V3()), sz = box.getSize(new V3());
    pivot.position.sub(c);
    const d = Math.max(sz.y / 2 / Math.tan(12 * DEG), sz.x / 2 / Math.tan(hf / 2)) * (gun ? 1.02 : 0.92) + sz.z / 2;
    cam.position.set(0, 0, d); cam.lookAt(0, 0, 0);
    r.render(sc, cam); ICONS[key] = r.domElement.toDataURL('image/png');
    sc.remove(pivot);
  };
  for (const id of Object.keys(WEAPONS)) if (id !== 'fists') shot('gun:' + id, gunIconModel(id), true);
  for (const k of Object.keys(AMMO)) shot('ammo:' + k, Items.itemMesh('ammo', k, 1));
  for (const k of Object.keys(ITEMS)) shot('heal:' + k, Items.itemMesh('heal', k, 1));
  for (const k of Object.keys(NADES)) shot('nade:' + k, Items.itemMesh('nade', k, 1));
  for (const k of Object.keys(SHIELD_COLORS)) shot('armor:' + k, Items.itemMesh('armor', +k, 1));
  for (const k of Object.keys(OPTICS)) { const g = new THREE.Group(), mm = { dark: new THREE.MeshLambertMaterial({ color: 0x2a2d33 }), acc: new THREE.MeshLambertMaterial({ color: OPTICS[k].color, emissive: OPTICS[k].color, emissiveIntensity: 0.4 }), glow: new THREE.MeshBasicMaterial({ color: OPTICS[k].color }), red: new THREE.MeshBasicMaterial({ color: 0xff3030 }), cyan: new THREE.MeshBasicMaterial({ color: 0x8ff8ff }) }; for (const [kind, a, x, y, z, rx, ry, rz, m] of opticParts(k)) { const o = new THREE.Mesh(partGeo(kind, a), mm[m] || mm.dark); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); } shot('optic:' + k, g, k === '4x' || k === '8x'); }
  r.dispose(); r.forceContextLoss();
}
const ico = (k) => (ICONS && ICONS[k]) ? '<img class="bico" draggable="false" src="' + ICONS[k] + '">' : '';
const osock = (i, w) => '<div class="osock' + (w.optic ? ' drag' : ' empty') + '" data-osock="' + i + '"' + (w.optic ? ' data-drag="osock:' + i + '"' : '') + '>' + (w.optic ? ico('optic:' + w.optic) + '<span>' + OPTICS[w.optic].name + '</span>' : '<span>+ สโคป</span>') + '</div>';
function renderBag() {
  if (!ICONS) buildIcons();
  P.optics = P.optics || [];
  let oh = '';
  for (let j = 0; j < OPT_MAX; j++) { const k = P.optics[j]; oh += k ? '<div class="bcell drag" data-drag="ostash:' + j + '">' + ico('optic:' + k) + '<i style="background:' + OPTICS[k].color + '"></i><b>' + OPTICS[k].short + '</b><small>' + OPTICS[k].name + '</small><em>' + (OPTICS[k].only ? 'สไนเปอร์เท่านั้น' : 'ใส่ได้ทุกปืน') + '</em></div>' : '<div class="bcell none oempty"><small>ช่องว่าง</small></div>'; }
  $('bagOptics').innerHTML = oh;
  const ws = [0, 1].map((i) => {
    const w = P.weapons[i];
    if (!w) return '<div class="bslot empty" data-slot="' + i + '"><span class="bk">' + (i + 1) + '</span><b>ว่าง</b><small>หาปืนบนพื้นแล้วกด E</small></div>';
    const a = AMMO[w.def.ammo];
    return '<div class="bslot drag ' + (P.cur === i ? 'on' : '') + '" data-slot="' + i + '" data-drag="gun:' + i + '"><span class="bk">' + (i + 1) + '</span>' + ico('gun:' + w.def.id) + '<b>' + w.def.name + '</b><small>' + w.def.cls + ' · ' + a.name + '</small><div class="bm">' + w.mag + ' / ' + w.def.mag + ' <span style="color:' + a.color + '">(' + P.ammo[w.def.ammo] + ')</span></div>' + osock(i, w) + '<button data-drop="' + i + '">ทิ้งปืน</button></div>';
  }).join('') + '<div class="bslot ' + (P.cur === 2 ? 'on' : '') + '"><span class="bk">3</span><b>✊ หมัด</b><small>Melee · 30 dmg</small></div>';
  $('bagWeapons').innerHTML = ws;
  const dg = (n, k) => n > 0 ? ' drag" data-drag="' + k + '"' : ' none"';
  $('bagAmmo').innerHTML = Object.entries(AMMO).map(([k, a]) => '<div class="bcell' + dg(P.ammo[k], 'ammo:' + k) + '>' + ico('ammo:' + k) + '<i style="background:' + a.color + '"></i><b>' + P.ammo[k] + '</b><small>' + a.name + '</small><em>max ' + a.cap + '</em></div>').join('');
  $('bagHeals').innerHTML = Object.entries(ITEMS).map(([k, it]) => '<div class="bcell use' + dg(P.inv[k], 'heal:' + k) + ' data-use="' + k + '">' + ico('heal:' + k) + '<i style="background:' + it.color + '"></i><b>' + P.inv[k] + '</b><small>' + it.name + '</small><em>' + (it.hp ? '+' + it.hp + ' HP' : '+' + it.sh + ' Shield') + ' · ' + it.dur + 's</em></div>').join('');
  $('bagNades').innerHTML = Object.entries(NADES).map(([k, nd]) => '<div class="bcell' + dg(P.nades[k], 'nade:' + k) + '>' + ico('nade:' + k) + '<i style="background:' + nd.color + '"></i><b>' + P.nades[k] + '</b><small>' + nd.name + '</small><em>max ' + nd.max + '</em></div>').join('');
  $('bagArmor').innerHTML = '<div class="bcell' + dg(P.shieldMax, 'armor:' + P.shieldMax) + ' style="width:220px">' + (P.shieldMax > 0 ? ico('armor:' + P.shieldMax) : '') + '<i style="background:' + (SHIELD_COLORS[P.shieldMax] || '#555') + '"></i><b>' + Math.ceil(P.shield) + '/' + P.shieldMax + '</b><small>Evo Armor ' + EVO[P.evoLvl].name + ' · ' + (P.shieldMax / 25) + ' ขีด</small><em>' + (P.evoLvl < 2 ? 'ทำดาเมจอีก ' + Math.ceil(EVO[P.evoLvl].need - P.evo) + ' เพื่ออัปเกรด' : 'ระดับสูงสุดแล้ว') + '</em></div>';
}

// =====================================================================
// Abilities
// =====================================================================
// ---------------- skill effects: play locally and tell everyone else ----------------
// owner = label of who used it ('h0', 'b12'...). Only the owner's machine (host for bots) deals damage.
const P3 = (a) => (a ? new V3(a[0], a[1], a[2]) : null);
const A3 = (v) => [r2(v.x), r2(v.y), r2(v.z)];
function fxEvent(k, data, owner) {
  owner = owner || labelOf(P);
  playFx(k, data, owner);
  if (net && (owner === labelOf(P) || (owner[0] === 'b' && mode === 'host'))) net.send({ t: 'fx', k, o: owner, ...data });
}
function playFx(k, d, owner) {
  const mine = P && owner === labelOf(P);
  const auth = mine || (owner[0] === 'b' && mode !== 'client');
  const p = P3(d.p), q = P3(d.q);
  const at = mine ? null : p;                       // your own skills play non-positional
  switch (k) {
    case 'grapple': sfx.grapple(at); fx.grappleHit(q); sfx.grappleHit(mine ? null : q); if (!mine) fx.streak(p, q, SkillFx.COLORS.vex, 0.6, 0.05); break;
    case 'pad': { const pad = fx.launchPad(p); ab.pads.push({ pos: p, until: now + 60, fx: pad, cd: 0 }); sfx.padDeploy(at); break; }
    case 'scan': fx.sonarCone(p, P3(d.d)); sfx.sonar(at); break;
    case 'overwatch': fx.overwatch(p); sfx.overwatch(at); break;
    case 'stim': fx.ring(new V3(p.x, p.y + 0.05, p.z), SkillFx.COLORS.blitz, 0.3, 2.4, 0.45, 0); fx.sparks(new V3(p.x, p.y + 1, p.z), SkillFx.COLORS.blitz, 18, 5, 0.5); sfx.stim(at); break;
    case 'strike': {
      const mesh = new THREE.Mesh(new THREE.RingGeometry(6.5, 7, 48), new THREE.MeshBasicMaterial({ color: 0xff3020, side: THREE.DoubleSide, transparent: true, opacity: 0.75 }));
      mesh.rotation.x = -Math.PI / 2; mesh.position.copy(p).add(new V3(0, 0.1, 0)); scene.add(mesh);
      const inner = new THREE.Mesh(new THREE.CircleGeometry(7, 48), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.12, depthWrite: false }));
      inner.rotation.x = -Math.PI / 2; inner.position.copy(p).add(new V3(0, 0.09, 0)); scene.add(inner);
      ab.strikes.push({ pos: p, t: 0, n: 0, mesh, inner, by: owner, auth });
      sfx.barrageCall(at); break;
    }
    case 'dome': { const o = fx.dome(p, 4.5, 12); ab.domes.push({ pos: p, r: 4.5, until: now + 12, fxo: o }); sfx.domeUp(at); break; }
    case 'wall': { const box = world.addBox(p.x, p.y, p.z, d.ax ? 0.5 : 5, 2.4, d.ax ? 5 : 0.5, 0x5a6bd0, { material: new THREE.MeshBasicMaterial({ visible: false }), cast: false }); fx.energyWall(box, 25); ab.walls.push({ box, until: now + 25 }); sfx.wallUp(at); break; }
    case 'phase': fx.phaseBurst(new V3(p.x, p.y + 1, p.z)); sfx.phaseIn(at); break;
    case 'blink': fx.blink(new V3(p.x, p.y + 1, p.z), new V3(q.x, q.y + 1, q.z)); sfx.blink(mine ? null : q); break;
    case 'drone': {
      const c = findByLabel(owner);
      // your own drone hovers at the front-right of your view so you can see it working
      const hover = mine ? (t) => { const f = new V3(); camera.getWorldDirection(f); const rgt = new V3().crossVectors(f, new V3(0, 1, 0)).normalize(); return camera.position.clone().addScaledVector(f, 1.6).addScaledVector(rgt, 0.75).add(new V3(0, 0.35 + Math.sin(t * 3) * 0.06, 0)); } : null;
      fx.healDrone(() => (c && (c.state === 'alive' || c.state === 'knocked') ? chestOf(c, new V3()) : null), 10, hover); sfx.droneUp(at); break;
    }
    case 'supply': fx.supplyBeacon(p, 6); sfx.supplyCall(at); break;
  }
}
function useTac() {
  if (P.tacCd > 0) { toast(`Q ยังไม่พร้อม (${Math.ceil(P.tacCd)}s)`, 0.8); return; }
  const L = P.legend; eyePos(_eye); camFwd(_fd);
  let ok = true;
  switch (L.id) {
    case 'vex': {
      const h = world.raycast(_eye, _fd, 45);
      if (!h) { toast('ไม่มีจุดเกาะในระยะ', 0.8); ok = false; break; }
      P.grapple = { p: h.point.clone(), t: 0 }; P.climbDone = false; P.sliding = false;
      fxEvent('grapple', { p: A3(_eye), q: A3(h.point) });
      break;
    }
    case 'pulse': {
      let n = 0;
      for (const c of allCombatants()) {
        if (c === P || (c.state !== 'alive' && c.state !== 'knocked')) continue;
        const d = _v1.copy(c.pos).sub(P.pos); const dist = d.length();
        if (dist < 70 && d.normalize().dot(_fd) > Math.cos(50 * DEG)) { c.revealT = now + 5; n++; }
      }
      toast(`สแกนพบศัตรู ${n} คน`, 1.5); flashScreen('#3dd6ff');
      fxEvent('scan', { p: A3(_eye.clone().addScaledVector(_fd, 0.6).add(new V3(0, -0.3, 0))), d: A3(_fd) });
      break;
    }
    case 'blitz': P.hp = Math.max(1, P.hp - 10); P.stimT = 6; fxEvent('stim', { p: A3(P.pos) }); break;
    case 'bastion': fxEvent('dome', { p: A3(P.pos.clone().add(new V3(0, 0.5, 0))) }); break;
    case 'phase': P.phaseT = 2.2; P.heal = null; flashScreen('#b36bff'); fxEvent('phase', { p: A3(P.pos) }); break;
    case 'mend': P.droneT = 10; fxEvent('drone', {}); break;
  }
  if (ok) P.tacCd = L.tac.cd;
}
function useUlt() {
  if (P.ult < 100) { toast(`Ultimate ${Math.floor(P.ult)}%`, 0.8); return; }
  const L = P.legend; eyePos(_eye); camFwd(_fd);
  const flat = new V3(_fd.x, 0, _fd.z).normalize();
  let ok = true;
  switch (L.id) {
    case 'vex': {
      const p = P.pos.clone().addScaledVector(flat, 2.2);
      p.y = world.groundY(p.x, p.z, P.pos.y + 1.5);
      fxEvent('pad', { p: A3(p) });
      break;
    }
    case 'pulse':
      for (const c of allCombatants()) if (c !== P && c.pos.distanceTo(P.pos) < 120) c.revealT = now + 12;
      flashScreen('#3dd6ff'); toast('OVERWATCH — เห็นศัตรูทั้งหมด!', 2);
      fxEvent('overwatch', { p: A3(_eye) });
      break;
    case 'blitz': {
      const h = world.raycast(_eye, _fd, 140);
      const tgt = h ? h.point : _eye.clone().addScaledVector(_fd, 60);
      tgt.y = world.groundY(tgt.x, tgt.z, tgt.y + 2);
      fxEvent('strike', { p: A3(tgt) });
      break;
    }
    case 'bastion': {
      const alongX = Math.abs(flat.x) > Math.abs(flat.z);
      const dirS = alongX ? new V3(Math.sign(flat.x), 0, 0) : new V3(0, 0, Math.sign(flat.z));
      const c = P.pos.clone().addScaledVector(dirS, 3);
      const gy = world.groundY(c.x, c.z, P.pos.y + 1.5);
      const w = alongX ? 0.5 : 5, d = alongX ? 5 : 0.5;
      fxEvent('wall', { p: A3(new V3(c.x, gy, c.z)), ax: alongX ? 1 : 0 });
      break;
    }
    case 'phase': {
      const h = world.raycast(_eye, _fd, 18);
      let dist = h ? Math.max(0, h.t - 0.8) : 18;
      let placed = false; P.blinkFrom = P.pos.clone();
      for (; dist > 0.5 && !placed; dist -= 1) {
        const ne = _eye.clone().addScaledVector(_fd, dist);
        const fy = ne.y - P.eyeH;
        for (let up = 0; up <= 2; up += 0.5) if (world.isFree(ne.x, fy + up, ne.z, P.hw, P.h)) { P.pos.set(ne.x, fy + up, ne.z); placed = true; break; }
      }
      if (!placed) { ok = false; toast('วาร์ปไม่ได้', 0.8); }
      else { flashScreen('#b36bff'); fxEvent('blink', { p: A3(P.blinkFrom), q: A3(P.pos) }); }
      break;
    }
    case 'mend': {
      const p = P.pos.clone().addScaledVector(flat, 4);
      const box = spawnLootBox(p, 0x40c080, false); box.dropLoot = supplyContents();
      box.groundY = box.pos.y; box.pos.y += 60; box.falling = true; box.until = now + 180;
      toast('Supply Drop กำลังมา!', 1.5);
      fxEvent('supply', { p: A3(new V3(p.x, box.groundY, p.z)) });
      break;
    }
  }
  if (ok) P.ult = 0;
}
function updateAbilities(dt) {
  for (let i = ab.domes.length - 1; i >= 0; i--) { const d = ab.domes[i]; if (now > d.until) { if (d.mesh) scene.remove(d.mesh); ab.domes.splice(i, 1); } }
  for (let i = ab.walls.length - 1; i >= 0; i--) { const w = ab.walls[i]; if (now > w.until) { world.removeBox(w.box); ab.walls.splice(i, 1); } }
  for (let i = ab.pads.length - 1; i >= 0; i--) {
    const p = ab.pads[i];
    if (now > p.until) { if (p.fx) p.fx.remove(); if (p.mesh) scene.remove(p.mesh); ab.pads.splice(i, 1); continue; }
    if (p.fx) p.fx.update(now); else if (p.mesh) p.mesh.rotation.y += dt * 2;
    if (P.state === 'alive' && now > p.cd && Math.hypot(P.pos.x - p.pos.x, P.pos.z - p.pos.z) < 1.2 && Math.abs(P.pos.y - p.pos.y) < 0.6) {
      P.vel.y = 16; const hs = Math.hypot(P.vel.x, P.vel.z);
      camFwd(_fd); P.vel.x = P.vel.x * 1.1 + _fd.x * 3; P.vel.z = P.vel.z * 1.1 + _fd.z * 3;
      P.climbDone = false; P.sliding = false; p.cd = now + 0.5; sfx.padLaunch(); if (p.fx) p.fx.launch();
    }
  }
  for (let i = ab.strikes.length - 1; i >= 0; i--) {
    const s = ab.strikes[i]; s.t += dt;
    if (s.t > 1.2 + s.n * 0.22 && s.n < 12) {
      s.n++;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 7;
      const p = new V3(s.pos.x + Math.cos(a) * r, 0, s.pos.z + Math.sin(a) * r);
      p.y = world.groundY(p.x, p.z, s.pos.y + 10);
      // each shell whistles down from the sky; only the owner's machine deals the damage
      const by = s.by || labelOf(P), auth = s.auth !== undefined ? s.auth : !s.visualOnly;
      sfx.whistle(p);
      fx.shell(p, (pp) => { sfx.explosion(1, pp); boomShake(pp, 0.9); if (auth) explode(pp, 45, 3.5, by, 'Barrage', true); });
    }
    if (s.mesh) { s.mesh.material.opacity = 0.55 + Math.sin(s.t * 10) * 0.25; if (s.inner) s.inner.material.opacity = 0.08 + Math.sin(s.t * 10) * 0.05; }
    if (s.n >= 12 && s.t > 1.2 + 12 * 0.22 + 0.6) { scene.remove(s.mesh); if (s.inner) scene.remove(s.inner); ab.strikes.splice(i, 1); }
  }
}
// projectile grenades (everyone simulates the visuals; only the owner's machine deals damage)
const nades = [], smokes = [];
const nadeMats = { frag: new THREE.MeshLambertMaterial({ color: 0x3a3f36, emissive: 0x401000 }), smoke: new THREE.MeshLambertMaterial({ color: 0x9aa3ab }) };
const nadeLight = new THREE.MeshBasicMaterial({ color: 0xff4020 });
function spawnNade(kind, pos, vel, owner, authoritative) {
  const m = new THREE.Group();
  const body = Items.itemMesh('nade', kind, 1); body.position.y = -0.09; m.add(body);
  const led = new THREE.Mesh(G.sphere, kind === 'frag' ? nadeLight : new THREE.MeshBasicMaterial({ color: 0x9ff6ff })); led.scale.setScalar(0.025); led.position.y = 0.07; m.add(led);
  m.position.copy(pos); scene.add(m);
  nades.push({ kind, pos: m.position, vel: vel.clone(), t: 0, owner, auth: authoritative, mesh: m, led, spin: new V3(rand(-8, 8), rand(-8, 8), rand(-8, 8)) });
}
const NADE_R = 0.07;
function nadeBlocked(x, y, z) { return world.overlap(x - NADE_R, y - NADE_R, z - NADE_R, x + NADE_R, y + NADE_R, z + NADE_R); }
function updateNades(dt) {
  for (let i = nades.length - 1; i >= 0; i--) {
    const n = nades[i]; n.t += dt;
    // physics in small steps, per axis, bouncing off world boxes
    const steps = 3, h = dt / steps;
    for (let k = 0; k < steps; k++) {
      if (stepNadePhys(n.pos, n.vel, h)) sfx.nadeBounce(n.pos);
    }
    n.mesh.rotation.x += n.spin.x * dt; n.mesh.rotation.z += n.spin.z * dt; n.spin.multiplyScalar(Math.exp(-dt * 1.5));
    n.led.visible = Math.sin(n.t * (n.t > NADES[n.kind].fuse - 0.8 ? 40 : 14)) > 0;
    if (n.t >= NADES[n.kind].fuse) {
      scene.remove(n.mesh); nades.splice(i, 1);
      if (n.kind === 'frag') {
        spawnExplosionFx(n.pos.clone());
        sfx.explosion(1, n.pos);
        if (n.auth) explode(n.pos.clone(), 95, 7, n.owner, 'Frag Grenade', true);
      } else spawnSmoke(n.pos.clone());
    }
  }
  updateSmokes(dt);
}
// selection wheel shared by grenades (hold G) and heals (hold 4)
// opts: [{ k, name, color, n, a (deg, screen space: 0 = right, 90 = down) }]
const wheel = { open: false, type: '', vx: 0, vy: 0, sel: null, opts: [] };
function wheelOpts(type) {
  if (type === 'nade') return [['frag', 180], ['smoke', 0]].map(([k, a]) => ({ k, a, name: NADES[k].name, color: NADES[k].color, n: P.nades[k] }));
  // heals: health on the left/top, shields on the right/bottom
  return [['syringe', 180], ['medkit', 270], ['cell', 0], ['battery', 90]].map(([k, a]) => ({ k, a, name: ITEMS[k].name, color: ITEMS[k].color, n: P.inv[k], sub: ITEMS[k].hp ? '+' + ITEMS[k].hp + ' HP' : '+' + ITEMS[k].sh + ' ชิลด์' }));
}
function equipNade(kind) {
  if (!kind || P.nades[kind] <= 0) {
    const any = Object.keys(NADES).find((k) => P.nades[k] > 0);
    if (!any) { toast('ไม่มีระเบิด (หาได้ตามพื้น)', 1.2); return; }
    kind = any;
  }
  P.nadeEquip = kind; P.lastNade = kind; P.nadeAim = false; P.nadeBlockAim = !!mouse.l;
  P.heal = null; P.inspectT = 0; P.ads = 0; sfx.draw();
}
function unequipNade() { P.nadeEquip = null; P.nadeAim = false; if (act.aimLine) act.aimLine.visible = act.marker.visible = false; }
function openWheel(type) {
  wheel.open = true; wheel.type = type; wheel.vx = wheel.vy = 0;
  wheel.opts = wheelOpts(type);
  // preselect: last grenade / the item smart heal would pick
  wheel.sel = type === 'nade' ? (P.nadeEquip || P.lastNade || 'frag') : (smartHealPick() || null);
  const el = $('nadeWheel');
  el.className = type === 'heal' ? 'four' : '';
  el.innerHTML = wheel.opts.map((o) => '<div class="nw-opt' + (o.n ? '' : ' empty') + '" data-k="' + o.k + '" style="--a:' + o.a + 'deg"><i style="background:' + o.color + '"></i><b>' + o.name + '</b>' + (o.sub ? '<em>' + o.sub + '</em>' : '') + '<span>× ' + o.n + '</span></div>').join('') +
    '<div class="nw-center"><small>ชี้เมาส์เพื่อเลือก</small><b id="nwSel"></b><small>' + (type === 'nade' ? 'ปล่อย G = ถือ' : 'ปล่อย 4 = ใช้') + '</small></div>';
  el.style.display = 'block'; sfx.wheelOpen();
  renderWheel();
}
function closeWheel() { wheel.open = false; $('nadeWheel').style.display = 'none'; }
function renderWheel() {
  for (const o of document.querySelectorAll('.nw-opt')) o.classList.toggle('sel', o.dataset.k === wheel.sel);
  const o = wheel.opts.find((x) => x.k === wheel.sel);
  const e = $('nwSel'); if (e) e.textContent = o ? o.name : '—';
}
// pick the option whose direction is closest to where the mouse moved
function wheelPick() {
  const ang = Math.atan2(wheel.vy, wheel.vx) * 180 / Math.PI;
  let best = null, bd = 999;
  for (const o of wheel.opts) { let d = Math.abs(((ang - o.a) % 360 + 540) % 360 - 180); if (d < bd) { bd = d; best = o.k; } }
  return best;
}
// tap 4 = smart heal, hold 4 = heal wheel
function healInput() {
  if (P.state !== 'alive') { if (wheel.open && wheel.type === 'heal') closeWheel(); P.hDownT = 0; return; }
  if (pressed.Digit4 && !(wheel.open && wheel.type === 'nade')) P.hDownT = now;
  if (keys.Digit4 && P.hDownT && !wheel.open && now - P.hDownT > 0.18) openWheel('heal');
  if (!keys.Digit4 && P.hDownT) {
    if (wheel.open && wheel.type === 'heal') { closeWheel(); if (wheel.sel) startHeal(wheel.sel); }
    else smartHeal();
    P.hDownT = 0;
  }
}
function nadeInput(dt) {
  if (!act.hR) initActRig();
  if (P.state !== 'alive') { if (wheel.open && wheel.type === 'nade') closeWheel(); if (P.nadeEquip) unequipNade(); P.gDownT = 0; return; }
  if (pressed.KeyG && !(wheel.open && wheel.type === 'heal')) P.gDownT = now;
  if (keys.KeyG && P.gDownT && !wheel.open && now - P.gDownT > 0.18) openWheel('nade');
  if (!keys.KeyG && P.gDownT) {
    const tap = !wheel.open;
    if (wheel.open && wheel.type === 'nade') { closeWheel(); if (wheel.sel) equipNade(wheel.sel); }
    else if (tap) { if (P.nadeEquip) unequipNade(); else equipNade(P.lastNade); }
    P.gDownT = 0;
  }
  if (!P.nadeEquip) return;
  // weapon keys put the grenade away
  if (pressed.Digit1 || pressed.Digit2 || pressed.Digit3 || mouse.wheel) { unequipNade(); return; }
  if (P.nades[P.nadeEquip] <= 0) { unequipNade(); return; }
  if (!mouse.l) P.nadeBlockAim = false;
  const rPressed = mouse.r && !P.prevR; P.prevR = mouse.r;
  if (!P.nadeAim && mouse.l && !P.nadeBlockAim && !wheel.open) { P.nadeAim = true; sfx.nadePin(); }
  if (P.nadeAim && rPressed) { P.nadeAim = false; P.nadeBlockAim = true; toast('ยกเลิกการขว้าง', 0.8); }
  if (P.nadeAim && !mouse.l) { P.nadeAim = false; const k = P.nadeEquip; throwNade(k); unequipNade(); if (P.nades[k] > 0) P.lastNade = k; }
  // aim preview: same physics as the real throw, with bounces
  if (P.nadeAim) {
    const { pos, vel } = nadeLaunch();
    const pts = simulateNade(pos, vel, NADES[P.nadeEquip].fuse);
    const arr = act.aimLine.geometry.attributes.position;
    for (let i = 0; i < arr.count; i++) { const q = pts[Math.min(i, pts.length - 1)]; arr.setXYZ(i, q.x, q.y, q.z); }
    arr.needsUpdate = true; act.aimLine.computeLineDistances(); act.aimLine.geometry.computeBoundingSphere();
    act.aimLine.material.color.set(NADES[P.nadeEquip].color);
    const end = pts[pts.length - 1];
    act.marker.position.set(end.x, end.y + 0.06, end.z); act.marker.material.color.set(NADES[P.nadeEquip].color);
    act.marker.scale.setScalar(P.nadeEquip === 'frag' ? 7 / 0.75 * 0.6 : 6.5 / 0.75 * 0.6);
    act.aimLine.visible = act.marker.visible = true;
  } else act.aimLine.visible = act.marker.visible = false;
}
function nadeLaunch() {
  eyePos(_eye); camFwd(_fd);
  const pos = _eye.clone().addScaledVector(_fd, 0.45); pos.y -= 0.1;
  const vel = _fd.clone().multiplyScalar(17).add(new V3(0, 3.5, 0)).addScaledVector(P.vel, 0.6);
  return { pos, vel };
}
// step the same bounce physics as a thrown grenade, return sampled points
function stepNadePhys(p, v, h) {
  v.y -= 18 * h;
  let nx = p.x + v.x * h; if (nadeBlocked(nx, p.y, p.z)) { v.x *= -0.45; nx = p.x; } p.x = nx;
  let ny = p.y + v.y * h, bounced = false;
  if (nadeBlocked(p.x, ny, p.z)) { if (v.y < 0) { v.x *= 0.72; v.z *= 0.72; bounced = Math.abs(v.y) > 3; } v.y *= -0.35; ny = p.y; }
  p.y = ny;
  let nz = p.z + v.z * h; if (nadeBlocked(p.x, p.y, nz)) { v.z *= -0.45; nz = p.z; } p.z = nz;
  if (p.y < -5) { p.y = 0.2; v.set(0, 0, 0); }
  return bounced;
}
function simulateNade(pos, vel, fuse) {
  const p = pos.clone(), v = vel.clone(), out = [p.clone()];
  const h = 1 / 90;
  for (let t = 0; t < fuse; t += h) {
    stepNadePhys(p, v, h);
    if (out.length < 400 && Math.round(t / h) % 3 === 0) out.push(p.clone());
    if (v.lengthSq() < 0.05) break;
  }
  out.push(p.clone());
  // resample to the line's fixed vertex count
  const N = 120, res = [];
  for (let i = 0; i < N; i++) res.push(out[Math.floor(i / (N - 1) * (out.length - 1))]);
  return res;
}
function throwNade(kind) {
  if (!P || P.state !== 'alive' || P.phaseT > 0) return;
  if (P.nades[kind] <= 0) { toast('ไม่มี ' + NADES[kind].name + ' (หาได้ตามพื้น)', 1.2); return; }
  P.nades[kind]--; P.nadeCd = 0.4; P.throwT = 0.4; P.inspectT = 0;
  const { pos, vel } = nadeLaunch();
  spawnNade(kind, pos, vel, labelOf(P), true);
  sfx.nadeThrow();
  if (net) net.send({ t: 'nade', k: kind, p: [r2(pos.x), r2(pos.y), r2(pos.z)], v: [r2(vel.x), r2(vel.y), r2(vel.z)], by: labelOf(P) });
}
// smoke: a big soft particle cloud that blocks vision (incl. bots' line of sight) for 15 s
let smokeTex = null;
function softTex() {
  if (smokeTex) return smokeTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  smokeTex = new THREE.CanvasTexture(c); return smokeTex;
}
function spawnSmoke(p) {
  p.y = world.groundY(p.x, p.z, p.y + 0.5);
  const N = 90, pos = new Float32Array(N * 3), seeds = [];
  for (let i = 0; i < N; i++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()), y = Math.random(); seeds.push([Math.cos(a) * r, y, Math.sin(a) * r, rand(0.6, 1.4)]); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xb9c1c8, size: 5.5, map: softTex(), transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
  smokes.push({ pos: p, r: 6.5, born: now, until: now + 15, pts, seeds });
  sfx.smoke(p);
}
function updateSmokes(dt) {
  for (let i = smokes.length - 1; i >= 0; i--) {
    const sm = smokes[i], age = now - sm.born, life = sm.until - sm.born;
    if (now > sm.until) { scene.remove(sm.pts); sm.pts.geometry.dispose(); sm.pts.material.dispose(); smokes.splice(i, 1); continue; }
    const grow = Math.min(1, age / 1.6), A = sm.pts.geometry.attributes.position;
    for (let k = 0; k < sm.seeds.length; k++) {
      const sd = sm.seeds[k], sw = Math.sin(now * 0.4 * sd[3] + k) * 0.4;
      A.setXYZ(k, sm.pos.x + sd[0] * sm.r * grow + sw, sm.pos.y + 0.6 + sd[1] * 4.2 * grow, sm.pos.z + sd[2] * sm.r * grow - sw);
    }
    A.needsUpdate = true;
    sm.pts.material.opacity = Math.min(0.85, age * 1.2) * Math.min(1, (sm.until - now) / 2.5);
  }
}
// does a segment pass through any smoke cloud? (cylinder-ish test via closest point on segment)
function smokeBlocks(a, b) {
  for (const sm of smokes) {
    if (now - sm.born < 0.8) continue;
    const c = _v2.set(sm.pos.x, sm.pos.y + 2, sm.pos.z);
    const ab = _v3.copy(b).sub(a), t = clamp(c.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq()), 0, 1);
    const q = a.clone().addScaledVector(ab, t);
    if (Math.hypot(q.x - c.x, q.z - c.z) < sm.r * 0.85 && q.y < sm.pos.y + 5) return true;
  }
  return false;
}
// bots throw grenades too (host / solo)
function botThrow(b, kind, target) {
  if (typeof SKLOG !== 'undefined') SKLOG['nade.' + kind] = (SKLOG['nade.' + kind] || 0) + 1;
  const from = new V3(b.pos.x, b.pos.y + 1.5, b.pos.z);
  const d = _v1.copy(target).sub(from); const flat = Math.hypot(d.x, d.z);
  const T = clamp(flat / 13, 0.6, 1.7);
  const vel = new V3(d.x / T, (d.y + 0.5 * 18 * T * T) / T, d.z / T);
  spawnNade(kind, from, vel, labelOf(b), true);
  if (net && mode === 'host') net.send({ t: 'nade', k: kind, p: [r2(from.x), r2(from.y), r2(from.z)], v: [r2(vel.x), r2(vel.y), r2(vel.z)], by: labelOf(b) });
}
function explode(p, dmg, radius, attacker, wname = 'Barrage', fromNade = false) {
  if (!fromNade) { spawnExplosionFx(p); sfx.explosion(1, p); }
  const mine = attacker === labelOf(P);
  for (const c of allCombatants()) {
    if (c.state !== 'alive' && c.state !== 'knocked') continue;
    if (labelOf(c) === attacker || (c === P && mine)) continue;
    const ch = chestOf(c, new V3()), dd = ch.distanceTo(p);
    if (dd >= radius) continue;
    let amt = dmg * (1 - dd / radius * 0.75);
    // cover blocks most of the blast
    const dir = ch.clone().sub(p); const len = dir.length(); dir.normalize();
    const h = world.raycast(p.clone().addScaledVector(dir, 0.15), dir, len - 0.3);
    if (h) amt *= 0.3;
    if (mine) {
      dmgNumber(ch, amt, '#ffb040', false);
      match.dmg += amt; addEvo(P, amt);
      if (mode === 'client') net.send({ t: 'hit', tk: c.kind === 'bot' ? 'b' : 'h', ti: c.id, dmg: amt, head: false, w: wname });
      else applyDamage(c, amt, false, attacker, p, wname);
    } else if (mode !== 'client') applyDamage(c, amt, false, attacker, p, wname);
  }
}

// =====================================================================
// Bot AI (host / solo only)
// =====================================================================
const _bEye = new V3(), _tC = new V3(), _dir = new V3();
function updateBot(b, dt) {
  const diff = DIFFS[match.cfg.diff];
  if (b.state === 'out') return;
  if (b.state === 'dead') { b.respawnT -= dt; if (b.respawnT <= 0) botSkydive(b, false); return; }
  if (b.state === 'sky') {
    // identical rules to the player holding W: dive speed from the look-down amount, max 52 m/s,
    // 35 m/s^2 acceleration, braking to 14 m/s below 25 m, glide speed 24 -> 10 m/s the harder you dive
    const dive = b.skyDive != null ? b.skyDive : 0.7;
    const gy = world.groundY(b.pos.x, b.pos.z, b.pos.y), alt = b.pos.y - gy;
    let vt = -lerp(18, 52, dive);
    if (alt < 25) vt = Math.max(vt, -14);
    b.vel.y = approach(b.vel.y, vt, 35 * dt);
    const hMax = lerp(24, 10, dive), tg = b.skyTarget || b.pos;
    const dx = tg.x - b.pos.x, dz = tg.z - b.pos.z, dist = Math.hypot(dx, dz);
    const sp = Math.min(hMax, dist * 0.9);
    b.vel.x = approach(b.vel.x, dist > 0.5 ? dx / dist * sp : 0, 14 * dt);
    b.vel.z = approach(b.vel.z, dist > 0.5 ? dz / dist * sp : 0, 14 * dt);
    if (Math.hypot(b.vel.x, b.vel.z) > 1) b.yaw = Math.atan2(-b.vel.x, -b.vel.z);
    b.skyK = approach(b.skyK || 0, 1, dt * 2.2); b.skyTilt = approach(b.skyTilt || 0, 0.3 + 0.7 * dive, dt * 2);
    b.wasGround = false;
    world.moveBody(b, dt);
    if (b.onGround) { b.state = 'alive'; b.seenT = 0; b.lootT = now + rand(5, 12); b.lootDone = false; b.lootTgt = null; }
    b.mesh.g.visible = true;
    poseChar(b, b.mesh, dt, 0, 0, 'sky', false);
    return;
  }
  const knocked = b.state === 'knocked';
  // ---- knocked logic: self revive once per life
  if (knocked) {
    b.bleed -= dt;
    if (!b.selfRevUsed) {
      b.reviveDelay -= dt;
      if (b.reviveDelay <= 0) {
        b.revT += dt;
        if (b.revT >= 5) { b.state = 'alive'; b.selfRevUsed = true; b.hp = 30; b.shield = 0; b.revT = 0; addFeed(`${b.name} ชุบตัวเองสำเร็จ`, ''); }
      }
    }
    if (b.bleed <= 0) { killBot(b, b.lastAttacker); return; }
  }
  // ---- target selection
  b.pickT -= dt;
  if (b.pickT <= 0) {
    b.pickT = rand(0.5, 0.9);
    let best = null, bd = 110;
    for (const c of allCombatants()) {
      if (c === b || !isTargetable(c)) continue;
      let d = c.pos.distanceTo(b.pos);
      if (c.kind !== 'bot') d *= 0.85;
      if (c.state === 'knocked') d *= 1.3;
      if (d < bd) { bd = d; best = c; }
    }
    if (best !== b.target) { b.target = best; b.seenT = 0; }
  }
  if (b.target && !isTargetable(b.target)) { b.target = null; b.canSee = false; }
  const T = b.target;
  _bEye.set(b.pos.x, b.pos.y + (knocked ? 0.5 : 1.55 - 0.45 * b.crouch), b.pos.z);
  b.thinkT -= dt;
  if (b.thinkT <= 0 && T) {
    b.thinkT = rand(0.12, 0.2);
    chestOf(T, _tC);
    const dist = _tC.distanceTo(_bEye);
    _dir.copy(_tC).sub(_bEye).normalize();
    const h = world.raycast(_bEye, _dir, dist);
    b.canSee = (!h || h.t >= dist - 0.3) && !smokeBlocks(_bEye, _tC);
    if (b.canSee) { b.lastSeenT = now; (b.lastSeenPos || (b.lastSeenPos = new V3())).copy(T.pos); }
  }
  if (!T) b.canSee = false;
  if (b.canSee) b.seenT += dt; else b.seenT = Math.max(0, b.seenT - dt * 2);
  if (!knocked && b.state === 'alive') botSkills(b, dt, T, diff);
  // ---- movement intent
  const spec = BOT_GUNS[b.gun];
  let mx = 0, mz = 0, speed = 4.4;
  let dist = 999;
  if (T) { dist = Math.hypot(T.pos.x - b.pos.x, T.pos.z - b.pos.z); }
  const looting = !knocked && now < b.lootT && now - b.lastHitT > 1.5;
  if (!looting && !b.lootDone && b.lootT > 0) { b.lootDone = true; if (Math.random() < 0.6) b.frags = randi(1, 2); if (Math.random() < 0.4) b.smokesN = 1; }
  if (knocked) {
    if (b.revT > 0) { mx = mz = 0; }
    else if (T) { mx = b.pos.x - T.pos.x; mz = b.pos.z - T.pos.z; speed = 1.3; }
  } else if (b.detourT > 0) {
    b.detourT -= dt; mx = b.detour.x; mz = b.detour.z; speed = 5.2;
  } else if (looting) {
    b.lootScan = (b.lootScan || 0) - dt;
    if (b.lootScan <= 0 || (b.lootTgt && !floorById.has(b.lootTgt.id))) { b.lootScan = 0.8; b.lootTgt = nearestFloorTo(b.pos, 30); }
    if (b.lootTgt) { mx = b.lootTgt.pos.x - b.pos.x; mz = b.lootTgt.pos.z - b.pos.z; speed = 5.5; if (Math.hypot(mx, mz) < 1.3) { takeFloorItem(b.lootTgt.id); b.lootTgt = null; } }
    else { mx = -b.pos.x; mz = -b.pos.z; speed = 3.5; }
    b.wantCrouch = false;
  } else if (T && b.canSee) {
    const nx = (T.pos.x - b.pos.x) / (dist || 1), nz = (T.pos.z - b.pos.z) / (dist || 1);
    const radial = dist > spec.range + 5 ? 1 : dist < spec.range - 6 ? -0.6 : 0;
    b.strafeT -= dt;
    if (b.strafeT <= 0) { b.strafeDir = Math.random() < 0.75 ? -b.strafeDir : b.strafeDir; b.strafeT = rand(diff.strafe[0], diff.strafe[1]); }
    mx = nx * radial + (-nz) * b.strafeDir * diff.strafeAmt;
    mz = nz * radial + nx * b.strafeDir * diff.strafeAmt;
    speed = radial > 0.5 ? 5.6 : 4.3;
    if (b.onGround && Math.random() < dt * diff.jumpy) b.vel.y = 6.8;
    if (diff.crouch) { b.crouchT -= dt; if (b.crouchT <= 0) { b.crouchT = rand(0.25, 0.9); b.wantCrouch = Math.random() < 0.35; } }
    else b.wantCrouch = false;
  } else if (T && b.wallhackT > now) {
    mx = T.pos.x - b.pos.x; mz = T.pos.z - b.pos.z; speed = 6.2;
    b.wantCrouch = false;
  } else if (T) {
    mx = T.pos.x + b.offset.x - b.pos.x; mz = T.pos.z + b.offset.z - b.pos.z; speed = 6.0;
    b.wantCrouch = false;
  } else {
    // wander toward center
    mx = ring.nx - b.pos.x + b.offset.x * 8; mz = ring.nz - b.pos.z + b.offset.z * 8; speed = 3.5;
    b.wantCrouch = false;
  }
  if (!knocked && b.detourT <= 0) { const rs = botRingSteer(b, !!(T && b.canSee && dist < 40)); if (rs) { mx = rs[0]; mz = rs[1]; speed = rs[2]; b.wantCrouch = false; } }
  else if (knocked && b.revT <= 0 && ringDist(b.pos) > -2) { mx = ring.cx - b.pos.x; mz = ring.cz - b.pos.z; speed = 1.3; }
  const ml = Math.hypot(mx, mz);
  if (ml > 0.001) { mx /= ml; mz /= ml; }
  b.crouch = approach(b.crouch, (b.wantCrouch && !knocked) ? 1 : 0, dt * 6);
  if (b.crouch > 0.5) speed *= 0.55;
  if (b.stimT > 0) speed *= 1.35;
  if (b.phaseT > 0) speed *= 1.5;
  const tvx = mx * speed, tvz = mz * speed;
  const acc = (b.onGround ? 32 : 6) * dt;
  b.vel.x = approach(b.vel.x, tvx, acc); b.vel.z = approach(b.vel.z, tvz, acc);
  b.vel.y -= 20 * dt; if (b.vel.y < -50) b.vel.y = -50;
  b.h = knocked ? 0.85 : 1.8 - 0.6 * b.crouch;
  b.wasGround = b.onGround;
  world.moveBody(b, dt);
  if (b.wallN && b.onGround && ml > 0.1 && !knocked && Math.random() < dt * 4) b.vel.y = 7;
  // stuck check
  b.stuckT += dt;
  if (b.stuckT > 0.8) {
    const moved = Math.hypot(b.pos.x - b.lastCheck.x, b.pos.z - b.lastCheck.z);
    if (moved < 0.5 && ml > 0.1 && !knocked) {
      const side = Math.random() < 0.5 ? -1 : 1;
      b.detour.set(-mz * side + mx * 0.3, 0, mx * side + mz * 0.3);
      b.detourT = rand(0.8, 1.5);
      if (b.onGround) b.vel.y = 7;
    }
    b.lastCheck.copy(b.pos); b.stuckT = 0;
  }
  if (b.pos.y < -20) { const s = randomSpawn(); b.pos.copy(s); b.vel.set(0, 0, 0); }
  // facing
  if (T && b.canSee) b.yaw = Math.atan2(-(T.pos.x - b.pos.x), -(T.pos.z - b.pos.z));
  else if (ml > 0.1) b.yaw = Math.atan2(-mx, -mz);
  // ---- shooting
  if (!knocked && !looting && T && b.canSee && diff.fire && b.seenT > diff.react && !(b.phaseT > 0)) {
    b.fireCd -= dt;
    if (b.fireCd <= 0) {
      if (b.burst <= 0) { b.burst = randi(spec.burst[0], spec.burst[1]); b.fireCd = rand(spec.pause[0], spec.pause[1]); }
      else { botShoot(b, T, dist, spec, diff); b.burst--; b.fireCd = 60 / spec.rpm; }
    }
  }
  b.aiming = !knocked && T === P && b.canSee && b.seenT > diff.react * 0.5;
  const bsp = Math.hypot(b.vel.x, b.vel.z);
  const moving = bsp > 0.5;
  b.moving = moving;
  poseChar(b, b.mesh, dt, bsp, b.crouch, b.state, bsp > 5.4 && !b.canSee);
}

// ---------------- bot skills: every legend's tactical + ultimate, and grenades ----------------
// difficulty scales how often bots use them (dummy never does)
const SKLOG = {};
function botSkills(b, dt, T, diff) {
  const skill = { dummy: 0, easy: 0.45, normal: 0.8, hard: 1, insane: 1.15 }[match.cfg.diff] || 0.8;
  if (b.stimT > 0) b.stimT -= dt;
  if (b.phaseT > 0) b.phaseT -= dt;
  if (b.droneT > 0) { b.droneT -= dt; b.hp = Math.min(100, b.hp + 6 * dt); }
  b.tacCd -= dt * skill; b.ultC = Math.min(100, b.ultC + dt * 1.4 * skill); b.nadeCd -= dt;
  if (!skill) return;
  const dist = T ? T.pos.distanceTo(b.pos) : 999;
  const hurt = now - b.lastHitT < 1.2, ehp = b.hp + b.shield;
  const id = b.legend.id;
  const tac = () => { b.tacCd = b.legend.tac.cd * rand(1, 1.4); SKLOG[id + '.Q'] = (SKLOG[id + '.Q'] || 0) + 1; };
  const ult = () => { b.ultC = 0; SKLOG[id + '.Z'] = (SKLOG[id + '.Z'] || 0) + 1; };
  // ---- tactical
  if (b.tacCd <= 0) {
    if (id === 'vex' && T && dist > 20 && dist < 45 && b.onGround) {           // grapple toward the fight
      const d = _v1.copy(T.pos).sub(b.pos).normalize();
      b.vel.set(d.x * 17, 7, d.z * 17); fxEvent('grapple', { p: A3(new V3(b.pos.x, b.pos.y + 1.4, b.pos.z)), q: A3(T.pos.clone().add(new V3(0, 1.5, 0))) }, labelOf(b)); tac();
    } else if (id === 'vex' && hurt && ehp < 60 && b.onGround) {              // grapple away
      const a = b.yaw + rand(-1, 1); b.vel.set(Math.sin(a) * 15, 7, Math.cos(a) * 15); tac();
    } else if (id === 'pulse' && T && !b.canSee && dist < 70) {                 // scan: track the target through walls
      b.wallhackT = now + 5; tac(); { const d = _v1.copy(T.pos).sub(b.pos).normalize(); fxEvent('scan', { p: A3(new V3(b.pos.x, b.pos.y + 1.4, b.pos.z)), d: A3(d) }, labelOf(b)); }
      if (T === P) toast('⚠ คุณถูกสแกน!', 1.4, 'bad');
    } else if (id === 'blitz' && T && b.canSee && dist < 35) {
      b.stimT = 6; b.hp = Math.max(1, b.hp - 10); tac(); fxEvent('stim', { p: A3(b.pos) }, labelOf(b));
    } else if (id === 'bastion' && hurt && ehp < 100) {
      botDome(b); tac();
    } else if (id === 'phase' && hurt && ehp < 55) {
      b.phaseT = 2.2; tac(); fxEvent('phase', { p: A3(b.pos) }, labelOf(b));
    } else if (id === 'mend' && b.hp < 70 && !b.canSee) {
      b.droneT = 10; tac(); fxEvent('drone', {}, labelOf(b));
    }
  }
  // ---- ultimate
  if (b.ultC >= 100) {
    if (id === 'vex' && T && dist < 30 && b.onGround) { fxEvent('pad', { p: A3(b.pos) }, labelOf(b)); b.vel.y = 16; sfx.padLaunch(b.pos); ult(); }
    else if (id === 'pulse' && T && dist < 120) { b.wallhackT = now + 12; ult(); fxEvent('overwatch', { p: A3(new V3(b.pos.x, b.pos.y + 1.4, b.pos.z)) }, labelOf(b)); if (T === P) toast('⚠ ศัตรูเปิด Overwatch — เห็นคุณทะลุกำแพง!', 2, 'bad'); }
    else if (id === 'blitz' && T && dist > 12 && dist < 70) { botStrike(b, T.pos.clone()); ult(); }
    else if (id === 'bastion' && T && b.canSee && dist < 30) { botWall(b, T); ult(); }
    else if (id === 'phase' && T && (dist > 14 || (hurt && ehp < 50))) { if (botBlink(b, T, dist > 14 ? 1 : -1)) ult(); }
    else if (id === 'mend' && b.hp < 60) {
      const p = b.pos.clone().add(new V3(rand(-3, 3), 0, rand(-3, 3)));
      const box = spawnLootBox(p, 0x40c080, false); box.dropLoot = supplyContents(); box.groundY = box.pos.y; box.pos.y += 60; box.falling = true; box.until = now + 180; ult();
      fxEvent('supply', { p: A3(new V3(p.x, box.groundY, p.z)) }, labelOf(b));
    }
  }
  // ---- grenades
  if (b.nadeCd <= 0 && T) {
    if (b.frags > 0 && !b.canSee && b.lastSeenPos && now - (b.lastSeenT || -99) < 4 && dist > 7 && dist < 30 && Math.random() < 0.5 * skill) {
      b.frags--; b.nadeCd = rand(6, 10); botThrow(b, 'frag', b.lastSeenPos.clone().add(new V3(rand(-1.5, 1.5), 0.3, rand(-1.5, 1.5))));
    } else if (b.smokesN > 0 && hurt && ehp < 45) {
      b.smokesN--; b.nadeCd = 8;
      const d = _v1.copy(T.pos).sub(b.pos).normalize();
      botThrow(b, 'smoke', b.pos.clone().addScaledVector(d, 4));
    }
  }
}
function botDome(b) { fxEvent('dome', { p: A3(b.pos.clone().add(new V3(0, 0.5, 0))) }, labelOf(b)); }
function botWall(b, T) {
  const d = _v1.copy(T.pos).sub(b.pos); d.y = 0; d.normalize();
  const alongX = Math.abs(d.x) > Math.abs(d.z);
  const c = b.pos.clone().add(alongX ? new V3(Math.sign(d.x) * 3, 0, 0) : new V3(0, 0, Math.sign(d.z) * 3));
  const gy = world.groundY(c.x, c.z, b.pos.y + 1.5);
  fxEvent('wall', { p: A3(new V3(c.x, gy, c.z)), ax: alongX ? 1 : 0 }, labelOf(b));
}
function botStrike(b, tgt) {
  tgt.y = world.groundY(tgt.x, tgt.z, tgt.y + 2);
  fxEvent('strike', { p: A3(tgt) }, labelOf(b));
  if (b.target === P || tgt.distanceTo(P.pos) < 20) toast('⚠ ปืนใหญ่กำลังถล่ม — หนีออกจากวงแดง!', 2, 'bad');
}
function botBlink(b, T, dirSign) {
  const d = _v1.copy(T.pos).sub(b.pos); d.y = 0; d.normalize().multiplyScalar(dirSign);
  for (let dist = 12; dist > 3; dist -= 1.5) {
    const x = b.pos.x + d.x * dist, z = b.pos.z + d.z * dist;
    const y = world.groundY(x, z, b.pos.y + 2);
    if (Math.abs(y - b.pos.y) < 3 && world.isFree(x - b.hw, y + 0.05, z - b.hw, b.hw * 2, b.h)) {
      const from = b.pos.clone();
      b.pos.set(x, y, z);
      fxEvent('blink', { p: A3(from), q: A3(b.pos) }, labelOf(b));
      return true;
    }
  }
  return false;
}
function botShoot(b, T, dist, spec, diff) {
  b.lastShotT = now; b.recoilT = 0.12;
  const muzzle = new V3(b.pos.x - Math.sin(b.yaw) * 0.55 + Math.cos(b.yaw) * 0.12, b.pos.y + 1.28 - 0.45 * b.crouch, b.pos.z - Math.cos(b.yaw) * 0.55 - Math.sin(b.yaw) * 0.12);
  const chest = chestOf(T, new V3());
  let acc = diff.acc * spec.acc;
  acc *= clamp(1 - Math.max(0, dist - spec.range) / (spec.range * 2.5), 0.15, 1);
  const tv = T.kind === 'local' ? P.vel : (T.vel || _v3.set(0, 0, 0));
  const ps = Math.hypot(tv.x, tv.z);
  if (ps > 7.5) acc *= 0.7; else if (ps > 5) acc *= 0.85;
  if (T.kind === 'local') { if (!P.onGround) acc *= 0.8; if (P.sliding) acc *= 0.8; if (P.h < 1.5) acc *= 0.92; }
  if (T.state === 'knocked') acc = Math.min(0.9, acc * 1.6);
  if (b.moving) acc *= 0.9;
  let hit = Math.random() < acc;
  let end = chest.clone();
  if (!hit) {
    end.add(new V3(rand(-1.3, 1.3), rand(-0.6, 1.0), rand(-1.3, 1.3)));
    end.sub(muzzle).multiplyScalar(1.3).add(muzzle);
  }
  // dome block
  for (const dm of ab.domes) {
    if ((muzzle.distanceTo(dm.pos) < dm.r) !== (chest.distanceTo(dm.pos) < dm.r)) {
      const dir = chest.clone().sub(muzzle).normalize();
      // approximate surface point
      let t0 = 0, t1 = muzzle.distanceTo(chest);
      const ins = muzzle.distanceTo(dm.pos) < dm.r;
      for (let k = 0; k < 10; k++) { const tm = (t0 + t1) / 2; const pp = muzzle.clone().addScaledVector(dir, tm); if ((pp.distanceTo(dm.pos) < dm.r) === ins) t0 = tm; else t1 = tm; }
      end = muzzle.clone().addScaledVector(dir, t0); hit = false; if (dm.fxo) dm.fxo.hit();
      spawnPuff(end, 0x80c0ff, 0.15, 0.2);
      break;
    }
  }
  spawnTracer(muzzle, end, 0xff7040, 0.06, 0.022);
  if (!hit && T.kind === 'local' && Math.random() < 0.6) sfx.whiz(chest.clone().lerp(end, 0.12));
  const camD = muzzle.distanceTo(camera.position);
  if (camD < 250) sfx.shot(spec.snd, 0.8, muzzle);
  if (mode === 'host') match.tr.push([r2(muzzle.x), r2(muzzle.y), r2(muzzle.z), r2(end.x), r2(end.y), r2(end.z), spec.snd]);
  if (hit) {
    const hs = { dummy: 0, easy: 0.05, normal: 0.09, hard: 0.13, insane: 0.18 }[match.cfg.diff] || 0.09;
    const zr = Math.random(), zHead = zr < hs, zLimb = !zHead && zr > 0.68;
    applyDamage(T, spec.dmg * diff.dmg * (zHead ? 1.5 : zLimb ? LIMB_MULT : 1), zHead, labelOf(b), b.pos, WEAPONS[spec.drop].name);
  }
}
// footsteps of other characters (3D positional, audible ~40m)
function charSteps(c, dt) {
  if (!c._sp) { c._sp = c.pos.clone(); c._sd = 0; return; }
  const dx = c.pos.x - c._sp.x, dz = c.pos.z - c._sp.z, dy = c.pos.y - c._sp.y;
  const d = Math.hypot(dx, dz);
  c._sp.copy(c.pos);
  if (c.state !== 'alive' || d > 3 || Math.abs(dy) > 0.5 || c.falling) { c._sd = 0; return; }
  const spd = d / Math.max(dt, 1e-4);
  if (spd < 1.2) return;
  c._sd += d;
  const stride = spd > 6 ? 2.1 : 1.6;
  if (c._sd < stride) return;
  c._sd = 0;
  const cd = c.pos.distanceTo(camera.position);
  if (cd > 40) return;
  const crouch = (c.crouch || 0) > 0.5 || (c.h && c.h < 1.5);
  sfx.step(c.pos, crouch ? 0.3 : spd > 6 ? 1 : 0.65, spd > 6, c.legend && c.legend.id);
}
function panOf(p) {
  const rel = _v3.copy(p).sub(camera.position);
  const rx = Math.cos(P ? P.yaw : 0), rz = -Math.sin(P ? P.yaw : 0);
  const l = rel.length() || 1;
  return clamp((rel.x * rx + rel.z * rz) / l, -1, 1) * 0.8;
}

// visuals for every character each frame (reveal, hp bars)
function updateCharVisuals(dt) {
  const showBars = P && P.legend.id === 'pulse';
  for (const c of [...bots, ...humans.values()]) {
    const m = c.mesh;
    charSteps(c, dt);
    const vis = c.state === 'alive' || c.state === 'knocked' || c.state === 'sky';
    m.g.visible = vis;
    if (c.state === 'sky' && c.legend) { const d2 = c.pos.distanceToSquared(camera.position); if (d2 < 260 * 260) skyTrails.emit(labelOf(c), c.pos, c.legend.id, d2 < 70 * 70); }
    m.xray.visible = !!(vis && c.revealT > now);
    const phased = !!(vis && (c.phaseT > 0 || c.phase));   // must be a real boolean: visible = undefined still renders
    if (m.ghost) { m.ghost.visible = phased; m.r.hips.visible = !phased && m.r.hips.visible; if (phased) { m.ghost.scale.setScalar(1 + Math.sin(now * 20) * 0.04); phaseGhostMat.opacity = 0.28 + Math.sin(now * 13) * 0.1; } }
    if (vis && c.stimT > 0 && c.moving && (c._trailT = (c._trailT || 0) - dt) <= 0) { c._trailT = 0.07; fx.stimTrail(c.pos); }
    const recent = now - c.lastHitT < 3;
    const barOn = vis && c.state !== 'sky' && (recent || (showBars && c.revealT > now) || (showBars && c.pos.distanceTo(camera.position) < 60));
    m.bar.visible = barOn && c.kind === 'bot';
    if (m.bar.visible) {
      m.bar.position.set(c.pos.x, c.pos.y + (c.state === 'knocked' ? 1.1 : 2.15), c.pos.z);
      m.bar.quaternion.copy(camera.quaternion);
      if (c.state === 'knocked') {
        m.shFill.scale.x = 0.0001; m.hpFill.scale.x = Math.max(0.0001, 0.9 * c.knockHP / 100); m.hpFill.material.color.setHex(0xff4040);
      } else {
        m.shFill.scale.x = Math.max(0.0001, 0.9 * c.shield / c.shieldMax);
        m.shFill.material.color.set(SHIELD_COLORS[c.shieldMax] || '#b05cff');
        m.hpFill.scale.x = Math.max(0.0001, 0.9 * Math.max(0, c.hp) / 100); m.hpFill.material.color.setHex(0xffffff);
      }
    }
  }
}

// =====================================================================
// Networking
// =====================================================================
let net = null;
const lobby = { players: [], ips: [], port: 7777, code: '', online: false, pw: '' };
let pendingJoin = null; // { code, pw, name } chosen in the room browser

function netConnect(url, onOpen) {
  const ws = new WebSocket(url);
  const n = { ws, send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, close: () => { try { ws.close(); } catch (e) { } } };
  ws.onopen = () => onOpen(n);
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (err) { return; } onNet(m); };
  ws.onclose = () => {
    if (net === n) {
      net = null;
      if (mode === 'client') { if (state === 'playing' || state === 'paused') { toast('หลุดจากห้อง', 3, 'bad'); } setLobbyStatus('การเชื่อมต่อถูกตัด'); }
      if (mode === 'host' && lobby.online) { if (state === 'playing' || state === 'paused') toast('หลุดจากเซิร์ฟเวอร์ — เพื่อนจะหลุดจากห้อง', 4, 'bad'); setLobbyStatus('หลุดจากเซิร์ฟเวอร์ ลองสร้างห้องใหม่'); }
    }
  };
  ws.onerror = () => { setLobbyStatus(lobby.online ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — เช็คอินเทอร์เน็ต แล้วลองใหม่' : 'เชื่อมต่อไม่สำเร็จ — ตรวจ IP/Port และ Firewall'); };
  return n;
}

// online room through the free relay server
function hostOnline() {
  mode = 'host'; lobby.online = true; lobby.code = ''; lobby.ips = [];
  myId = 0;
  lobby.players = [{ id: 0, name: settings.name, legend: loadout.legend }];
  const room = { name: settings.roomName || ('ห้องของ ' + settings.name), pw: settings.roomPw || '', host: settings.name, ver: GAME_VER, diff: loadout.diff, total: loadout.total };
  lobby.pw = room.pw;
  setLobbyStatus('กำลังสร้างห้องบนเซิร์ฟเวอร์...');
  showLobby();
  net = netConnect(srv.ws + '/host', (n) => n.send({ t: 'hello-host', room }));
}
// online join by room code
function joinOnline(code, pw) {
  mode = 'client'; lobby.online = true; lobby.code = code.toUpperCase(); lobby.ips = [];
  setLobbyStatus('กำลังเข้าห้อง ' + lobby.code + ' ...');
  lobby.players = [];
  showLobby();
  net = netConnect(srv.ws + '/join/' + lobby.code, (n) => n.send({ t: 'join', name: settings.name, legend: loadout.legend, ver: GAME_VER, pw: pw || '' }));
}
function broadcastLobby() {
  if (mode !== 'host' || !net) return;
  net.send({ t: 'lobby', players: lobby.players, cfg: { diff: loadout.diff, total: loadout.total } });
  renderLobby({ diff: loadout.diff, total: loadout.total });
}
function netFeed(text) {
  if (mode === 'solo') addFeed(text, 'me');
  else if (mode === 'host') { addFeed(text, 'me'); net && net.send({ t: 'feed', text }); }
  else net && net.send({ t: 'feed', text });
}
function addFeedNet(text, cls) { addFeed(text, cls); if (mode === 'host' && net) net.send({ t: 'feed', text }); }

function ensureHuman(id, name, legend) {
  let h = humans.get(id);
  if (!h) {
    const L = legendOf(legend);
    h = { kind: 'human', id, name: name || ('Player' + id), legend: L, pos: new V3(0, -50, 0), tpos: new V3(0, -50, 0), vel: new V3(), yaw: 0, tyaw: 0, pitch: 0, h: 1.8, state: 'sky', phase: false, lives: 3, revealT: 0, lastHitT: -9 };
    h.mesh = makeCharMesh({ legend: L.id, paint: hexOf(L.color), accent: 0xe8fbff }, h.name);
    humans.set(id, h);
  }
  return h;
}

const STATE_CODES = ['sky', 'alive', 'knocked', 'dead', 'out'];
function onNet(m) {
  switch (m.t) {
    case 'welcome': myId = m.id; if (P) P.id = myId; if (mode === 'host' && lobby.online) showLobby(); break;
    case 'room': lobby.code = m.code; break;
    // ---------- host receives ----------
    case 'join':
      if (mode !== 'host') break;
      if (state !== 'menu' && match) { net.send({ t: 'reject', to: m.from, msg: 'เกมเริ่มไปแล้ว' }); break; }
      if (m.ver !== GAME_VER) { net.send({ t: 'reject', to: m.from, msg: 'เวอร์ชันไม่ตรงกัน: ห้องนี้ใช้ v' + GAME_VER + ' แต่คุณใช้ v' + (m.ver || 'เก่า') + ' — โหลดเวอร์ชันเดียวกันก่อนนะ' }); break; }
      lobby.players = lobby.players.filter((p) => p.id !== m.from);
      lobby.players.push({ id: m.from, name: String(m.name || 'Player').slice(0, 16), legend: m.legend });
      broadcastLobby();
      break;
    case 'leave':
      if (mode !== 'host') break;
      lobby.players = lobby.players.filter((p) => p.id !== m.from);
      { const h = humans.get(m.from); if (h) { disposeChar(h.mesh); humans.delete(m.from); addFeedNet(`${h.name} ออกจากห้อง`, ''); } }
      broadcastLobby();
      break;
    case 'st': {
      if (mode !== 'host' || !match) break;
      const h = ensureHuman(m.from, m.name, m.legend);
      h.tpos.set(m.x, m.y, m.z); h.tyaw = m.yaw; h.pitch = m.pitch; h.h = m.h; h.state = STATE_CODES[m.s] || 'alive'; h.phase = !!m.ph; h.lives = m.lv;
      h.vel.set(m.vx || 0, 0, m.vz || 0);
      if (m.tr) for (const t of m.tr) { t[7] = m.from; match.tr.push(t); drawRemoteShot(t); }
      break;
    }
    case 'hit': {
      if (mode !== 'host' || !match) break;
      const atk = 'h' + m.from;
      const src = humans.get(m.from);
      const from = src ? src.pos : new V3();
      if (m.tk === 'b') { const b = bots[m.ti]; if (b) applyDamage(b, m.dmg, m.head, atk, from, m.w); }
      else if (m.ti === myId) damageLocal(m.dmg, from, atk, m.w, m.head);
      else { const h = humans.get(m.ti); if (h) applyDamage(h, m.dmg, m.head, atk, from, m.w); }
      break;
    }
    case 'credit':
      if (m.to === myId || m.to === undefined) creditLocal(m.kind);
      else if (mode === 'host' && net) net.send({ t: 'credit', to: m.to, kind: m.kind });
      break;
    case 'fd':
      if (!match) break;
      if (!floorById.has(m.id)) addFloorItem(m.k, m.key, m.n, m.p[0], m.p[1], m.p[2], m.mag, m.id);
      if (mode === 'host' && m.from !== undefined && net) net.send(m);
      break;
    case 'pk':
      removeFloorItem(m.id);
      if (mode === 'host' && m.from !== undefined && net) net.send({ t: 'pk', id: m.id });
      break;
    case 'feed':
      addFeed(m.text, '');
      if (mode === 'host' && m.from !== undefined && net) net.send({ t: 'feed', text: m.text });
      break;
    // ---------- client receives ----------
    case 'lobby':
      lobby.players = m.players; renderLobby(m.cfg); setLobbyStatus('เชื่อมต่อแล้ว');
      break;
    case 'reject':
      if (mode === 'host' && m.msg === 'retry') { if (net) net.close(); net = null; hostOnline(); break; }
      setLobbyStatus('เข้าไม่ได้: ' + m.msg);
      if (mode === 'client' && net && !m.pw) { const n = net; net = null; n.close(); }
      if (m.pw && mode === 'client' && lobby.online) { const code = lobby.code; quitToMenu(); openOnline(); askPassword({ code, name: 'ห้อง ' + code }, m.msg); }
      break;
    case 'start':
      if (mode !== 'client') break;
      loadout.diff = m.cfg.diff;
      startMatch(m.cfg);
      for (const p of m.players) if (p.id !== myId) ensureHuman(p.id, p.name, p.legend);
      break;
    case 'snap': if (mode === 'client' && match) applySnap(m); break;
    case 'dmg':
      if (mode === 'client' && match) { if (m.ah) lastBotHP.set(m.by, m.ah); damageLocal(m.amt, new V3(m.fx, m.fy, m.fz), m.by, m.w, !!m.hd); }
      break;
    case 'end':
      if (match) endMatch(m.winner === myId, m.name, true);
      break;
    case 'nade': {
      // someone else's grenade: visual copy (damage is dealt by the thrower's own machine)
      if (!match || !P) break;
      if (m.by === labelOf(P)) break;
      spawnNade(m.k, new V3(m.p[0], m.p[1], m.p[2]), new V3(m.v[0], m.v[1], m.v[2]), m.by, false);
      if (mode === 'host') net.send(m);
      break;
    }
    case 'fx': {
      if (!match || !P) break;
      if (m.o === labelOf(P)) break;
      playFx(m.k, m, m.o);
      if (mode === 'host' && m.from !== undefined) net.send(m);   // relay a friend's skill to everyone else
      break;
    }
    case 'bfx': {
      if (mode !== 'client' || !match) break;
      const p = new V3(m.p[0], m.p[1], m.p[2]);
      if (m.k === 'dome') { const mesh = new THREE.Mesh(G.sphere, new THREE.MeshLambertMaterial({ color: 0x7db8ff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, emissive: 0x2050a0 })); mesh.scale.setScalar(4.5); mesh.position.copy(p); scene.add(mesh); ab.domes.push({ pos: p, r: 4.5, until: now + 12, mesh }); }
      else if (m.k === 'wall') { const box = world.addBox(p.x, p.y, p.z, m.ax ? 0.5 : 5, 2.4, m.ax ? 5 : 0.5, 0x5a6bd0); ab.walls.push({ box, until: now + 25 }); }
      else if (m.k === 'strike') { const mesh = new THREE.Mesh(new THREE.RingGeometry(6.5, 7, 40), new THREE.MeshBasicMaterial({ color: 0xff3020, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })); mesh.rotation.x = -Math.PI / 2; mesh.position.copy(p).add(new V3(0, 0.1, 0)); scene.add(mesh); ab.strikes.push({ pos: p, t: 0, n: 0, mesh, visualOnly: true }); }
      else if (m.k === 'boom') { spawnExplosionFx(p); sfx.explosion(1, p); }
      break;
    }
    case 'relobby':
      if (mode === 'client' && (match || state !== 'menu')) returnToLobby();
      break;
    case 'closed':
      if (mode === 'client') { toast('โฮสต์ปิดห้องแล้ว', 3, 'bad'); setLobbyStatus('โฮสต์ปิดห้องแล้ว'); }
      break;
  }
}

function drawRemoteShot(t) {
  const a = new V3(t[0], t[1], t[2]), b = new V3(t[3], t[4], t[5]);
  spawnTracer(a, b, 0xffa060, 0.05, 0.022);
  const d = a.distanceTo(camera.position);
  if (d < 250 && t[6]) sfx.shot(t[6], 0.8, a);
}

// host -> clients snapshot
function sendSnap() {
  const bs = bots.map((b) => [r2(b.pos.x), r2(b.pos.y), r2(b.pos.z), r2(b.yaw), r2(b.crouch), STATE_CODES.indexOf(b.state), Math.round(b.hp), Math.round(b.shield), b.shieldMax, b.lives, Math.round(b.knockHP), b.color, LEGEND_IDS.indexOf(b.legend.id), b.phaseT > 0 ? 1 : 0, now - (b.lastShotT || -9) < 0.1 ? 1 : 0]);
  const pl = [[myId, r2(P.pos.x), r2(P.pos.y), r2(P.pos.z), r2(P.yaw), r2(P.h), STATE_CODES.indexOf(P.state), P.phaseT > 0 ? 1 : 0, P.name, P.legend.id, P.lives]];
  for (const h of humans.values()) pl.push([h.id, r2(h.tpos.x), r2(h.tpos.y), r2(h.tpos.z), r2(h.tyaw), r2(h.h), STATE_CODES.indexOf(h.state), h.phase ? 1 : 0, h.name, h.legend.id, h.lives]);
  net.send({ t: 'snap', b: bs, p: pl, tr: match.tr.slice(-60), rt: r2(match.time) });
  match.tr = [];
}
function applySnap(m) {
  if (m.rt !== undefined && Math.abs(match.time - m.rt) > 0.5) match.time = m.rt;
  // bots
  for (let i = 0; i < m.b.length; i++) {
    const d = m.b[i];
    let b = bots[i];
    if (!b) { b = createBot(i, { color: d[11], legend: LEGEND_IDS[d[12]] || 'vex' }); b.puppet = true; bots[i] = b; b.pos.set(d[0], d[1], d[2]); }
    b.phase = !!d[13]; if (d[14]) b.recoilT = 0.12;
    const prev = b.state;
    b.tpos.set(d[0], d[1], d[2]); b.tyaw = d[3]; b.crouch = d[4]; b.state = STATE_CODES[d[5]];
    if (b.hp > d[6] || b.shield > d[7]) b.lastHitT = now;
    b.hp = d[6]; b.shield = d[7]; b.shieldMax = d[8]; b.lives = d[9]; b.knockHP = d[10];
    if ((prev === 'alive' || prev === 'knocked') && (b.state === 'dead' || b.state === 'out')) spawnDeathDrop(b.pos.clone(), b.color, botContents(b), b.name, b.yaw);
    if (b.state === 'sky' && prev !== 'sky') b.pos.copy(b.tpos);
  }
  // humans
  for (const d of m.p) {
    if (d[0] === myId) continue;
    const h = ensureHuman(d[0], d[8], d[9]);
    h.tpos.set(d[1], d[2], d[3]); h.tyaw = d[4]; h.h = d[5];
    const ns = STATE_CODES[d[6]];
    if (h.state === 'sky' && ns !== 'sky') h.pos.copy(h.tpos);
    h.state = ns; h.phase = !!d[7]; h.lives = d[10];
  }
  if (m.tr) for (const t of m.tr) if (t[7] !== myId) drawRemoteShot(t);
}
function updatePuppets(dt) {
  const k = 1 - Math.exp(-dt * 14);
  const list = mode === 'client' ? [...bots, ...humans.values()] : [...humans.values()];
  for (const c of list) {
    if (c.pos.distanceTo(c.tpos) > 15) c.pos.copy(c.tpos);
    const ox = c.pos.x, oz = c.pos.z;
    c.pos.lerp(c.tpos, k);
    let dy = c.tyaw - c.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    c.yaw += dy * k;
    const sp = Math.hypot(c.pos.x - ox, c.pos.z - oz) / Math.max(dt, 1e-4);
    if (c.kind === 'human') c.vel.set((c.pos.x - ox) / Math.max(dt, 1e-4), 0, (c.pos.z - oz) / Math.max(dt, 1e-4));
    const cr = c.kind === 'bot' ? c.crouch : clamp((1.8 - (c.h || 1.8)) / 0.65, 0, 1);
    poseChar(c, c.mesh, dt, sp, cr, c.state, sp > 6.2);
    if (c.mesh.tag) c.mesh.tag.visible = c.state === 'alive' || c.state === 'knocked';
  }
}
function netTick(dt) {
  if (!net || !match) return;
  if (mode === 'host') {
    match.snapT -= dt;
    if (match.snapT <= 0) { match.snapT = 1 / 15; sendSnap(); }
  } else if (mode === 'client') {
    match.stT -= dt;
    if (match.stT <= 0) {
      match.stT = 1 / 20;
      net.send({ t: 'st', name: P.name, legend: P.legend.id, x: r2(P.pos.x), y: r2(P.pos.y), z: r2(P.pos.z), yaw: r2(P.yaw), pitch: r2(P.pitch), h: r2(P.h), s: STATE_CODES.indexOf(P.state), ph: P.phaseT > 0 ? 1 : 0, lv: P.lives, vx: r2(P.vel.x), vz: r2(P.vel.z), tr: match.tr.length ? match.tr.splice(0) : undefined });
    }
  }
}
function checkWin() {
  if (mode === 'client' || !match || match.final || match.champ) return;
  if (match.time < 5) return;
  const alive = allCombatants().filter((c) => c.state !== 'out');
  if (alive.length <= 1) {
    const w = alive[0];
    const wid = w ? (w.kind === 'bot' ? -1 : w.id) : -1;
    const wname = w ? w.name : '';
    if (mode === 'host' && net) net.send({ t: 'end', winner: wid, name: wname });
    endMatch(w === P, wname, true);
  }
}

// =====================================================================
// Ring (shrinking safe zone) - deterministic from match seed so host & clients agree
// =====================================================================
// each round: wait (s), shrink (s), radius at end, damage/sec outside
const RING_ROUNDS = [
  // ~700 m island: wide first circles, time to rotate between towns
  { wait: 80, shrink: 60, r: 260, dmg: 2 },
  { wait: 60, shrink: 48, r: 165, dmg: 3 },
  { wait: 46, shrink: 38, r: 100, dmg: 5 },
  { wait: 34, shrink: 28, r: 55, dmg: 8 },
  { wait: 26, shrink: 22, r: 24, dmg: 12 },
  { wait: 20, shrink: 18, r: 0, dmg: 20 },
];
const RING_START_R = 420; // covers the whole island
const ring = { stages: [], cx: 0, cz: 0, r: RING_START_R, nx: 0, nz: 0, nr: RING_START_R, idx: 0, phase: 'wait', left: 0, dmg: 0, tickT: 0, outside: false };
// storm walls: a curtain rising from the ground that fades out with height (a tall hard-edged tube
// looked like a dark lid over the sky from inside)
const ringFade = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 128; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); return new THREE.CanvasTexture(c); })();
const ringMat = new THREE.MeshBasicMaterial({ color: 0xff3d5a, transparent: true, opacity: 0.32, alphaMap: ringFade, side: THREE.DoubleSide, depthWrite: false, fog: false });
const ringMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 140, 128, 1, true), ringMat);
ringMesh.position.y = 50; ringMesh.visible = false; ringMesh.renderOrder = 5;
scene.add(ringMesh);
const ringNextMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, alphaMap: ringFade, side: THREE.DoubleSide, depthWrite: false, fog: false });
const ringNextMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 60, 128, 1, true), ringNextMat);
ringNextMesh.position.y = 20; ringNextMesh.visible = false;
scene.add(ringNextMesh);

function initRing(seed) {
  const R = World.mulberry32((seed || 1) ^ 0x5a17);
  // pick where the match ends (a random named place), then build the circles backwards from it:
  // every circle contains the next one, and the first contains the second
  const locs = (world.locations && world.locations.length) ? world.locations : [{ name: 'CENTER', x: 0, z: 0, r: 40 }];
  const end = locs[Math.floor(R() * locs.length)];
  const n = RING_ROUNDS.length, cs = new Array(n + 1);
  const ea = R() * Math.PI * 2, ed = R() * end.r * 0.5;
  cs[n] = { x: end.x + Math.cos(ea) * ed, z: end.z + Math.sin(ea) * ed, r: 0 };
  for (let i = n - 1; i >= 1; i--) {
    const r = RING_ROUNDS[i - 1].r, nx = cs[i + 1], slack = r - nx.r;
    let best = null;
    for (let k = 0; k < 30 && !best; k++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * slack * 0.85, x = nx.x + Math.cos(a) * d, z = nx.z + Math.sin(a) * d;
      if (Math.hypot(x, z) <= RING_START_R - r && (!world.island || world.island.inside(x, z, -Math.min(r * 0.6, 120)))) best = { x, z, r };
    }
    cs[i] = best || { x: nx.x * 0.7, z: nx.z * 0.7, r };
  }
  cs[0] = { x: 0, z: 0, r: RING_START_R };
  ring.stages = cs; ring.endName = end.name;
  ring.tickT = 0; ring.outside = false;
  computeRing(0);
}
// pure function of match time
function computeRing(t) {
  let acc = 0;
  for (let i = 0; i < RING_ROUNDS.length; i++) {
    const rd = RING_ROUNDS[i], a = ring.stages[i], b = ring.stages[i + 1];
    ring.idx = i; ring.nx = b.x; ring.nz = b.z; ring.nr = b.r; ring.dmg = rd.dmg;
    if (t < acc + rd.wait) { ring.phase = 'wait'; ring.left = acc + rd.wait - t; ring.cx = a.x; ring.cz = a.z; ring.r = a.r; ring.dmg = i === 0 ? 1 : RING_ROUNDS[i - 1].dmg; return; }
    acc += rd.wait;
    if (t < acc + rd.shrink) {
      const k = (t - acc) / rd.shrink;
      ring.phase = 'shrink'; ring.left = acc + rd.shrink - t;
      ring.cx = lerp(a.x, b.x, k); ring.cz = lerp(a.z, b.z, k); ring.r = lerp(a.r, b.r, k); return;
    }
    acc += rd.shrink;
  }
  const last = ring.stages[ring.stages.length - 1];
  ring.phase = 'closed'; ring.left = 0; ring.cx = last.x; ring.cz = last.z; ring.r = last.r; ring.dmg = RING_ROUNDS[RING_ROUNDS.length - 1].dmg; ring.idx = RING_ROUNDS.length;
}
function ringDist(p) { return Math.hypot(p.x - ring.cx, p.z - ring.cz) - ring.r; } // >0 = outside
function inNextRing(x, z, margin = 0) { return Math.hypot(x - ring.nx, z - ring.nz) <= ring.nr - margin; }

// ring damage ignores shields (like other BR games)
function ringHurtLocal(amt) {
  if (!P || P.phaseT > 0) return;
  if (P.state === 'alive') {
    P.hp -= amt; P.lastAttacker = 'ring'; logDamage('ring', amt, 'วงบีบ', false, null);
    if (P.hp <= 0) knockLocal('ring');
  } else if (P.state === 'knocked') {
    P.knockHP -= amt; logDamage('ring', amt, 'วงบีบ', false, null);
    if (P.knockHP <= 0) killLocal('ring');
  } else return;
  P.dmgFlash = 0.2; sfx.ringHurt();
}
function ringHurtBot(b, amt) {
  if (b.state === 'alive') { b.hp -= amt; if (b.hp <= 0) knockBot(b, b.lastAttacker && now - b.lastHitT < 8 ? b.lastAttacker : 'ring'); }
  else if (b.state === 'knocked') { b.knockHP -= amt; if (b.knockHP <= 0) killBot(b, b.lastAttacker && now - b.lastHitT < 8 ? b.lastAttacker : 'ring'); }
}

let ringPrevIdx = -1, ringPrevPhase = '';
function updateRing(dt) {
  computeRing(match.time);
  ringMesh.visible = true;
  ringMesh.position.x = ring.cx; ringMesh.position.z = ring.cz;
  ringMesh.scale.set(Math.max(0.1, ring.r), 1, Math.max(0.1, ring.r));
  ringNextMesh.visible = ring.phase !== 'closed' && ring.nr > 0;
  ringNextMesh.position.x = ring.nx; ringNextMesh.position.z = ring.nz;
  ringNextMesh.scale.set(Math.max(0.1, ring.nr), 1, Math.max(0.1, ring.nr));
  ringMat.opacity = 0.22 + Math.sin(now * 3) * 0.04;
  // announcements
  if (ring.idx !== ringPrevIdx || ring.phase !== ringPrevPhase) {
    if (ringPrevIdx >= 0) {
      if (ring.phase === 'wait') toast('วงรอบที่ ' + (ring.idx + 1) + ' — วงถัดไปถูกกำหนดแล้ว (ดูแผนที่) จะบีบใน ' + Math.ceil(ring.left) + ' วิ', 3, 'bad');
      else if (ring.phase === 'shrink') sfx.ringWarn(), toast('⚠ วงกำลังบีบ! ดาเมจนอกวง ' + ring.dmg + '/วิ', 2.5, 'bad');
      else if (ring.phase === 'closed') toast('วงปิดสนิทแล้ว!', 2.5, 'bad');
    }
    ringPrevIdx = ring.idx; ringPrevPhase = ring.phase;
  }
  ring.tickT -= dt;
  const tick = ring.tickT <= 0;
  if (tick) ring.tickT = 1;
  ring.outside = !!P && (P.state === 'alive' || P.state === 'knocked') && ringDist(P.pos) > 0;
  if (!tick) return;
  if (ring.outside && !match.champ) ringHurtLocal(ring.dmg);
  if (P && P.state === 'alive' && P.onGround && P.pos.y < 0.6 && !match.champ && world.lava && world.lava.some(([lx, lz, lr]) => Math.hypot(P.pos.x - lx, P.pos.z - lz) < lr)) { ringHurtLocal(8); toast('ลาวา! ออกไปเร็ว', 0.8, 'bad'); }
  if (mode !== 'client') for (const b of bots) if ((b.state === 'alive' || b.state === 'knocked') && ringDist(b.pos) > 0) ringHurtBot(b, ring.dmg);
}

// a point inside the safe zone (used for respawn / skydive)
function ringSpawnPoint() {
  const cands = world.spawns.filter((s) => inNextRing(s.x, s.z, 3) && ringDist(s) < -3);
  if (cands.length) return pick(cands).clone();
  const cands2 = world.spawns.filter((s) => ringDist(s) < -2);
  if (cands2.length) return pick(cands2).clone();
  const a = Math.random() * Math.PI * 2, d = Math.random() * Math.max(0, ring.r - 1);
  return new V3(ring.cx + Math.cos(a) * d, 0.02, ring.cz + Math.sin(a) * d);
}

// bots: steer into the zone. returns [mx, mz, speed] or null
function botRingSteer(b, fighting) {
  if (!match) return null;
  const out = ringDist(b.pos);
  const dc = Math.hypot(b.pos.x - ring.cx, b.pos.z - ring.cz);
  if (out > -3) return [ring.cx - b.pos.x + b.offset.x, ring.cz - b.pos.z + b.offset.z, 6.2]; // outside / at edge: run in, even mid-fight
  if (fighting) return null;
  const dn = Math.hypot(b.pos.x - ring.nx, b.pos.z - ring.nz);
  const urgent = ring.phase === 'shrink' || ring.left < 25;
  if (dn > ring.nr * 0.8 && (urgent || dc > ring.r * 0.7)) return [ring.nx - b.pos.x + b.offset.x * 2, ring.nz - b.pos.z + b.offset.z * 2, urgent ? 6 : 4.5];
  return null;
}

// minimap: 170px, whole map, current ring (red), next ring (white), you (arrow)
const mm = { cv: null, ctx: null };
// one top-down render of the whole island (after the world is built) — used by the minimap and the M map
const MAPI = { img: null, ext: 0, px: 2048 };
function buildMapImage() {
  const ext = MAPI.ext = (world.island ? world.island.EXT : world.half) + 30, S = MAPI.px;
  const cam = new THREE.OrthographicCamera(-ext, ext, ext, -ext, 1, 1500);
  cam.position.set(0, 800, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
  const rt = new THREE.WebGLRenderTarget(S, S);
  const fog = scene.fog; scene.fog = null;
  const hidden = []; scene.traverse((o) => { if ((o.isPoints || o.isSprite || (o.material && o.material.blending === THREE.AdditiveBlending) || (o.geometry && o.geometry.type === 'SphereGeometry' && o.geometry.parameters.radius > 500)) && o.visible) { hidden.push(o); o.visible = false; } });
  // flat, bright light from above for a readable map (shadows off for the capture)
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 2.6), top = new THREE.DirectionalLight(0xfff4e8, 1.6); top.position.set(120, 400, 80); scene.add(hemi, top);
  const sunI = sun.intensity, sunSh = sun.castShadow; sun.intensity = 0.4; sun.castShadow = false;
  const oldTgt = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.setClearColor(0x0b0f14, 1); renderer.clear(); renderer.render(scene, cam);
  const buf = new Uint8Array(S * S * 4); renderer.readRenderTargetPixels(rt, 0, 0, S, S, buf); renderer.setRenderTarget(oldTgt);
  for (const o of hidden) o.visible = true; scene.fog = fog; rt.dispose();
  scene.remove(hemi, top); hemi.dispose(); top.dispose(); sun.intensity = sunI; sun.castShadow = sunSh;
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'); const im = g.createImageData(S, S);
  for (let y = 0; y < S; y++) im.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);   // flip vertically
  { const lut = new Uint8Array(256); for (let i = 0; i < 256; i++) lut[i] = Math.round(255 * Math.pow(i / 255, 0.62)); const d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; } }   // lift the dark ground
  g.putImageData(im, 0, 0);
  { const tmp = document.createElement('canvas'); tmp.width = tmp.height = S; const tg = tmp.getContext('2d'); tg.filter = 'brightness(1.35) contrast(1.12) saturate(1.15)'; tg.drawImage(cv, 0, 0); g.clearRect(0, 0, S, S); g.drawImage(tmp, 0, 0); }
  // map look: lift shadows a little, then draw the shore line + darken the sea/cliffs outside it
  if (world.island) {
    const k = S / (2 * ext), P2 = (x) => (x + ext) * k, pts = world.island.outline(240);
    g.save(); g.beginPath(); g.rect(0, 0, S, S); pts.forEach(([x, z], i) => (i ? g.lineTo(P2(x), P2(z)) : g.moveTo(P2(x), P2(z)))); g.closePath();
    g.fillStyle = 'rgba(8,10,14,0.55)'; g.fill('evenodd'); g.restore();
    g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(P2(x), P2(z)) : g.moveTo(P2(x), P2(z)))); g.closePath(); g.strokeStyle = 'rgba(255,220,170,0.5)'; g.lineWidth = 3; g.stroke();
  }
  MAPI.img = cv;
}
const W2M = (x) => (x + MAPI.ext) / (2 * MAPI.ext) * MAPI.px;   // world -> map image pixel
function nearestPlace(x, z) { let best = null, bd = 1e9; for (const l of world.locations || []) { const d = Math.hypot(x - l.x, z - l.z) - l.r; if (d < bd) { bd = d; best = l; } } return bd < 25 ? best : null; }
// ---- full map (M): wheel = zoom at cursor, drag = pan, M / Esc = close
const BM = { open: false, zoom: 1, cx: 0, cz: 0, drag: null };
function openBigMap() {
  if (!MAPI.img || !P) return;
  BM.open = true; BM.zoom = 1; BM.cx = 0; BM.cz = 0;
  $('bigmap').style.display = 'block';
  if (document.pointerLockElement) document.exitPointerLock();
  sfx.ui('click'); drawBigMap();
}
function closeBigMap() { if (!BM.open) return; BM.open = false; $('bigmap').style.display = 'none'; mouse.l = mouse.r = false; if (state === 'playing') relockSoon(); }
function drawBigMap() {
  if (!BM.open) return;
  const cv = $('bigmapCv'), W = cv.width = innerWidth, H = cv.height = innerHeight, g = cv.getContext('2d');
  const base = Math.min(W, H) * 0.92 / (2 * MAPI.ext), sc = base * BM.zoom;             // px per metre
  const X = (x) => W / 2 + (x - BM.cx) * sc, Y = (z) => H / 2 + (z - BM.cz) * sc;
  g.clearRect(0, 0, W, H);
  // map panel: opaque square in the middle (clipped), everything outside it shows the game through 50% black
  const mx = X(-MAPI.ext), my = Y(-MAPI.ext), ms = 2 * MAPI.ext * sc;
  const px0 = Math.max(0, (W - Math.min(W, H) * 0.92) / 2), py0 = Math.max(0, (H - Math.min(W, H) * 0.92) / 2), pw = Math.min(W, H) * 0.92;
  g.save(); g.beginPath(); g.rect(px0, py0, pw, pw); g.clip();
  g.fillStyle = '#07090d'; g.fillRect(px0, py0, pw, pw);
  g.imageSmoothingEnabled = true; g.drawImage(MAPI.img, mx, my, ms, ms);
  // rings: storm tint outside, current (red), next (white dashed)
  g.save(); g.fillStyle = 'rgba(255,60,90,0.18)'; g.beginPath(); g.rect(0, 0, W, H); g.arc(X(ring.cx), Y(ring.cz), Math.max(0, ring.r) * sc, 0, Math.PI * 2, true); g.fill('evenodd'); g.restore();
  g.lineWidth = 2.5; g.strokeStyle = '#ff4060'; g.beginPath(); g.arc(X(ring.cx), Y(ring.cz), Math.max(0.5, ring.r) * sc, 0, Math.PI * 2); g.stroke();
  if (ring.phase !== 'closed') { g.strokeStyle = '#fff'; g.setLineDash([8, 6]); g.beginPath(); g.arc(X(ring.nx), Y(ring.nz), Math.max(0.5, ring.nr) * sc, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
  // place names (bigger when zoomed in)
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const fs2 = Math.round(clamp(11 + BM.zoom * 2.5, 12, 26));
  // jump towers (red diamonds)
  g.fillStyle = '#ff3a3a'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  for (const z of world.ziplines || []) if (z.kind === 'tower') { const x = X(z.a[0]), y = Y(z.a[2]); g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y); g.lineTo(x, y + 6); g.lineTo(x - 5, y); g.closePath(); g.fill(); g.stroke(); }
  for (const l of world.locations || []) {
    const x = X(l.x), y = Y(l.z);
    g.font = '700 ' + fs2 + 'px Bahnschrift, Segoe UI, sans-serif';
    const tw = g.measureText(l.name).width;
    g.fillStyle = 'rgba(8,12,18,0.72)'; g.fillRect(x - tw / 2 - 6, y - fs2 * 0.7, tw + 12, fs2 * 1.4);
    g.fillStyle = '#eaf6ff'; g.fillText(l.name, x, y);
  }
  // you
  if (P && P.state !== 'out') {
    const x = X(P.state === 'dead' ? P.deathPos.x : P.pos.x), y = Y(P.state === 'dead' ? P.deathPos.z : P.pos.z);
    g.save(); g.translate(x, y); g.rotate(-P.yaw + Math.PI); g.fillStyle = '#ffd23a'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 11); g.lineTo(7, -7); g.lineTo(-7, -7); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
  g.restore();
  g.strokeStyle = 'rgba(53,232,255,0.6)'; g.lineWidth = 2; g.strokeRect(px0 + 1, py0 + 1, pw - 2, pw - 2);
  const here = P ? nearestPlace(P.pos.x, P.pos.z) : null;
  $('bigmapInfo').textContent = (here ? 'คุณอยู่ที่ ' + here.name + ' · ' : '') + 'วงสุดท้าย: ' + (ring.phase === 'closed' || ring.idx >= 4 ? (ring.endName || '?') : '???') + ' · ล้อเมาส์ = ซูม · ลาก = เลื่อน · M / Esc = ปิด';
}
addEventListener('wheel', (e) => {
  if (!BM.open) return;
  const W = innerWidth, H = innerHeight, base = Math.min(W, H) * 0.92 / (2 * MAPI.ext);
  const sc0 = base * BM.zoom, wx = BM.cx + (e.clientX - W / 2) / sc0, wz = BM.cz + (e.clientY - H / 2) / sc0;
  BM.zoom = clamp(BM.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), 1, 8);
  const sc1 = base * BM.zoom; BM.cx = wx - (e.clientX - W / 2) / sc1; BM.cz = wz - (e.clientY - H / 2) / sc1;
  drawBigMap();
}, { passive: true });
addEventListener('mousedown', (e) => { if (BM.open && e.target.id === 'bigmapCv') BM.drag = [e.clientX, e.clientY, BM.cx, BM.cz]; });
addEventListener('mousemove', (e) => { if (!BM.open || !BM.drag) return; const sc = Math.min(innerWidth, innerHeight) * 0.92 / (2 * MAPI.ext) * BM.zoom; BM.cx = BM.drag[2] - (e.clientX - BM.drag[0]) / sc; BM.cz = BM.drag[3] - (e.clientY - BM.drag[1]) / sc; drawBigMap(); });
addEventListener('mouseup', () => { BM.drag = null; });
function drawMinimap() {
  if (MAPI.img) return drawMinimapImg();
  if (!mm.cv) { mm.cv = $('minimap'); mm.ctx = mm.cv.getContext('2d'); }
  const c = mm.ctx, S = mm.cv.width, H = world.half, k = S / (2 * H);
  const X = (x) => (x + H) * k, Y = (z) => (z + H) * k;
  c.clearRect(0, 0, S, S);
  c.fillStyle = 'rgba(40,60,45,0.85)'; c.fillRect(0, 0, S, S);
  // storm (outside current ring) tint
  c.save(); c.fillStyle = 'rgba(255,60,90,0.35)';
  c.beginPath(); c.rect(0, 0, S, S); c.arc(X(ring.cx), Y(ring.cz), Math.max(0, ring.r) * k, 0, Math.PI * 2, true); c.fill('evenodd'); c.restore();
  c.lineWidth = 2;
  c.strokeStyle = '#ff4060'; c.beginPath(); c.arc(X(ring.cx), Y(ring.cz), Math.max(0.5, ring.r) * k, 0, Math.PI * 2); c.stroke();
  if (ring.phase !== 'closed') { c.strokeStyle = '#ffffff'; c.setLineDash([4, 3]); c.beginPath(); c.arc(X(ring.nx), Y(ring.nz), Math.max(0.5, ring.nr) * k, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); }
  if (P && P.state !== 'dead' && P.state !== 'out') {
    const px = X(P.pos.x), py = Y(P.pos.z);
    // line to safe zone if outside next ring
    if (!inNextRing(P.pos.x, P.pos.z)) { c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(px, py); c.lineTo(X(ring.nx), Y(ring.nz)); c.stroke(); }
    c.save(); c.translate(px, py); c.rotate(-P.yaw + Math.PI);
    c.fillStyle = '#ffd23a'; c.beginPath(); c.moveTo(0, 6); c.lineTo(4, -4); c.lineTo(-4, -4); c.closePath(); c.fill(); c.restore();
  }
  c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, S - 1, S - 1);
}
function drawMinimapImg() {
  if (!mm.cv) { mm.cv = $('minimap'); mm.ctx = mm.cv.getContext('2d'); }
  const c = mm.ctx, S = mm.cv.width, VIEW = 150, k = S / VIEW;
  const ctr = P ? (P.state === 'dead' ? P.deathPos : P.pos) : { x: 0, z: 0 };
  const X = (x) => S / 2 + (x - ctr.x) * k, Y = (z) => S / 2 + (z - ctr.z) * k;
  c.fillStyle = '#07090d'; c.fillRect(0, 0, S, S);
  const pp = MAPI.px / (2 * MAPI.ext);   // map pixels per metre
  c.drawImage(MAPI.img, W2M(ctr.x - VIEW / 2), W2M(ctr.z - VIEW / 2), VIEW * pp, VIEW * pp, 0, 0, S, S);
  c.save(); c.fillStyle = 'rgba(255,60,90,0.28)'; c.beginPath(); c.rect(0, 0, S, S); c.arc(X(ring.cx), Y(ring.cz), Math.max(0, ring.r) * k, 0, Math.PI * 2, true); c.fill('evenodd'); c.restore();
  c.lineWidth = 2; c.strokeStyle = '#ff4060'; c.beginPath(); c.arc(X(ring.cx), Y(ring.cz), Math.max(0.5, ring.r) * k, 0, Math.PI * 2); c.stroke();
  if (ring.phase !== 'closed') { c.strokeStyle = '#ffffff'; c.setLineDash([4, 3]); c.beginPath(); c.arc(X(ring.nx), Y(ring.nz), Math.max(0.5, ring.nr) * k, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); }
  if (P && P.state !== 'dead' && P.state !== 'out') {
    if (!inNextRing(P.pos.x, P.pos.z)) { c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(S / 2, S / 2); c.lineTo(X(ring.nx), Y(ring.nz)); c.stroke(); }
    c.save(); c.translate(S / 2, S / 2); c.rotate(-P.yaw + Math.PI); c.fillStyle = '#ffd23a'; c.strokeStyle = '#000'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(0, 7); c.lineTo(5, -5); c.lineTo(-5, -5); c.closePath(); c.stroke(); c.fill(); c.restore();
  }
  const here = P ? nearestPlace(P.pos.x, P.pos.z) : null;
  if (here) { c.font = '700 11px Bahnschrift, Segoe UI, sans-serif'; c.textAlign = 'center'; const tw = c.measureText(here.name).width; c.fillStyle = 'rgba(8,12,18,0.75)'; c.fillRect(S / 2 - tw / 2 - 5, S - 18, tw + 10, 15); c.fillStyle = '#eaf6ff'; c.fillText(here.name, S / 2, S - 7); }
  c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, S - 1, S - 1);
}
function updateRingHUD() {
  const mmss = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  let txt;
  if (ring.phase === 'wait') txt = 'รอบ ' + (ring.idx + 1) + '/' + RING_ROUNDS.length + ' · วงจะบีบใน <b>' + mmss(ring.left) + '</b>';
  else if (ring.phase === 'shrink') txt = 'รอบ ' + (ring.idx + 1) + '/' + RING_ROUNDS.length + ' · <b class="bad">วงกำลังบีบ ' + mmss(ring.left) + '</b>';
  else txt = '<b class="bad">วงปิดสนิท</b>';
  txt += ' · ดาเมจ ' + ring.dmg + '/วิ';
  if (P && !inNextRing(P.pos.x, P.pos.z) && ring.phase !== 'closed') txt += '<br>ห่างวงถัดไป <b>' + Math.ceil(Math.hypot(P.pos.x - ring.nx, P.pos.z - ring.nz) - ring.nr) + ' m</b>';
  if (txt !== mm.txt) { mm.txt = txt; $('ringInfo').innerHTML = txt; }
  const so = ring.outside ? '1' : '0'; if (so !== mm.so) { mm.so = so; $('stormOverlay').style.opacity = so; }
  if (now - (mm.t || 0) > 0.066 || now < (mm.t || 0)) { mm.t = now; drawMinimap(); if (BM.open && !BM.drag) drawBigMap(); }
}

// =====================================================================
// HUD
// =====================================================================
const hud = {};
function buildHudStatic() {
  const L = P.legend;
  $('legendName').textContent = L.name; $('legendName').style.color = L.color;
  $('tacName').textContent = L.tac.name; $('ultName').textContent = L.ult.name;
  $('tacIcon').textContent = L.icon; $('ultIcon').textContent = '★';
  $('inv').innerHTML = Object.entries(NADES).map(([id, it]) => `<div class="item" id="nade_${id}"><span class="k">${it.key}</span><i style="background:${it.color};border-radius:50%"></i><b>0</b><small>${it.name}</small></div>`).join('') + Object.entries(ITEMS).map(([id, it]) => `<div class="item" id="inv_${id}"><i style="background:${it.color}"></i><b>0</b><small>${it.name}</small></div>`).join('');
  document.documentElement.style.setProperty('--xh', settings.xhair);
}
let toastT = 0;
function toast(text, dur = 1.5, cls = '') { const e = $('toast'); e.textContent = text; e.className = 'show ' + cls; toastT = dur; }
function flashScreen(color) { const e = $('flash'); e.style.background = color; e.style.opacity = 0.35; setTimeout(() => (e.style.opacity = 0), 60); }
function addFeed(text, cls) {
  const f = $('feed');
  const d = document.createElement('div'); d.className = 'feedItem ' + (cls || ''); d.textContent = text;
  f.prepend(d);
  while (f.children.length > 7) f.lastChild.remove();
  setTimeout(() => d.remove(), 6000);
}
let hmT = 0;
function hitMarker(head, kill) {
  const e = $('hitmarker'); e.className = 'show' + (head ? ' head' : '') + (kill ? ' kill' : ''); hmT = kill ? 0.3 : 0.12;
}
const numPool = [];
function dmgNumber(pos, v, color, head) {
  let n = numPool.find((x) => x.t <= 0);
  if (!n) { const el = document.createElement('div'); el.className = 'dnum'; $('numbers').appendChild(el); n = { el, t: 0, pos: new V3() }; numPool.push(n); }
  n.pos.copy(pos).add(new V3(rand(-0.25, 0.25), 0.3, rand(-0.25, 0.25)));
  n.t = 0.9; n.el.textContent = Math.round(v);
  n.el.style.color = color; n.el.style.fontSize = head ? '26px' : '19px';
  n.el.classList.toggle('head', !!head);
  n.el.style.display = 'block';
}
const indPool = [];
// ---------------- Death card: who killed you ----------------
function killerInfo(by) {
  if (by === 'ring') return { name: '🌀 วงบีบ', sub: 'อยู่นอกวงนานเกินไป', color: '#ff4060' };
  const c = findByLabel(by);
  if (!c) return { name: by ? nameOfLabel(by) : 'เลือดหมด (ไม่มีใครยิง)', sub: '', color: '#ccc' };
  if (c.kind === 'bot') return { name: c.name, sub: 'บอท · ระดับ ' + DIFFS[match.cfg.diff].name, color: typeof c.color === 'number' ? '#' + c.color.toString(16).padStart(6, '0') : typeof c.color === 'string' ? c.color : '#ffb040', c };
  return { name: c.name, sub: 'ผู้เล่น · ' + (c.legend ? c.legend.name : ''), color: c.legend ? c.legend.color : '#7dffb0', c };
}
function buildDeathCard(by) {
  P.killer = by;
  const k = killerInfo(by);
  const log = P.dmgLog || new Map();
  const e = log.get(by || '?') || { dmg: 0, hits: 0, heads: 0 };
  let total = 0; for (const v of log.values()) total += v.dmg;
  const others = [...log.entries()].filter(([l]) => l !== (by || '?')).sort((a, b) => b[1].dmg - a[1].dmg).slice(0, 3);
  const row = (a, b) => '<div class="dcRow"><span>' + a + '</span><b>' + b + '</b></div>';
  let html = '<div class="dcTitle">คุณถูกกำจัดโดย</div>';
  html += '<div class="dcName" style="color:' + k.color + '">' + k.name + '</div>';
  if (k.sub) html += '<div class="dcSub">' + k.sub + '</div>';
  html += '<div class="dcGrid">';
  if (e.w) html += row('อาวุธ', e.w);
  if (e.dist !== undefined && by !== 'ring') html += row('ระยะ', Math.round(e.dist) + ' m');
  html += row('ดาเมจที่เขาทำใส่คุณ', Math.round(e.dmg) + (e.hits ? ' (' + e.hits + ' นัด' + (e.heads ? ', หัว ' + e.heads : '') + ')' : ''));
  html += row('ดาเมจที่คุณรับทั้งหมด', Math.round(total));
  html += '<div class="dcRow" id="dcKillerHP"></div>';
  html += '</div>';
  if (others.length) html += '<div class="dcOthers">ดาเมจจากคนอื่น: ' + others.map(([l, v]) => nameOfLabel(l) + ' ' + Math.round(v.dmg)).join(' · ') + '</div>';
  $('deathCard').innerHTML = html;
  hud.dcKey = '';
}
function updateDeathCardLive() {
  const el = $('dcKillerHP'); if (!el) return;
  let txt = '';
  const c = P.killer && findByLabel(P.killer);
  if (c && c.kind === 'bot' && c.state !== 'dead' && c.state !== 'out') {
    let hp = c.hp, sh = c.shield, sm = c.shieldMax;
    if (mode === 'client' && lastBotHP.has(P.killer) && c.hp === undefined) [hp, sh, sm] = lastBotHP.get(P.killer);
    if (hp !== undefined) txt = '<span>เลือดศัตรูที่เหลือ</span><b><i class="dcSh" style="color:' + (SHIELD_COLORS[sm] || '#ccc') + '">◆ ' + Math.round(sh) + '</i> ❤ ' + Math.round(Math.max(0, hp)) + '</b>';
  } else if (c && c.kind === 'bot') txt = '<span>ศัตรู</span><b>ตายแล้ว</b>';
  if (txt !== hud.dcKey) { hud.dcKey = txt; el.innerHTML = txt; }
}

// directional hit indicator: red arrow around crosshair + red glow on the screen edge facing the shooter
function damageIndicator(from, amt = 15) {
  // same shooter (close source) refreshes the existing indicator instead of stacking
  let ind = indPool.find((x) => x.t > 0 && x.from.distanceTo(from) < 4) || indPool.find((x) => x.t <= 0);
  if (!ind) {
    const el = document.createElement('div'); el.className = 'ind'; el.innerHTML = '<i></i>'; $('indicators').appendChild(el);
    const glow = document.createElement('div'); glow.className = 'indGlow'; $('edgeGlows').appendChild(glow);
    ind = { el, glow, t: 0, from: new V3(), k: 0 }; indPool.push(ind);
  }
  ind.k = Math.min(1, (ind.t > 0 ? ind.k * 0.5 : 0) + 0.45 + amt / 60); ind.from.copy(from); ind.t = 1.6;
  P.hitAura = Math.min(1, (P.hitAura || 0) + 0.35 + amt / 80);
}
function setW(id, frac) { const e = $(id); const v = (clamp(frac, 0, 1) * 100).toFixed(1) + '%'; if (e._w !== v) { e.style.width = v; e._w = v; } }
function setT(id, txt) { const e = $(id); if (e._t !== txt) { e.textContent = txt; e._t = txt; } }
function show(id, on) { const e = $(id); const v = on ? '' : 'none'; if (e._d !== v) { e.style.display = v; e._d = v; } }

function updateHUD(dt) {
  { const t = P && P.nadeEquip ? (P.nadeAim ? 'ปล่อยคลิกซ้าย = ขว้าง · คลิกขวา = ยกเลิก' : 'กดค้างคลิกซ้าย = ง้าง/เล็ง · G = เก็บ · กด G ค้าง = เลือกระเบิด') : ''; if (hud.nh !== t) { hud.nh = t; $('nadeHint').textContent = t; $('nadeHint').style.display = t ? '' : 'none'; } }
  { const ins = !!(P && P.inspectT > 0); if (hud.ins !== ins) { hud.ins = ins; $('hud').classList.toggle('inspect', ins); } }
  updateRingHUD();
  const W = innerWidth, H = innerHeight;
  // toast / hitmarker
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').className = ''; }
  if (hmT > 0) { hmT -= dt; if (hmT <= 0) $('hitmarker').className = ''; }
  // damage numbers
  for (const n of numPool) {
    if (n.t <= 0) continue;
    n.t -= dt; n.pos.y += dt * 0.8;
    const v = _v3.copy(n.pos).project(camera);
    if (n.t <= 0 || v.z > 1) { n.el.style.display = 'none'; continue; }
    n.el.style.transform = `translate(${(v.x + 1) / 2 * W}px, ${(1 - v.y) / 2 * H}px) translate(-50%,-50%)`;
    n.el.style.opacity = Math.min(1, n.t * 2.5);
  }
  // indicators
  for (const ind of indPool) {
    if (ind.t <= 0) { ind.el.style.display = 'none'; continue; }
    ind.t -= dt;
    const rx = ind.from.x - P.pos.x, rz = ind.from.z - P.pos.z;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rrx = Math.cos(P.yaw), rrz = -Math.sin(P.yaw);
    const ang = Math.atan2(rx * rrx + rz * rrz, rx * fx + rz * fz);
    const op = Math.min(1, ind.t * 1.2) * (0.55 + 0.45 * ind.k);
    ind.el.style.display = 'block';
    ind.el.style.transform = `rotate(${ang}rad)`;
    ind.el.style.opacity = op;
    // edge glow: where the direction ray leaves the screen rectangle
    const dx = Math.sin(ang), dy = -Math.cos(ang);
    const s = Math.min(Math.abs(dx) > 1e-4 ? (W / 2) / Math.abs(dx) : 1e9, Math.abs(dy) > 1e-4 ? (H / 2) / Math.abs(dy) : 1e9);
    ind.glow.style.display = 'block';
    ind.glow.style.transform = `translate(${(W / 2 + dx * s).toFixed(0)}px, ${(H / 2 + dy * s).toFixed(0)}px)`;
    ind.glow.style.opacity = op;
  }
  for (const ind of indPool) if (ind.t <= 0 && ind.glow.style.display !== 'none') ind.glow.style.display = 'none';
  // overall red aura around the screen when hit
  P.hitAura = Math.max(0, (P.hitAura || 0) - dt * 1.4);
  const ha = (P.state === 'alive' || P.state === 'knocked') ? P.hitAura : 0;
  if (Math.abs(ha - (hud.ha || 0)) > 0.01 || (ha === 0 && hud.ha !== 0)) { hud.ha = ha; $('hitAura').style.opacity = ha.toFixed(2); }
  // crosshair
  const w = curW();
  const pxPerDeg = H / camera.fov;
  const gap = 4 + currentSpread() * pxPerDeg * 0.9;
  const xh = $('crosshair');
  xh.style.setProperty('--gap', gap.toFixed(1) + 'px');
  const showLines = P.state === 'alive' && P.ads < 0.6 && !P.sprinting && !P.heal;
  xh.classList.toggle('lines', showLines);
  show('crosshair', P.state === 'alive');
  const fullScope = w.optic === '4x' || w.optic === '8x';
  const scoped = fullScope && P.ads > 0.85 && P.state === 'alive';
  show('scope', scoped);
  if (scoped) { $('scope').classList.remove('lite'); $('scope').classList.toggle('x8', w.optic === '8x'); }
  show('reddot', w.optic === 'reddot' && P.ads > 0.75 && P.state === 'alive');
  show('holo2x', w.optic === '2x' && P.ads > 0.75 && P.state === 'alive');
  // vitals
  const knocked = P.state === 'knocked';
  setW('shieldFill', P.shieldMax > 0 ? P.shield / P.shieldMax : 0);
  $('shieldBar').style.setProperty('--seg', (2500 / Math.max(25, P.shieldMax)) + '%');
  setW('evoFill', P.evoLvl < 2 ? P.evo / EVO[P.evoLvl].need : 1);
  $('evoFill').style.background = SHIELD_COLORS[EVO[Math.min(2, P.evoLvl + 1)].max];
  setT('evoText', P.evoLvl < 2 ? 'EVO ' + EVO[P.evoLvl].name + ' → ' + EVO[P.evoLvl + 1].name + '  ' + Math.floor(P.evo) + '/' + EVO[P.evoLvl].need : 'EVO ม่วง (MAX)');
  $('shieldBar').style.width = P.shieldMax + '%'; $('shieldBar').style.visibility = P.shieldMax > 0 ? 'visible' : 'hidden';
  $('shieldFill').style.background = SHIELD_COLORS[P.shieldMax] || '#b05cff';
  setW('hpFill', knocked ? P.knockHP / 100 : P.hp / 100);
  $('hpFill').style.background = knocked ? '#ff4040' : '#f4f4f4';
  setT('hpText', knocked ? `KNOCKED ${Math.ceil(P.knockHP)}` : `${Math.ceil(P.hp)} / ${Math.ceil(P.shield)}`);
  setT('lives', '❤'.repeat(Math.max(0, P.lives)) + '♡'.repeat(Math.max(0, 3 - P.lives)));
  // abilities
  const tacFrac = P.tacCd > 0 ? P.tacCd / P.legend.tac.cd : 0;
  $('tacCd').style.height = (tacFrac * 100) + '%';
  setT('tacTime', P.tacCd > 0 ? Math.ceil(P.tacCd) + '' : '');
  $('ultCd').style.height = ((1 - P.ult / 100) * 100) + '%';
  setT('ultTime', P.ult >= 100 ? 'READY' : Math.floor(P.ult) + '%');
  $('ult').classList.toggle('ready', P.ult >= 100);
  // weapons
  setT('w0', '1 ' + (P.weapons[0] ? P.weapons[0].def.name : '—')); setT('w1', '2 ' + (P.weapons[1] ? P.weapons[1].def.name : '—')); setT('w2', '3 ✊');
  $('w0').classList.toggle('on', P.cur === 0); $('w1').classList.toggle('on', P.cur === 1); $('w2').classList.toggle('on', P.cur === 2);
  if (P.cur === 2) { setT('ammo', '✊'); setT('ammoMax', ''); setT('wclass', 'Melee — หาปืนบนพื้น (E)'); $('wclass').style.color = ''; $('ammo').classList.remove('low'); }
  else {
    setT('ammo', w.reloadT > 0 ? 'RELOAD' : String(w.mag)); setT('ammoMax', '/ ' + P.ammo[w.def.ammo]);
    setT('wclass', w.def.cls + ' · ' + AMMO[w.def.ammo].name); $('wclass').style.color = AMMO[w.def.ammo].color; $('ammoMax').style.color = AMMO[w.def.ammo].color; $('ammo').classList.toggle('low', w.mag <= Math.ceil(w.def.mag * 0.25));
  }
  for (const id in NADES) { const e = $('nade_' + id); if (e) { const b = e.querySelector('b'); const t = String(P.nades[id]); if (b.textContent !== t) { b.textContent = t; e.classList.toggle('empty', !P.nades[id]); } } }
  for (const id in ITEMS) { const e = $('inv_' + id); if (e) { const b = e.querySelector('b'); const t = String(P.inv[id]); if (b.textContent !== t) b.textContent = t; e.classList.toggle('empty', P.inv[id] <= 0); } }
  // top
  setT('aliveCount', String(aliveCount()));
  setT('kills', String(match.kills));
  setT('timer', fmtTime(match.time));
  setT('speed', Math.hypot(P.vel.x, P.vel.z).toFixed(1) + ' m/s');
  // progress
  let prog = null;
  if (P.heal) prog = [P.heal.t / P.heal.dur, `กำลังใช้ ${ITEMS[P.heal.id].name}`];
  else if (knocked && P.revT > 0) prog = [P.revT / 5, 'กำลังชุบตัวเอง...'];
  else if (w.reloadT > 0) prog = [1 - w.reloadT / w.reloadMax, 'Reloading'];
  show('prog', !!prog);
  if (prog) { setW('progFill', prog[0]); setT('progText', prog[1]); }
  // prompt
  let pr = '';
  if (knocked) pr = P.selfRevUsed ? `ใช้สิทธิ์ชุบตัวแล้ว — หมดเลือดใน ${Math.ceil(P.bleed)} วิ` : `[กด E ค้าง] ชุบตัวเอง (5 วิ) — หมดเลือดใน ${Math.ceil(P.bleed)} วิ`;
  else if (P.state === 'alive' && P.zip) pr = '[Space] กระโดดออก · [Ctrl] ปล่อยมือ · ยิงได้แต่ไม่แม่น';
  else if (P.state === 'alive') {
    const it = nearestFloorItem(), zn = zipNear();
    if (zn && (!it || Math.hypot(it.pos.x - P.pos.x, it.pos.z - P.pos.z) > 1.2)) pr = zn.L.kind === 'tower' ? '[E] ขึ้น JUMP TOWER — ดีดตัวขึ้นฟ้าบินไปเมืองอื่น' : zn.up ? '[E] โหนสลิงขึ้นดาดฟ้า' : '[E] โหนสลิงลงพื้น';
    else if (it) pr = '[E] เก็บ ' + itemLabel(it);
  }
  setT('prompt', pr); show('prompt', !!pr);
  // overlays
  $('knockOverlay').style.opacity = knocked ? 1 : 0;
  $('phaseOverlay').style.opacity = P.phaseT > 0 ? 1 : 0;
  $('dmgOverlay').style.opacity = clamp(P.dmgFlash * 3, 0, 0.8) + (P.state === 'alive' && P.hp < 30 ? 0.25 : 0);
  $('stimOverlay').style.opacity = P.stimT > 0 ? 1 : 0;
  show('sky', P.state === 'sky');
  if (P.state === 'sky') setT('skyAlt', `ความสูง ${Math.round(P.alt)} m`);
  // dead overlay
  const dead = P.state === 'dead' || P.state === 'out';
  show('deadOverlay', dead);
  if (P.state === 'dead') setT('deadText', `เหลือ ${P.lives} ชีวิต — เกิดใหม่ (กระโดดร่ม) ใน ${Math.max(0, Math.ceil(P.respawnT))} วิ`);
  if (P.state === 'out') setT('deadText', 'หมดชีวิตแล้ว — ตกรอบ');
  if (dead) updateDeathCardLive();
  // phase instinct
  let warn = false;
  if (P.legend.id === 'phase' && P.state === 'alive') for (const b of bots) if (b.aiming) { warn = true; break; }
  show('warn', warn);
  // vitals visibility
  show('drone', P.droneT > 0);
  if (P.bagOpen) { bagT -= dt; if (bagT <= 0) { bagT = 0.5; renderBag(); } }
}

// =====================================================================
// Viewmodel animation
// =====================================================================
// ---------------- first-person action rig (heal animations, held grenade) ----------------
const act = { g: new THREE.Group(), hR: null, hL: null, item: null, itemKey: '', aimLine: null, marker: null };
function initActRig() {
  act.hR = Robots.makeFPHand(1, 2.4, 1.6); act.hL = Robots.makeFPHand(-1, 1.2, 0.8);
  act.hR.g.scale.setScalar(1.3); act.hL.g.scale.setScalar(1.3);
  act.g.add(act.hR.g, act.hL.g); act.g.visible = false; vmScene.add(act.g);
  // charging dock on the back of the left forearm: every heal plugs into it
  const D = act.dock = new THREE.Group(); D.position.set(0, 0.026, 0.006); D.scale.setScalar(0.8); act.hL.g.add(D);
  const FM = Robots.fpMats;
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.014, 0.085), FM.dark); D.add(base);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.008, 0.092), FM.steel); rim.position.y = -0.005; D.add(rim);
  const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.012, 16), FM.steel); sock.position.set(0, 0.011, -0.018); D.add(sock);
  act.dockMat = new THREE.MeshBasicMaterial({ color: 0x3dd6ff, transparent: true, opacity: 0.35 });
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 16), act.dockMat); hole.position.set(0, 0.012, -0.018); D.add(hole);
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.044), FM.dark); track.position.set(0, 0.009, 0.02); D.add(track);
  act.dockBar = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.005, 0.044).translate(0, 0, 0.022), act.dockMat.clone()); act.dockBar.material.opacity = 1;
  act.dockBar.position.set(0, 0.01, -0.002); D.add(act.dockBar);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.004, 8, 24).rotateX(Math.PI / 2), act.dockMat); halo.position.set(0, 0.018, -0.018); D.add(halo);
  act.dockAt = new THREE.Object3D(); act.dockAt.position.set(0, 0.02, -0.018); D.add(act.dockAt); // plug point
  D.visible = false;
  // grenade aim: dashed arc + landing ring (world space)
  act.aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(new Array(120).fill(0).map(() => new V3())), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.35, gapSize: 0.2, transparent: true, opacity: 0.9, depthTest: false }));
  act.aimLine.frustumCulled = false; act.aimLine.visible = false; act.aimLine.renderOrder = 998; scene.add(act.aimLine);
  act.marker = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }));
  act.marker.visible = false; act.marker.renderOrder = 999; scene.add(act.marker);
}
function actItem(kind, key) {
  const k = kind + key;
  if (act.itemKey === k) return act.item;
  if (act.item) act.g.remove(act.item);
  act.item = Items.itemMesh(kind, key, 0.42); act.itemKey = k; act.g.add(act.item);
  return act.item;
}
const ease = (t) => t * t * (3 - 2 * t);
const seg = (t, a, b) => ease(clamp((t - a) / (b - a), 0, 1));
// item use animations, t = 0..1 progress
// Left forearm comes up with its charging dock facing you; the right hand brings the item over and plugs it in.
//   syringe: stab the needle into the port and press the plunger, pull it out
//   medkit:  press the kit's connector onto the port while it pumps, then pull away
//   cell:    slide the cell into the port, it charges and gets absorbed
//   battery: slam the big battery onto the port, long charge, absorbed
const HEALFX = {
  syringe: { col: 0xff4d6a, flash: '#ff6a80', rot: [0.1, 0.25, 1.55], hold: [0.05, 0.07, 0], used: false },
  medkit: { col: 0xff4d6a, flash: '#ff6a80', rot: [1.15, 0.2, 0.25], hold: [0, 0.09, 0.02], used: false },
  cell: { col: 0x5cb8ff, flash: '#5cb8ff', rot: [0, 0.2, 0.95], hold: [0.035, 0.06, 0], used: true },
  battery: { col: 0x3d7dff, flash: '#3d7dff', rot: [0.9, 0.15, 0.3], hold: [0, 0.1, 0.02], used: true },
};
const _hd = new V3();
function healAnim(id, t) {
  const it = actItem('heal', id), F = HEALFX[id] || HEALFX.cell;
  const hR = act.hR, hL = act.hL;
  hL.g.visible = hR.g.visible = true; act.dock.visible = true;
  const up = seg(t, 0, 0.16) * (1 - seg(t, 0.9, 1));           // raise / lower both arms
  const reach = seg(t, 0.14, 0.36);                              // item travels to the dock
  const plug = seg(t, 0.36, 0.46);                               // pushed in
  const charge = clamp((t - 0.46) / 0.38, 0, 1);                 // dock fills
  const out = seg(t, 0.84, 0.94);                                // pull away (syringe / medkit)
  const slam = id === 'battery' ? Math.sin(seg(t, 0.36, 0.46) * Math.PI) * 0.025 : 0;
  // left forearm: raised across the screen, dock facing the camera, small wrist turn while charging
  const lift = up * 0.1 - (1 - up) * 0.12;
  hL.g.position.set(-0.07 + plug * 0.006, -0.2 + lift - slam, -0.46);
  Robots.orientHand(hL.g, [-0.35, -0.85, 0.4], [0.15, 0.35, 1 + charge * 0.1]);
  act.g.updateMatrixWorld(true);
  act.dockAt.getWorldPosition(_hd); act.g.worldToLocal(_hd);
  // item: rest position (low right) -> hover over dock -> into dock
  const hover = 1 - plug, back = F.used ? 0 : out;
  const rx = 0.2, ry = -0.34 + up * 0.1, rz = -0.42;
  const tx = _hd.x + F.hold[0] * (hover + back * 2.2), ty = _hd.y + F.hold[1] * (hover + back * 1.6) - slam * 0.5, tz = _hd.z + F.hold[2] * hover;
  const k = reach * (1 - back * 0.85);
  it.position.set(rx + (tx - rx) * k, ry + (ty - ry) * k, rz + (tz - rz) * k);
  it.rotation.set(F.rot[0], F.rot[1], F.rot[2] - (1 - reach) * 0.5);
  const consumed = F.used ? seg(t, 0.8, 0.88) : 0;
  it.scale.setScalar(0.3 * (id === 'medkit' ? 0.75 : 1) * (1 - consumed * 0.95));
  if (id === 'syringe' && it.children[1]) it.children[1].scale.y = 1 - seg(t, 0.48, 0.8) * 0.85;
  if (id === 'medkit') it.position.x += Math.sin(t * 70) * 0.004 * (charge > 0 && charge < 1 ? 1 : 0);
  // right hand grips the item (stays with it, then drops back when the item is absorbed)
  hR.g.position.set(it.position.x + 0.07, it.position.y - 0.04 - consumed * 0.08, it.position.z - 0.01 + consumed * 0.05);
  Robots.orientHand(hR.g, [0.85, -0.45, 0.28], [0.1, 1, -0.2]);
  // dock light: idle dim, bright + filling bar while charging, pulse at the moment it connects
  act.dockMat.color.setHex(F.col); act.dockBar.material.color.setHex(F.col);
  act.dockMat.opacity = 0.55 + plug * 0.4 + (charge > 0 && charge < 1 ? Math.sin(t * 40) * 0.15 : 0);
  act.dockBar.scale.z = Math.max(0.02, charge);
  if (plug > 0.95 && !act.flashed) { act.flashed = true; flashScreen(F.flash); }
}
// grenade in hand: idle hold / wind-up while aiming / throw follow-through
function nadeHoldAnim(kind, dt) {
  if (act.dock) act.dock.visible = false;
  const it = actItem('nade', kind);
  const hR = act.hR, hL = act.hL;
  hR.g.visible = hL.g.visible = true;
  act.wind = approach(act.wind || 0, P.nadeAim ? 1 : 0, dt * 6);
  const w = ease(act.wind), bob = Math.sin(P.bobT) * 0.01;
  const x = 0.15 + w * 0.06, y = -0.22 + w * 0.1 + bob, z = -0.46 + w * 0.05;
  it.position.set(x, y + 0.03, z - 0.03); it.rotation.set(-0.3 - w * 0.6, 0.4, 0); it.scale.setScalar(0.5);
  hR.g.position.set(x, y, z + 0.02); Robots.orientHand(hR.g, [0.55 + w * 0.15, -0.65 + w * 0.25, 0.55], [0.3, 1, 0]);
  // left hand: relaxed low, points at the target while winding up
  hL.g.position.set(-0.16 + w * 0.04, -0.26 + w * 0.08, -0.45 - w * 0.05);
  Robots.orientHand(hL.g, [-0.5, -0.55 + w * 0.3, 0.6 - w * 0.2], [0.3, 1, 0]);
  for (const fg of hL.fingers) Robots.setCurl(fg, fg.base * (1 - w * 0.8));
}

// ---------------- weapon inspect (C) ----------------
const INSPECT_DUR = 3.6;
// keyframes: [t, x, y, z, rx, ry, rz] — raise to centre, show left side, flip to the right side + top, back
const INSPECT_KF = [
  [0.00, 0.20, -0.20, -0.42, 0.0, 0.0, 0.0],
  [0.16, 0.09, -0.13, -0.42, 0.1, 0.25, 0.15],
  [0.42, 0.07, -0.11, -0.46, 0.05, 1.15, 0.35],
  [0.62, 0.07, -0.11, -0.46, -0.35, -0.75, -0.55],
  [0.82, 0.1, -0.13, -0.44, 0.25, -0.2, 0.1],
  [1.00, 0.20, -0.20, -0.42, 0.0, 0.0, 0.0],
];
const smooth = (t) => t * t * (3 - 2 * t);
function inspectPose(t) {
  let i = 0; while (i < INSPECT_KF.length - 2 && t > INSPECT_KF[i + 1][0]) i++;
  const a = INSPECT_KF[i], b = INSPECT_KF[i + 1];
  const k = smooth(clamp((t - a[0]) / (b[0] - a[0]), 0, 1));
  return a.map((v, j) => v + (b[j] - v) * k);
}
function startInspect() {
  if (P && P.nadeEquip) return;
  if (!P || P.state !== 'alive' || P.heal || P.ads > 0.2 || P.swapT > 0 || curW().reloadT > 0) return;
  P.inspectT = INSPECT_DUR; sfx.inspect();
}
function updateViewmodel(dt) {
  if (!act.hR) initActRig();
  const w = curW(), m = w.model;
  const usingAct = P.state === 'alive' && P.phaseT <= 0 && (P.heal || P.nadeEquip || P.throwT > 0);
  act.g.visible = !!usingAct;
  if (usingAct) {
    for (const x of P.weapons) if (x) x.model.group.visible = false;
    P.fists.model.group.visible = false;
    if (P.heal) { if (P.heal.t < 0.05) act.flashed = false; healAnim(P.heal.id, clamp(P.heal.t / P.heal.dur, 0, 1)); }
    else if (P.nadeEquip) nadeHoldAnim(P.nadeEquip, dt);
    else {
      // follow-through after the throw, empty hand
      const k = 1 - P.throwT / 0.4;
      if (act.item) act.item.visible = false;
      act.hR.g.position.set(0.1 - k * 0.12, -0.05 - k * 0.2, -0.45 - k * 0.05);
    }
    if (act.item) act.item.visible = !!(P.heal || P.nadeEquip);
    return;
  }
  if (P.inspectT > 0) {
    P.inspectT -= dt;
    if (mouse.l || mouse.r || P.swapT > 0 || w.reloadT > 0 || P.heal || P.state !== 'alive' || P.sliding) P.inspectT = 0;
  }
  for (const x of P.weapons) if (x) x.model.group.visible = false;
  P.fists.model.group.visible = false;
  const hidden = P.state !== 'alive' || P.phaseT > 0 || ((w.optic === '4x' || w.optic === '8x') && P.ads > 0.85);
  m.group.visible = !hidden;
  if (w.flashT > 0) { w.flashT -= dt; if (w.flashT <= 0) m.flash.visible = false; }
  if (hidden) return;
  P.vmKick *= Math.exp(-dt * 14);
  const a = P.ads;
  let x = lerp(0.2, 0, a), y = lerp(-0.2, -0.075, a), z = lerp(-0.42, -0.36, a);
  const hs = Math.hypot(P.vel.x, P.vel.z);
  const bobAmt = (P.onGround && !P.sliding) ? Math.min(1, hs / 7) * (1 - a * 0.9) : 0;
  x += Math.sin(P.bobT) * 0.012 * bobAmt; y += Math.abs(Math.cos(P.bobT)) * 0.012 * bobAmt;
  let rx = P.vmKick * 0.12, ry = -P.swayX * 0.8, rz = 0;
  x -= P.swayX * 0.3 * (1 - a); y += P.swayY * 0.3 * (1 - a);
  if (P.sprinting && P.onGround) { ry += 0.5; rz += 0.25; x -= 0.03; y -= 0.03; }
  if (P.sliding) { rz += 0.25; }
  let low = 0;
  if (P.swapT > 0) low = P.swapT / 0.32;
  if (P.heal) low = 1;
  if (w.reloadT > 0) { const k = Math.sin(clamp(1 - w.reloadT / w.reloadMax, 0, 1) * Math.PI); rx -= k * 0.5; rz += k * 0.4; y -= k * 0.05; }
  y -= low * 0.3; rx -= low * 0.6;
  z += P.vmKick * 0.05;
  if (P.cur === 2) {
    const k = P.punchT > 0 ? Math.sin((1 - P.punchT / 0.3) * Math.PI) : 0;
    m.right.position.set(0.15, -0.17, -0.36 - (P.punchSide ? k * 0.28 : 0)); m.left.position.set(-0.15, -0.17, -0.36 - (!P.punchSide ? k * 0.28 : 0));
    m.right.rotation.set(0, 0, 0); m.left.rotation.set(0, 0, 0);
    x = Math.sin(P.bobT) * 0.012 * bobAmt; y = -0.02 + Math.abs(Math.cos(P.bobT)) * 0.012 * bobAmt - low * 0.3; z = 0;
    rx = 0; ry = 0; rz = 0;
    if (P.inspectT > 0) {
      // look at your own robot hands: raise them, turn the palms, flex every finger in a wave
      const t = 1 - P.inspectT / INSPECT_DUR, up = Math.sin(clamp(t, 0, 1) * Math.PI);
      const turn = Math.sin(t * Math.PI * 2);
      m.right.position.set(0.12 - up * 0.04, -0.17 + up * 0.09, -0.36 + up * 0.06); m.left.position.set(-0.12 + up * 0.04, -0.17 + up * 0.09, -0.36 + up * 0.06);
      m.right.rotation.set(up * 0.5, -up * 0.3, -up * (0.9 + turn * 0.7)); m.left.rotation.set(up * 0.5, up * 0.3, up * (0.9 + turn * 0.7));
      for (const h of m.hands) h.fingers.forEach((fg, i) => Robots.setCurl(fg, fg.base * (0.5 + 0.5 * Math.cos(t * 14 - i * 0.7)) * (1 - up * 0.3) + fg.base * 0.3 * (1 - up)));
    } else for (const h of m.hands) h.fingers.forEach((fg) => Robots.setCurl(fg, fg.base));
  } else if (P.inspectT > 0) {
    const p = inspectPose(1 - P.inspectT / INSPECT_DUR);
    x = p[1] + Math.sin(P.bobT) * 0.006 * bobAmt; y = p[2]; z = p[3]; rx = p[4]; ry = p[5]; rz = p[6];
    // trigger finger taps while showing the gun
    const hf = m.hands && m.hands[0].fingers[0]; if (hf) Robots.setCurl(hf, hf.base * (0.6 + 0.4 * Math.abs(Math.sin(P.inspectT * 6))));
  }
  m.group.position.set(x, y, z);
  m.group.rotation.set(rx, ry, rz);
}

// =====================================================================
// Main update / render loop
// =====================================================================
let menuT = 0;
const _lsF = new V3(), _lsU = new V3();
// zone ambience: each loop fades in near its zone; wind rises with altitude, rushing air while skydiving
let ambT = 0;
function updateAmbience(dt) {
  if (!P || !sfx.ctx || !match || match.over) return;
  const x = camera.position.x, z = camera.position.z, y = camera.position.y;
  const hi = clamp((y - 25) / 60, 0, 1), lo = 1 - hi;
  const near = (cx, cz, r, fade = 45) => clamp(1 - (Math.hypot(x - cx, z - cz) - r) / fade, 0, 1) * lo;
  sfx.ambient('amb_wind', 0.3 + hi * 0.5);
  // every zone has its own bed: city centre = insects/distant birds, Arcology = wind chimes, market = night street,
  // mech graveyard = creaking metal, crater = space hum, edge = cliff wind
  sfx.ambient('amb_city', near(0, 0, 80, 40) * 0.5);
  sfx.ambient('amb_chimes', near(0, -165, 25, 30));
  sfx.ambient('amb_street', near(150, -150, 22, 28));
  sfx.ambient('amb_metal', near(-150, 150, 24, 30));
  sfx.ambient('amb_cliff', clamp(1 - ((world.island ? world.island.radiusAt(x, z) : 200) - Math.hypot(x, z)) / 40, 0, 1) * 0.9 * lo);
  sfx.ambient('amb_jungle', near(-165, 0, 35));
  sfx.ambient('amb_alien', near(165, 0, 30));
  sfx.ambient('amb_water', near(0, 172, 30, 35));
  sfx.ambient('amb_hum', near(152, 145, 20, 35));
  sfx.ambient('amb_neon', near(150, -150, 18, 25) * 0.8);
  sfx.ambient('amb_crowd', near(-150, -150, 25, 30));
  let fd = 99; for (const fs of world.fireSpots || []) { const d = Math.hypot(x - fs[0], z - fs[2]); if (d < fd) fd = d; }
  for (const [lx, lz, lr] of world.lava || []) { const d = Math.hypot(x - lx, z - lz) - lr; if (d < fd) fd = Math.max(0, d); }
  sfx.ambient('amb_fire', clamp(1 - fd / 14, 0, 1) * 0.8);
  const sky = P.state === 'sky' || (P.state === 'alive' && !P.onGround && P.vel.y < -18);
  sfx.ambient('skydive_wind', sky ? clamp(Math.hypot(P.vel.x, P.vel.y, P.vel.z) / 45, 0.35, 1) : 0);
  if ((ambT -= dt) <= 0) { ambT = 0.5; if (!match.champ && (ring.idx >= 4 || aliveCount() <= 4)) sfx.music('final'); }
}
let uiHoverEl = null;
document.addEventListener('mouseover', (e) => {
  const b = e.target.closest && e.target.closest('button, .lcard, .room, .wcard');
  if (b && b !== uiHoverEl && !b.disabled) sfx.ui('hover');
  uiHoverEl = b || null;
});
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button, .lcard, .room');
  if (!b || b.disabled) return;
  sfx.init();
  const id = (b.id || '').toLowerCase(), t = b.textContent || '';
  const kind = b.classList.contains('lcard') ? 'select'
    : /back|cancel|close|quit|leave|menu/.test(id) || /กลับ|ยกเลิก|ปิด|ออก/.test(t) ? 'back'
    : /start|play|create|join|ready|resume|rematch|go/.test(id) || /เริ่ม|เล่น|เข้าร่วม|สร้าง|พร้อม/.test(t) ? 'confirm' : 'click';
  sfx.ui(kind);
}, true);
const PROF = process.env.DZT_PROF ? {} : null;
const pf = (k, t0) => { if (PROF) PROF[k] = (PROF[k] || 0) + performance.now() - t0; };
function update(dt) {
  now += dt;
  match.time += dt;
  { const t0 = performance.now(); updatePlayer(dt); pf('updatePlayer', t0); }
  { const t0 = performance.now(); if (mode !== 'client') for (const b of bots) updateBot(b, dt); pf('bots', t0); }
  { const t0 = performance.now(); updatePuppets(dt); pf('updatePuppets', t0); }
  { const t0 = performance.now(); updateBullets(dt); pf('updateBullets', t0); }
  { const t0 = performance.now(); updateAbilities(dt); updateNades(dt); fx.update(dt); pf('updateAbilities', t0); }
  { const t0 = performance.now(); updateLootBoxes(dt); updateGraves(); pf('updateLootBoxes', t0); }
  { const t0 = performance.now(); updateFloorItems(dt); pf('updateFloorItems', t0); }
  { const t0 = performance.now(); updateFx(dt); updateTrail(dt); pf('updateFx', t0); }
  { const t0 = performance.now(); updateCharVisuals(dt); pf('updateCharVisuals', t0); }
  { const t0 = performance.now(); updateRing(dt); pf('updateRing', t0); }
  camera.getWorldDirection(_lsF); _lsU.set(0, 1, 0).applyQuaternion(camera.quaternion);
  sfx.setListener(camera.position, _lsF, _lsU);
  followSun(camera.position);
  updateAmbience(dt);
  { const t0 = performance.now(); netTick(dt); pf('netTick', t0); }
  { const t0 = performance.now(); checkWin(); pf('checkWin', t0); }
  { const t0 = performance.now(); updateViewmodel(dt); pf('updateViewmodel', t0); }
  { const t0 = performance.now(); updateHUD(dt); pf('updateHUD', t0); }
}
function render() {
  sky.update(performance.now() / 1000, camera.position);
  if (world.fx) world.fx.update(Math.min(0.05, (performance.now() - (render.t || performance.now())) / 1000), camera.position);
  render.t = performance.now();
  const pn = performance.now();
  if (settings.shadows === 'high' || (settings.shadows !== 'off' && pn - shadowT > 50)) { renderer.shadowMap.needsUpdate = true; shadowT = pn; }
  renderer.clear();
  renderer.render(scene, camera);
  if (PROF) { PROF.mainCalls = (PROF.mainCalls || 0) + renderer.info.render.calls; PROF.mainTris = (PROF.mainTris || 0) + renderer.info.render.triangles / 1000; }
  if ((state === 'playing' || state === 'paused') && P && P.state === 'alive') {
    renderer.clearDepth();
    renderer.render(vmScene, vmCam);
  }
}
let last = performance.now(), fpsN = 0, fpsT = 0;
function loop(t) {
  requestAnimationFrame(loop);
  if (settings.fpsCap > 0 && t - last < 1000 / settings.fpsCap - 0.3) return;
  let dt = (t - last) / 1000; last = t;
  if (dt > 0.05) dt = 0.05;
  fpsN++; fpsT += dt;
  if (fpsT >= 0.5) { $('fps').textContent = Math.round(fpsN / fpsT) + ' FPS'; fpsN = 0; fpsT = 0; }
  $('fps').style.display = settings.showFps ? '' : 'none';
  if (state === 'playing') update(dt);
  else if (state === 'paused' && mode !== 'solo' && match) {
    // keep the online world simulating while menu is open
    mouse.dx = mouse.dy = 0;
    for (const k in keys) keys[k] = false; mouse.l = mouse.r = false;
    update(dt);
  } else if (state === 'menu') {
    menuT += dt * 0.05;
    camera.position.set(Math.sin(menuT) * 70, 38, Math.cos(menuT) * 70);
    camera.lookAt(0, 4, 0);
    camera.fov = 60; camera.updateProjectionMatrix();
  } else if (state === 'over' && match && mode !== 'solo') {
    update(dt);
  }
  { const t0 = performance.now(); render(); renderLegendPreview(dt); pf('render', t0); if (PROF) PROF.frames = (PROF.frames || 0) + 1; }
  for (const k in pressed) pressed[k] = false;
  mouse.lp = false;
  if (state !== 'playing') { mouse.dx = mouse.dy = 0; mouse.wheel = 0; }
}

// =====================================================================
// Menus
// =====================================================================
const screens = ['mainMenu', 'setup', 'online', 'lobby', 'settings', 'controls', 'pause', 'over'];
let settingsReturn = 'mainMenu', setupMode = 'solo';
function showScreen(id) {
  if (state === 'menu' && id) { sfx.music('lobby'); sfx.ambientOff(); }
  for (const s of screens) $(s).style.display = s === id ? 'flex' : 'none';
  $('menuBg').style.display = id && id !== 'pause' && id !== 'over' ? 'block' : 'none';
}
function buildSetup(kind) {
  setupMode = kind;
  $('setupTitle').textContent = { solo: 'เล่นคนเดียว', host: 'สร้างห้องออนไลน์', lanhost: 'เปิดห้อง LAN', join: 'เข้าห้องด้วย IP', ojoin: 'เข้าร่วม ' + (pendingJoin ? pendingJoin.name : 'ห้อง') }[kind];
  $('roomOpts').style.display = kind === 'solo' || kind === 'host' || kind === 'lanhost' ? '' : 'none';
  $('hostOpts').style.display = kind === 'host' ? '' : 'none';
  $('joinOpts').style.display = kind === 'join' ? '' : 'none';
  $('btnGo').textContent = kind === 'solo' ? 'เริ่มเกม' : kind === 'host' ? 'สร้างห้อง' : 'เข้าร่วมห้อง';
  $('setupStep').textContent = kind === 'solo' ? 'Solo · Prepare' : kind === 'host' ? 'Online · Create room' : 'Online · Join room';
  $('diffStep').textContent = kind === 'host' ? '3' : '2';
  $('setupHint').textContent = kind === 'solo' ? 'สู้กับบอท ' + (loadout.total - 1) + ' ตัว · ระดับ ' + DIFFS[loadout.diff].name
    : kind === 'host' ? 'สร้างห้องแล้วจะได้รหัสห้องไว้ส่งให้เพื่อน · ปรับระดับบอทในห้องได้อีก'
    : 'เลือกตัวละคร แล้วกดเข้าร่วมห้อง';
  $('roomName').value = settings.roomName || ''; $('roomName').placeholder = 'ห้องของ ' + settings.name; $('roomPw').value = settings.roomPw || '';
  // legends
  $('legendGrid').innerHTML = LEGENDS.map((l) => `<div class="lcard ${l.id === loadout.legend ? 'sel' : ''}" data-id="${l.id}" style="--c:${l.color}"><div class="lic">${l.icon}</div><div class="ln">${l.name}</div><div class="lr">${l.role}</div></div>`).join('');
  for (const el of document.querySelectorAll('.lcard')) el.onclick = () => { loadout.legend = el.dataset.id; buildSetup(setupMode); };
  const L = legendOf(loadout.legend);
  showLegendPreview(L);
  $('legendInfo').innerHTML = `<h2 style="color:${L.color}">${L.name} <small>${L.role}</small></h2><p class="lore">${L.lore}</p>
    <div class="ab"><span class="tag">P</span><b>${L.passive.name}</b><p>${L.passive.desc}</p></div>
    <div class="ab"><span class="tag q">Q</span><b>${L.tac.name}</b> <em>CD ${L.tac.cd}s</em><p>${L.tac.desc}</p></div>
    <div class="ab"><span class="tag z">Z</span><b>${L.ult.name}</b> <em>${L.ult.charge}s</em><p>${L.ult.desc}</p></div>`;
  const opts = Object.values(WEAPONS).map((w) => `<option value="${w.id}">${w.name} — ${w.cls}</option>`).join('');
  $('w1Sel').innerHTML = opts; $('w2Sel').innerHTML = opts;
  $('w1Sel').value = loadout.w1; $('w2Sel').value = loadout.w2;
  $('w1Sel').onchange = () => { loadout.w1 = $('w1Sel').value; saveLoadout(); wStats(); };
  $('w2Sel').onchange = () => { loadout.w2 = $('w2Sel').value; saveLoadout(); wStats(); };
  wStats();
  $('diffBtns').innerHTML = Object.entries(DIFFS).map(([k, d], i) => `<button class="dbtn ${k === loadout.diff ? 'sel' : ''}" data-k="${k}"><b>${d.name}</b><small>${d.desc}</small></button>`).join('');
  for (const el of document.querySelectorAll('.dbtn')) el.onclick = () => { loadout.diff = el.dataset.k; saveLoadout(); buildSetup(setupMode); };
  $('totalRange').value = loadout.total; $('totalVal').textContent = loadout.total;
  $('totalRange').oninput = () => { loadout.total = +$('totalRange').value; $('totalVal').textContent = loadout.total; saveLoadout(); };
  saveLoadout();
  showScreen('setup');
}
// ---------------- character select: live 3D robot banner ----------------
const preview = { renderer: null, scene: null, cam: null, rig: null, id: null, c: {} };
function showLegendPreview(L) {
  const box = $('legendBanner');
  box.style.setProperty('--c', L.color);
  $('bannerName').textContent = L.name; $('bannerRole').textContent = L.role;
  if (!preview.renderer) {
    preview.renderer = new THREE.WebGLRenderer({ canvas: $('legendCanvas'), antialias: true, alpha: true });
    preview.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    preview.renderer.toneMapping = THREE.ACESFilmicToneMapping; preview.renderer.toneMappingExposure = 1.2;
    preview.scene = new THREE.Scene();
    preview.cam = new THREE.PerspectiveCamera(32, 290 / 330, 0.1, 50);
    preview.cam.position.set(0, 1.15, 4.6); preview.cam.lookAt(0, 0.95, 0);
    preview.scene.add(new THREE.HemisphereLight(0xffffff, 0x303040, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 3, 3); preview.scene.add(key);
    preview.rim = new THREE.DirectionalLight(0xffffff, 3); preview.rim.position.set(-2.5, 2, -3); preview.scene.add(preview.rim);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.04, 40), new THREE.MeshBasicMaterial({ color: 0x0a0f14, transparent: true, opacity: 0.7 }));
    disc.position.y = -0.02; preview.scene.add(disc);
    preview.ring = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.012, 6, 60), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    preview.ring.rotation.x = Math.PI / 2; preview.scene.add(preview.ring);
  }
  if (preview.id !== L.id) {
    if (preview.rig) preview.scene.remove(preview.rig.g);
    preview.rig = Robots.makeRobot({ legend: L.id, paint: hexOf(L.color), accent: 0xe8fbff });
    preview.rig.g.rotation.y = 0.6; preview.scene.add(preview.rig.g);
    preview.id = L.id;
  }
  preview.rim.color.set(L.color); preview.ring.material.color.set(L.color);
}
function renderLegendPreview(dt) {
  if (!preview.rig || $('setup').style.display !== 'flex') return;
  preview.rig.g.rotation.y += dt * 0.5;
  Robots.poseRobot(preview.c, preview.rig, dt, 0, 0, 'alive', false, false);
  preview.renderer.render(preview.scene, preview.cam);
}
function wStats() {
  const f = (w) => `<b>${w.name}</b> ${w.cls} · DMG ${w.dmg}${w.pellets > 1 ? '×' + w.pellets : ''} · ${w.rpm} RPM · Mag ${w.mag} · Zoom ${w.zoom}x`;
  $('wStats').innerHTML = f(WEAPONS[loadout.w1]) + '<br>' + f(WEAPONS[loadout.w2]);
}
function showLobby() {
  $('lobbyHostInfo').style.display = mode === 'host' && !lobby.online ? '' : 'none';
  const showCode = lobby.online && lobby.code;
  $('lobbyCode').style.display = showCode ? '' : 'none';
  if (showCode) $('lobbyCode').innerHTML = '<div><div class="lbl">รหัสห้อง' + (mode === 'host' && lobby.pw ? ' · 🔒 มีรหัสผ่าน' : '') + '</div><div class="code">' + lobby.code + '</div></div><div class="sp"></div>' +
    '<div class="muted" style="font-size:13px;max-width:330px;line-height:1.5">' + (mode === 'host' ? 'เพื่อนกด เล่นออนไลน์ → เข้าเซิร์ฟเวอร์เดียวกัน → เลือกห้องนี้ หรือใส่รหัส' : 'อยู่ในห้องนี้แล้ว — หลังจบแมตช์ทุกคนจะกลับมาที่ห้องนี้อัตโนมัติ') + '</div>' +
    '<button class="btn sm" id="btnCopyCode">คัดลอก</button>';
  if (showCode) $('btnCopyCode').onclick = () => { require('electron').clipboard.writeText(lobby.code); toast('คัดลอกรหัสห้องแล้ว', 1.2); $('btnCopyCode').textContent = 'คัดลอกแล้ว ✓'; };
  $('btnLobbyStart').style.display = mode === 'host' ? '' : 'none';
  $('lobbyWait').textContent = mode === 'host' ? '' : 'รอโฮสต์เริ่มเกม...';
  if (mode === 'host') {
    $('lobbyIps').innerHTML = (lobby.ips.length ? lobby.ips : ['(ไม่พบ IP)']).map((ip) => `<code>${ip}:${lobby.port}</code>`).join(' ');
    if (lobby.online) { if (lobby.code) setLobbyStatus('ห้องเปิดอยู่ · รอเพื่อนเข้า'); }
    else setLobbyStatus('ห้อง LAN เปิดแล้ว — ให้เพื่อนเลือก "เข้าห้องด้วย IP" แล้วใส่ IP ด้านบน');
    renderLobby({ diff: loadout.diff, total: loadout.total });
  } else renderLobby(null);
  showScreen('lobby');
}
function renderLobby(cfg) {
  const cards = lobby.players.map((p) => { const L = legendOf(p.legend); return `<div class="lp" style="--c:${L.color}"><span class="lic" style="color:${L.color}">${L.icon}</span><div class="nm"><b>${escapeHtml(p.name)}</b><small>${L.name} · ${L.role}</small></div>${p.id === 0 ? '<em>HOST</em>' : ''}${p.id === myId ? '<em class="you">คุณ</em>' : ''}</div>`; });
  for (let i = cards.length; i < Math.max(4, cards.length + (cards.length % 2)); i++) cards.push('<div class="lp empty">ว่าง</div>');
  $('lobbyPlayers').innerHTML = cards.join('');
  if (cfg) {
    lobby.cfg = cfg;
    const nb = Math.max(0, cfg.total - lobby.players.length);
    $('lobbyCfg').innerHTML = '<span class="k">ความโหดบอท</span> <b>' + DIFFS[cfg.diff].name + '</b><br><span class="k">ผู้เล่นรวม</span> <b>' + cfg.total + ' คน</b><br><span class="k">คน / บอท</span> <b>' + lobby.players.length + ' / ' + nb + '</b>';
  }
  // the host can change the match settings between rounds
  const ctl = $('lobbyHostCtl');
  if (mode === 'host') {
    if (!ctl.dataset.built) {
      ctl.dataset.built = '1';
      ctl.innerHTML = '<div class="divider">ปรับได้ (โฮสต์)</div><label class="field"><span class="flabel">ความโหดบอท</span><select id="lobbyDiff">' + Object.entries(DIFFS).map(([k, d]) => '<option value="' + k + '">' + d.name + '</option>').join('') + '</select></label>' +
        '<label class="field" style="margin-top:10px"><span class="flabel">ผู้เล่นรวม</span><div class="range-row"><input type="range" id="lobbyTotal" min="2" max="60" step="1"><span class="range-val" id="lobbyTotalVal"></span></div></label>';
      $('lobbyDiff').onchange = () => { loadout.diff = $('lobbyDiff').value; saveLoadout(); broadcastLobby(); };
      $('lobbyTotal').oninput = () => { loadout.total = +$('lobbyTotal').value; $('lobbyTotalVal').textContent = loadout.total; saveLoadout(); broadcastLobby(); };
    }
    $('lobbyDiff').value = loadout.diff; $('lobbyTotal').value = loadout.total; $('lobbyTotalVal').textContent = loadout.total;
    ctl.style.display = '';
  } else { ctl.style.display = 'none'; ctl.innerHTML = ''; delete ctl.dataset.built; }
}
function setLobbyStatus(t) { $('lobbyStatus').textContent = t; }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function applyAudioSettings() {
  sfx.setVolume(settings.volume); sfx.setMusicVolume(settings.music);
  sfx.setCategory('gun', settings.volGun); sfx.setCategory('step', settings.volStep); sfx.setCategory('sfx', settings.volSfx);
  sfx.setCategory('ui', settings.volUi); sfx.setCategory('amb', settings.volAmb);
}
function buildSettings(ret) {
  settingsReturn = ret;
  const rng = ([k, label, mn, mx, st, sub]) => `<label class="srow"><span>${label}${sub ? '<small>' + sub + '</small>' : ''}</span><input type="range" min="${mn}" max="${mx}" step="${st}" value="${settings[k]}" data-k="${k}"><input type="number" min="${mn}" max="${mx}" step="${st}" value="${settings[k]}" data-k="${k}" class="num"></label>`;
  const grp = (t) => '</div><div class="sgroup"><h3>' + t + '</h3>';
  $('setRows').innerHTML = '<div class="sgroup"><h3>เมาส์</h3>' +
    rng(['sens', 'Sensitivity', 0.1, 10, 0.05, 'ใส่ค่าเดียวกับในเกมจริงได้']) +
    rng(['adsMult', 'ADS Multiplier', 0.2, 2, 0.05, 'ความไวตอนเล็ง']) +
    grp('ภาพ') +
    rng(['fov', 'FOV', 70, 110, 1, 'มุมมอง 70–110']) +
    `<label class="srow"><span>เงา<small>ปกติ = แนะนำ, ปิด = FPS สูงสุด</small></span><select id="shSel">${[['high', 'สูง (ทุกเฟรม)'], ['normal', 'ปกติ (แนะนำ, FPS สูงกว่า)'], ['off', 'ปิด (FPS สูงสุด)']].map(([v, t]) => `<option value="${v}" ${settings.shadows === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` +
    `<label class="srow"><span>จำกัด FPS</span><select id="fpsSel">${[0, 60, 120, 144, 165, 240].map((v) => `<option value="${v}" ${+settings.fpsCap === v ? 'selected' : ''}>${v === 0 ? 'ไม่จำกัด' : v}</option>`).join('')}</select></label>
    <label class="srow"><span>แสดง FPS</span><input type="checkbox" id="fpsChk" ${settings.showFps ? 'checked' : ''}></label>
    <label class="srow"><span>สีเป้าเล็ง</span><input type="color" id="xhCol" value="${settings.xhair}"></label>` +
    grp('เสียง') + rng(['volume', 'ความดังรวม', 0, 1, 0.05, 'ปรับทุกเสียงพร้อมกัน']) +
    rng(['music', 'เพลง (BGM)', 0, 1, 0.05, 'เมนู · วงสุดท้าย · ตอนได้แชมป์']) +
    rng(['volGun', 'เสียงปืน', 0, 1.5, 0.05, 'ปืนทุกกระบอก ทั้งของเราและศัตรู']) +
    rng(['volStep', 'เสียงเท้า', 0, 1.5, 0.05, 'เสียงเดิน/วิ่งของทุกคน']) +
    rng(['volSfx', 'เอฟเฟกต์', 0, 1.5, 0.05, 'สกิล · ระเบิด · ฮีล · ไอเทม · โดนยิง']) +
    rng(['volAmb', 'บรรยากาศ', 0, 1.5, 0.05, 'ลม · เสียงประจำโซน']) +
    rng(['volUi', 'เสียงปุ่ม / UI', 0, 1.5, 0.05]) +
    grp('การเล่น') +
    `<label class="srow"><span>วิ่งอัตโนมัติ<small>วิ่งตลอดโดยไม่ต้องกด Shift</small></span><input type="checkbox" id="asChk" ${settings.autoSprint ? 'checked' : ''}></label>
    <label class="srow"><span>พอร์ตเซิร์ฟเวอร์<small>ใช้ตอนเปิดเซิร์ฟเวอร์บนเครื่องนี้ (ค่าเริ่มต้น 7777)</small></span><span></span><input type="number" id="portIn" value="${settings.port}" min="1024" max="65535" class="num"></label></div>`;
  for (const el of document.querySelectorAll('#setRows input[data-k]')) el.oninput = () => {
    const k = el.dataset.k; settings[k] = +el.value;
    for (const o of document.querySelectorAll(`#setRows input[data-k="${k}"]`)) if (o !== el) o.value = el.value;
    if (k === 'volume' || k === 'music' || k.startsWith('vol')) applyAudioSettings();
    saveSettings();
  };
  $('fpsSel').onchange = () => { settings.fpsCap = +$('fpsSel').value; saveSettings(); };
  $('shSel').onchange = () => { settings.shadows = $('shSel').value; saveSettings(); applyShadows(); };
  $('fpsChk').onchange = () => { settings.showFps = $('fpsChk').checked; saveSettings(); };
  $('asChk').onchange = () => { settings.autoSprint = $('asChk').checked; saveSettings(); };
  $('xhCol').oninput = () => { settings.xhair = $('xhCol').value; document.documentElement.style.setProperty('--xh', settings.xhair); saveSettings(); };
  $('portIn').onchange = () => { settings.port = clamp(+$('portIn').value || 7777, 1024, 65535); saveSettings(); };
  showScreen('settings');
}

// wire buttons
$('nameInput').value = settings.name;
$('nameInput').oninput = () => { settings.name = $('nameInput').value.slice(0, 16) || 'Player'; saveSettings(); };
$('verText').textContent = 'เวอร์ชัน v' + GAME_VER + ' · ทุกคนในห้องต้องใช้เวอร์ชันเดียวกัน';
$('btnSolo').onclick = () => { sfx.init(); buildSetup('solo'); };
$('btnOnline').onclick = () => { sfx.init(); openOnline(); };
// ---------------- Online: server + room browser ----------------
let roomsCache = [];
function openOnline() { $('pwBox').style.display = 'none'; $('srvInput').value = srv.addr || settings.lastServer || ''; showScreen('online'); ipcRenderer.invoke('server-status').then(onServerStatus); if (srv.http) refreshRooms(); else renderServerUI(); }
function connectServer(addr, local) {
  const s = serverFromAddr(addr);
  if (!s) { toast('ใส่ที่อยู่เซิร์ฟเวอร์ก่อน', 1.5); $('srvInput').focus(); return; }
  srv.ws = s.ws; srv.http = s.http; srv.addr = addr.trim(); srv.local = !!local; srv.ok = false;
  if (!local) { settings.lastServer = srv.addr; saveSettings(); }
  refreshRooms();
}
function renderServerUI() {
  $('roomSect').style.display = srv.ok ? '' : 'none';
  if (!srv.http) { const st = $('srvStatus'); st.className = 'srv'; st.textContent = 'ยังไม่ได้เข้าเซิร์ฟเวอร์ — ใส่ที่อยู่ที่เพื่อนส่งมา หรือเปิดเซิร์ฟเวอร์เองด้านล่าง'; }
}
// this PC's own server (started from the game, runs until you close it or the game)
let myServer = { running: false };
function onServerStatus(st) {
  myServer = st || { running: false };
  const box = $('myServer');
  $('btnSrvOpen').style.display = myServer.running ? 'none' : '';
  $('btnSrvStop').style.display = myServer.running ? '' : 'none';
  if (!myServer.running) { box.style.display = 'none'; return; }
  box.style.display = '';
  const pub = myServer.publicUrl ? myServer.publicUrl.replace(/^https:\/\//, '') : '';
  let h = '<b>🖥 เซิร์ฟเวอร์ของคุณเปิดอยู่</b><br>';
  const pubReady = pub && myServer.tunnel !== 'dns';
  if (pub && !pubReady) h += '<span style="opacity:.6">ที่อยู่สำหรับเพื่อน: <code style="color:#aaa">' + pub + '</code></span><br><span style="color:#ffd060">⏳ กำลังเตรียมที่อยู่ให้เพื่อนเข้าได้ (ประมาณ 1 นาที) — รอให้ขึ้น ✅ ก่อนค่อยส่งให้เพื่อน</span><br>';
  else if (pub) h += '✅ ส่งที่อยู่นี้ให้เพื่อน (เล่นได้จากทุกที่): <code>' + pub + '</code><button class="ghost" id="btnCopySrv">คัดลอก</button><br>';
  else if (myServer.tunnel === 'missing') h += '<span style="color:#ffb060">ไม่พบโปรแกรม cloudflared — เพื่อนที่อยู่คนละที่จะเข้าไม่ได้ (ติดตั้งด้วยคำสั่ง <code>winget install Cloudflare.cloudflared</code> แล้วเปิดเซิร์ฟเวอร์ใหม่)</span><br>';
  else if (myServer.tunnel === 'starting') h += 'กำลังสร้างที่อยู่สำหรับเพื่อนที่อยู่คนละที่... (ประมาณ 5-15 วิ)<br>';
  else if (myServer.tunnel === 'stopped' || myServer.tunnel === 'error') h += '<span style="color:#ffb060">ทางเชื่อมสำหรับเพื่อนคนละที่หลุด — กดปิดแล้วเปิดเซิร์ฟเวอร์ใหม่</span><br>';
  h += '<span style="opacity:.75">เพื่อนที่อยู่ Wi-Fi เดียวกันใช้: ' + (myServer.ips || []).map((ip) => '<code>' + ip + '</code>').join(' ') + '</span>';
  box.innerHTML = h;
  if (pubReady) $('btnCopySrv').onclick = () => { require('electron').clipboard.writeText(pub); $('btnCopySrv').textContent = 'คัดลอกแล้ว ✓'; };
}
ipcRenderer.on('server-status', (e, st) => { onServerStatus(st); if (process.env.DZT_TEST) console.log('SRVSTATUS tunnel=' + st.tunnel + ' url=' + st.publicUrl); });
$('btnSrvConnect').onclick = () => connectServer($('srvInput').value, false);
$('srvInput').onkeydown = (e) => { if (e.key === 'Enter') $('btnSrvConnect').onclick(); };
$('btnSrvOpen').onclick = async () => {
  sfx.click();
  $('btnSrvOpen').disabled = true;
  const r = await ipcRenderer.invoke('server-start', +settings.port || 7777);
  $('btnSrvOpen').disabled = false;
  if (!r.ok) { toast('เปิดเซิร์ฟเวอร์ไม่สำเร็จ: ' + r.error, 3, 'bad'); return; }
  onServerStatus({ running: true, port: r.port, ips: r.ips, publicUrl: r.publicUrl, tunnel: 'starting' });
  connectServer('127.0.0.1:' + r.port, true);
  $('srvInput').value = '';
};
$('btnSrvStop').onclick = async () => {
  if (!confirm('ปิดเซิร์ฟเวอร์? ทุกห้องบนเซิร์ฟเวอร์นี้จะปิด และเพื่อนจะหลุด')) return;
  await ipcRenderer.invoke('server-stop');
  if (srv.local) { srv.ws = srv.http = srv.addr = ''; srv.ok = false; srv.local = false; roomsCache = []; renderRooms(); }
  onServerStatus({ running: false }); renderServerUI();
};
async function refreshRooms() {
  const st = $('srvStatus'); st.className = 'srv'; st.textContent = 'กำลังเชื่อมต่อเซิร์ฟเวอร์...';
  const t0 = performance.now();
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
    if (!srv.http) { renderServerUI(); return; }
    const r = await fetch(srv.http + '/rooms', { signal: ctl.signal, cache: 'no-store' }); clearTimeout(to);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    roomsCache = await r.json();
    srv.ok = true;
    st.className = 'srv ok'; st.textContent = '● อยู่ในเซิร์ฟเวอร์ ' + (srv.local ? 'ของคุณเอง' : srv.addr) + ' · ping ~' + Math.round(performance.now() - t0) + ' ms · เปิดอยู่ ' + roomsCache.length + ' ห้อง';
  } catch (e) { roomsCache = []; srv.ok = false; st.className = 'srv bad'; st.textContent = '● เข้าเซิร์ฟเวอร์ ' + srv.addr + ' ไม่ได้ — เช็คที่อยู่ว่าถูกไหม เซิร์ฟเวอร์ยังเปิดอยู่ไหม (ถ้าเพื่อนเพิ่งเปิดเซิร์ฟเวอร์ ให้รอเขาขึ้น ✅ ก่อน) แล้วกดรีเฟรช'; }
  $('roomSect').style.display = srv.ok ? '' : 'none';
  renderRooms();
}
function renderRooms() {
  const el = $('roomList');
  if (!roomsCache.length) { el.innerHTML = '<div class="roomEmpty">ยังไม่มีห้องเปิด — กด "+ สร้างห้อง" เพื่อเปิดห้องเอง</div>'; return; }
  el.innerHTML = roomsCache.map((r, i) => {
    const bad = r.ver !== GAME_VER, dis = bad || r.started;
    const why = r.started ? 'กำลังเล่นอยู่' : bad ? 'คนละเวอร์ชัน (v' + escapeHtml(r.ver) + ')' : 'รอผู้เล่น';
    return '<div class="room' + (dis ? ' dis' : '') + '" data-i="' + i + '"><div><b>' + (r.locked ? '🔒 ' : '') + escapeHtml(r.name || r.code) + '</b><small>โฮสต์: ' + escapeHtml(r.host) + ' · ' + why + '</small></div>' +
      '<div>👤 ' + r.players + '</div><div>' + ((DIFFS[r.diff] && DIFFS[r.diff].name) || r.diff) + '</div><code>' + r.code + '</code></div>';
  }).join('');
  for (const row of el.querySelectorAll('.room')) row.onclick = () => {
    const r = roomsCache[+row.dataset.i]; if (!r) return;
    if (r.started) { toast('ห้องนี้เริ่มเกมไปแล้ว', 1.5); return; }
    if (r.ver !== GAME_VER) { toast('ห้องนี้ใช้ v' + r.ver + ' แต่เกมคุณเป็น v' + GAME_VER, 2.5, 'bad'); return; }
    sfx.click();
    if (r.locked) askPassword(r); else startJoin({ code: r.code, pw: '', name: r.name || r.code });
  };
}
function askPassword(r, msg) {
  pendingJoin = { code: r.code, pw: '', name: r.name || r.code };
  $('pwTitle').textContent = '🔒 ' + (r.name || r.code) + ' — ' + (msg || 'ใส่รหัสผ่านห้อง');
  $('pwBox').style.display = ''; $('pwInput').value = ''; $('pwInput').focus();
}
function startJoin(j) { pendingJoin = j; buildSetup('ojoin'); }
$('btnPwOk').onclick = () => { if (!pendingJoin) return; const pw = $('pwInput').value; if (!pw) { $('pwInput').focus(); return; } $('pwBox').style.display = 'none'; startJoin({ ...pendingJoin, pw }); };
$('pwInput').onkeydown = (e) => { if (e.key === 'Enter') $('btnPwOk').onclick(); };
$('btnPwCancel').onclick = () => { $('pwBox').style.display = 'none'; pendingJoin = null; };
$('btnCreateRoom').onclick = () => { if (!srv.ok) { toast('เข้าเซิร์ฟเวอร์ก่อน', 1.5); return; } buildSetup('host'); };
$('btnJoinCode').onclick = () => {
  const code = $('codeInput').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,6}$/.test(code)) { toast('ใส่รหัสห้อง 5 ตัว เช่น K7QX2', 2); $('codeInput').focus(); return; }
  const r = roomsCache.find((x) => x.code === code);
  if (r && r.locked) askPassword(r); else startJoin({ code, pw: '', name: r ? (r.name || code) : code });
};
$('codeInput').onkeydown = (e) => { if (e.key === 'Enter') $('btnJoinCode').onclick(); };
$('btnRefreshRooms').onclick = () => refreshRooms();
$('btnOnlineBack').onclick = () => showScreen('mainMenu');
setInterval(() => { if ($('online').style.display === 'flex' && $('pwBox').style.display === 'none' && srv.http) refreshRooms(); }, 10000);
$('btnSettings').onclick = () => buildSettings('mainMenu');
$('btnControls').onclick = () => showScreen('controls');
$('btnQuit').onclick = () => ipcRenderer.send('quit');
$('btnBack').onclick = () => { if (setupMode === 'solo') showScreen('mainMenu'); else openOnline(); };
$('btnSetBack').onclick = () => showScreen(settingsReturn);
$('btnCtrlBack').onclick = () => showScreen('mainMenu');
$('btnGo').onclick = () => {
  sfx.init();
  if (setupMode === 'solo') { mode = 'solo'; myId = 0; startMatch({ diff: loadout.diff, total: loadout.total }); }
  else if (setupMode === 'host') { settings.roomName = $('roomName').value.trim(); settings.roomPw = $('roomPw').value; saveSettings(); hostOnline(); }
  else if (setupMode === 'ojoin') { if (pendingJoin) joinOnline(pendingJoin.code, pendingJoin.pw); }

};
$('btnLobbyStart').onclick = () => {
  if (mode !== 'host') return;
  const cfg = { diff: loadout.diff, total: Math.max(loadout.total, lobby.players.length), seed: Math.floor(Math.random() * 1e9) };
  net && net.send({ t: 'start', cfg, players: lobby.players });
  startMatch(cfg);
};
$('btnLobbyLeave').onclick = () => { const wasOnline = lobby.online; quitToMenu(); if (wasOnline) openOnline(); };
$('btnResume').onclick = () => resumeGame();
$('btnPauseSettings').onclick = () => buildSettings('pause');
$('btnPauseQuit').onclick = () => quitToMenu();
$('btnAgain').onclick = () => { if (mode === 'solo') startMatch({ diff: loadout.diff, total: loadout.total }); else returnToLobby(); };
$('btnOverMenu').onclick = () => { const online = mode !== 'solo'; quitToMenu(); if (online) openOnline(); };
$('bag').addEventListener('mousedown', (e) => {
  if (!P) return;
  if (e.target === $('bag') && e.button === 0 && !bagDrag.key) { closeBag(); return; }   // click the dark backdrop = close
  if (bagDrag.suppress) return;
  const d = e.target.closest('[data-drop]'); if (d) { dropWeapon(+d.dataset.drop); renderBag(); return; }
  const u = e.target.closest('[data-use]'); if (u) { startHeal(u.dataset.use); renderBag(); }
});

showScreen('mainMenu');
requestAnimationFrame(loop);
$('clickLock').addEventListener('mousedown', () => { if (state === 'playing' && !(P && P.bagOpen)) lockPointer(); });
setInterval(() => { const e = $('clickLock'); if (e) e.style.display = (state === 'playing' && !locked) ? 'block' : 'none'; }, 200);
// ---- automated self-test (DZT_TEST=1)
if (process.env.DZT_TEST) {
  window.onerror = (m, s, l, c, e) => console.error('ERR', m, l, c, e && e.stack);
  if (process.env.DZT_RESP) {
    mode = 'solo'; startMatch({ diff: 'dummy', total: 4 });
    setTimeout(() => {
      P.state = 'alive'; P.weapons[0] = makeWeapon('ranger'); P.weapons[1] = makeWeapon('breaker'); P.cur = 0; P.ammo.heavy = 90; P.inv.medkit = 3; P.nades.frag = 2;
      killLocal('b0');
      const box = lootBoxes[lootBoxes.length - 1];
      console.log('RESP died state=' + P.state + ' kept=' + JSON.stringify(P.keptGuns) + ' boxItems=' + JSON.stringify(box && (box.items || box.loot)));
      setTimeout(() => console.log('RESP after state=' + P.state + ' guns=' + P.weapons.map((w) => w && w.def.id + ':' + w.mag).join(',') + ' cur=' + P.cur + ' ammo=' + JSON.stringify(P.ammo) + ' inv=' + JSON.stringify(P.inv) + ' nades=' + JSON.stringify(P.nades)), 5000);
      setTimeout(() => ipcRenderer.send('quit'), 5600);
    }, 1200);
    return;
  }
  if (process.env.DZT_FRAMES) { let last = performance.now(); const log = []; const tick = () => { const t = performance.now(); log.push([t, t - last]); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    const T0 = performance.now(); setInterval(() => window.__frameReport(performance.now() - 500, 't=' + ((performance.now() - T0) / 1000).toFixed(1) + (match && match.champ ? ' CHAMP' : '') + (match && match.over ? ' OVER' : '')), 500);
    window.__frameReport = (from, label) => { const seg = log.filter(([t]) => t >= from); const worst = seg.map((x) => x[1]).sort((a, b) => b - a).slice(0, 5).map((v) => v.toFixed(0)); const avg = seg.reduce((s2, x) => s2 + x[1], 0) / Math.max(1, seg.length); console.log('FRAMES ' + label + ' n=' + seg.length + ' avg=' + avg.toFixed(1) + 'ms worst=' + worst.join(',')); }; }
  if (process.env.DZT_CHAMP) {
    mode = 'solo'; startMatch({ diff: 'dummy', total: 4 });
    setTimeout(() => {
      const s0 = world.spawns[2]; P.pos.copy(s0); P.state = 'alive'; P.onGround = true; P.pitch = 0; P.weapons[0] = makeWeapon('vanguard'); P.cur = 0; P.weapons[0].model.group.visible = true; P.fists.model.group.visible = false; P.inv.syringe = 2; P.hp = 60;
      if (process.env.DZT_SPLIT) { match.time = 2; setTimeout(() => { match.time = 30; console.log('CHAMP win now'); }, 1000); } else match.time = 30; for (const b of bots) { b.state = 'out'; b.lives = 0; b.mesh.g.visible = false; }
    }, +(process.env.DZT_CHAMPAT || 1200));
    setTimeout(() => {
      if (window.__frameReport) { const t0 = performance.now() - 1200; window.__frameReport(t0, 'win-1.2s'); }
      console.log('CHAMP champ=' + !!(match.champ) + ' over=' + match.over + ' state=' + state + ' banner=' + $('champBanner').style.display + ' music=' + sfx.musicName + ' screen=' + visibleScreen());
      const x0 = P.pos.x; keys.KeyW = true; mouse.l = true; pressed.KeyE = true; setTimeout(() => { mouse.l = false; startHeal('syringe'); }, 900);
      setTimeout(() => { keys.KeyW = false; mouse.l = false; openBag(); console.log('CHAMP moved=' + (Math.abs(P.pos.x - x0) + Math.abs(P.pos.z - world.spawns[2].z)).toFixed(1) + ' shots=' + match.shots + ' healing=' + !!P.heal + ' bagOpen=' + !!P.bagOpen + ' count=' + $('cbCount').textContent + ' screen=' + visibleScreen()); if (process.env.DZT_CHAMP !== 'auto') pressed.Enter = true; }, 1500);
      setTimeout(() => console.log('CHAMP results screen=' + visibleScreen() + ' over=' + match.over + ' title=' + $('overTitle').textContent + ' music=' + sfx.musicName), 2200);
      setTimeout(() => { console.log('CHAMP chain screen=' + visibleScreen() + ' over=' + match.over + ' title=' + $('overTitle').textContent + ' music=' + sfx.musicName + ' playing=' + (sfx.mus.length && !sfx.mus[sfx.mus.length - 1].el.paused)); ipcRenderer.send('quit'); }, 7600);
    }, +(process.env.DZT_CHAMPAT || 1200) + 1200);
    return;
  }
  if (process.env.DZT_GRAVE) {
    mode = 'solo'; startMatch({ diff: 'dummy', total: 4 });
    setTimeout(() => {
      const s0 = world.spawns[3]; P.pos.copy(s0); P.vel.set(0, 0, 0); P.state = 'alive'; P.onGround = true; P.yaw = 0; P.pitch = -0.32; P.spawnProtect = now + 99;
      const b = bots[0]; b.state = 'alive'; b.pos.set(P.pos.x, world.groundY(P.pos.x, P.pos.z - 4.5, P.pos.y + 1), P.pos.z - 4.5); b.yaw = 0; b.name = 'NeonFox';
      b.inv = { syringe: 2, medkit: 1, cell: 0, battery: 1 };
      killBot(b, 'h' + myId);
      for (const o of bots.slice(1)) o.pos.set(0, -200, 0);
      console.log('GRAVE graves=' + graves.length + ' boxes=' + lootBoxes.length + ' floor=' + floorItems.length);
    }, 1200);
    setTimeout(() => ipcRenderer.send('quit'), 4200);
    return;
  }
  if (process.env.DZT_SETSHOT) { setTimeout(() => { buildSettings('mainMenu'); const r = document.querySelector('#setRows input[data-k="volGun"]'); if (r) r.scrollIntoView(); }, 1500); return; }
  if (process.env.DZT_ESC) {
    const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    const out = [];
    const step = (name, open) => { open(); const before = visibleScreen(); esc(); out.push(name + ':' + before + '->' + visibleScreen()); };
    setTimeout(() => {
      step('settings', () => buildSettings('mainMenu'));
      step('controls', () => showScreen('controls'));
      step('setup', () => buildSetup('solo'));
      step('online', () => openOnline());
      step('menu', () => showScreen('mainMenu'));
      console.log('ESC ' + out.join(' | ') + ' cats=' + JSON.stringify(sfx.cat) + ' amb=' + (sfx.ambBus && sfx.ambBus.gain.value));
      mode = 'solo'; startMatch({ diff: 'dummy', total: 4 });
      setTimeout(() => { pauseGame(); setTimeout(() => { const b = visibleScreen(); esc(); console.log('ESC pause:' + b + '->' + (visibleScreen() || 'none') + ' state=' + state); openBag(); esc(); console.log('ESC bag closed=' + !P.bagOpen); buildSettings('pause'); esc(); console.log('ESC pauseSettings->' + visibleScreen()); ipcRenderer.send('quit'); }, 500); }, 1500);
    }, 1500);
    return;
  }
  if (process.env.DZT_HITBOX) {
    mode = 'solo'; startMatch({ diff: 'dummy', total: 4 });
    setTimeout(() => {
      const b = bots[0]; b.state = 'alive'; b.pos.set(0, 0, 0); b.yaw = 0; b.crouch = 0;
      // shooter stands 10 m in FRONT of the bot (bot faces -z), shooting along +z
      const shoot = (x, y, label) => { const r = charRayHit(b, new V3(x, y, -10), new V3(0, 0, 1), 50); console.log('HB ' + label + ' -> ' + (r ? (r.head ? 'HEAD x' + WEAPONS.vanguard.head : r.limb ? 'LIMB x' + LIMB_MULT : 'BODY x1') + ' dmg=' + (14 * (r.head ? WEAPONS.vanguard.head : r.limb ? LIMB_MULT : 1)).toFixed(1) : 'miss')); };
      shoot(0, 1.66, 'head'); shoot(0.05, 1.25, 'chest (behind the gun?)'); shoot(0, 1.1, 'belly'); shoot(0.1, 0.5, 'leg'); shoot(0.3, 1.3, 'right arm'); shoot(-0.3, 1.2, 'left arm'); shoot(0.6, 1.2, 'beside'); shoot(0, 2.0, 'above');
      const side = (y, label) => { const r = charRayHit(b, new V3(-10, y, 0), new V3(1, 0, 0), 50); console.log('HB side ' + label + ' -> ' + (r ? (r.head ? 'HEAD' : r.limb ? 'LIMB' : 'BODY') : 'miss')); };
      side(1.66, 'head'); side(1.2, 'chest'); side(0.5, 'leg');
      b.crouch = 1; shoot(0, 1.21, 'crouch head'); shoot(0, 1.66, 'crouch old-head-height');
      ipcRenderer.send('quit');
    }, 1500);
    return;
  }
  // rematch flow: match ends -> everyone back in the same room -> host starts round 2
  if (process.env.DZT_REMATCH) {
    const where = () => 'state=' + state + ' screen=' + (['lobby', 'over', 'online', 'mainMenu'].find((id) => $(id).style.display === 'flex') || 'game') + ' match=' + !!match + ' players=' + lobby.players.length + ' code=' + lobby.code + ' net=' + !!net;
    if (process.env.DZT_NET === 'host') {
      setTimeout(() => { console.log('RM host force end; ' + where()); net.send({ t: 'end', winner: myId, name: P.name }); endMatch(true, P.name, true); console.log('RM host after end; ' + where() + ' btnAgain=' + $('btnAgain').textContent); }, 14000);
      setTimeout(() => console.log('RM host +13s; ' + where() + ' status=' + $('lobbyStatus').textContent), 27500);
      setTimeout(() => { $('btnLobbyStart').onclick(); }, 29000);
      setTimeout(() => console.log('RM host round2; ' + where() + ' humans=' + humans.size), 31500);
    } else {
      setTimeout(() => console.log('RM client before end; ' + where()), 13500);
      setTimeout(() => console.log('RM client after end; ' + where() + ' sub=' + $('overSub').textContent + ' count=' + $('overCount').textContent), 16000);
      setTimeout(() => console.log('RM client +13s; ' + where() + ' status=' + $('lobbyStatus').textContent), 27800);
      setTimeout(() => console.log('RM client round2; ' + where() + ' humans=' + humans.size), 31800);
    }
  }
  // UI screenshots with sample data: DZT_UI=main|setup|online|lobby|settings|controls|over|pause
  if (process.env.DZT_UI) {
    const ui = process.env.DZT_UI;
    settings.name = 'PRK'; $('nameInput').value = 'PRK';
    if (ui === 'setup') buildSetup('host');
    if (ui === 'online') {
      openOnline();
      setTimeout(() => {
        srv.addr = 'faq-painting-ate-acids.trycloudflare.com'; srv.http = 'x'; srv.ok = true;
        roomsCache = [
          { code: 'K7QX2', name: 'ห้องซ้อมเย็นนี้', host: 'PRK', ver: GAME_VER, diff: 'hard', total: 60, players: 3, started: false, locked: true },
          { code: 'M9KF7', name: 'มาตีบอท Insane', host: 'Bank', ver: GAME_VER, diff: 'insane', total: 40, players: 2, started: false, locked: false },
          { code: 'R6U9U', name: 'Chill ranked', host: 'Mild', ver: GAME_VER, diff: 'normal', total: 60, players: 5, started: true, locked: false },
        ];
        const st = $('srvStatus'); st.className = 'srv ok'; st.textContent = 'อยู่ในเซิร์ฟเวอร์ ' + srv.addr + ' · ping ~42 ms · 3 ห้อง';
        $('roomSect').style.display = ''; renderRooms();
        onServerStatus({ running: true, port: 7777, ips: ['172.20.10.2'], publicUrl: 'https://faq-painting-ate-acids.trycloudflare.com', tunnel: 'ready' });
      }, 300);
    }
    if (ui === 'lobby') {
      mode = 'host'; lobby.online = true; lobby.code = 'K7QX2'; lobby.pw = 'x'; myId = 0;
      lobby.players = [{ id: 0, name: 'PRK', legend: 'vex' }, { id: 1, name: 'Bank', legend: 'pulse' }, { id: 2, name: 'Mild', legend: 'mend' }];
      showLobby(); setLobbyStatus('ห้องเปิดอยู่ · รอเพื่อนเข้า');
    }
    if (ui === 'settings') buildSettings('mainMenu');
    if (ui === 'controls') showScreen('controls');
    if (ui === 'pause') showScreen('pause');
    if (ui === 'over') {
      mode = 'host'; match = { final: true, backAt: performance.now() + 9000 };
      $('overEyebrow').textContent = 'Last one standing'; $('overTitle').textContent = 'CHAMPION'; $('overTitle').className = 'champ'; $('overSub').textContent = 'คุณคือผู้รอดชีวิตคนสุดท้าย';
      $('overStats').innerHTML = [['อันดับ', '#1'], ['Kills', 7], ['Knocks', 9], ['Damage', 1843], ['Accuracy', '31.4%'], ['Headshot', '18.2%'], ['เวลารอด', '7:12'], ['Legend', 'VEX']].map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
      setOverButtons(); state = 'over'; showScreen('over');
    }
    return;
  }
  if (process.env.DZT_SRVUI) { settings.name = 'PRK'; openOnline(); setTimeout(() => $('btnSrvOpen').onclick(), 800); setTimeout(() => console.log('SRVUI ver=' + GAME_VER + ' running=' + myServer.running + ' tunnel=' + myServer.tunnel + ' url=' + myServer.publicUrl + ' srvOk=' + srv.ok), 15000); return; }
  if (process.env.DZT_NET === 'host') { if (process.env.DZT_SERVER || process.env.DZT_OWNSRV) { settings.name = 'HostTest'; settings.roomName = 'Test Room'; if (process.env.DZT_PORT) settings.port = +process.env.DZT_PORT; settings.roomPw = process.env.DZT_PW || ''; if (process.env.DZT_OWNSRV) { openOnline(); $('btnSrvOpen').onclick().then(() => setTimeout(() => hostOnline(), 800)); } else { connectServer(process.env.DZT_SERVER); setTimeout(() => hostOnline(), 800); } } setTimeout(() => { console.log('TEST lobby code=' + lobby.code + ' status=' + $('lobbyStatus').textContent); $('btnLobbyStart').onclick(); }, +(process.env.DZT_START || 5000)); }
  else if (process.env.DZT_NET === 'client') {
    settings.name = 'Friend';
    if (process.env.DZT_SERVER) {
      openOnline(); connectServer(process.env.DZT_SERVER);
      setTimeout(() => { console.log('TEST rooms=' + JSON.stringify(roomsCache) + ' srv=' + $('srvStatus').textContent); const r = roomsCache[0]; if (!r) return; if (process.env.DZT_TRYPW !== undefined) joinOnline(r.code, process.env.DZT_TRYPW); else { $('roomList').querySelector('.room').onclick(); setTimeout(() => $('btnGo').onclick(), 200); } setTimeout(() => console.log('TEST joinStatus=' + $('lobbyStatus').textContent + ' players=' + lobby.players.length + ' online=' + ($('online').style.display) + ' pwBox=' + $('pwBox').style.display + ' pwTitle=' + $('pwTitle').textContent), 1500); }, 1500);
    }
  }
  else { mode = 'solo'; startMatch({ diff: process.env.DZT_DIFF || 'hard', total: 60 }); }
  let ticks = 0;
  { const gl = renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); console.log('GPU ' + (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?') + ' dpr=' + devicePixelRatio + ' size=' + innerWidth + 'x' + innerHeight); }
  if (process.env.DZT_SHADOWS) { settings.shadows = process.env.DZT_SHADOWS; applyShadows(); }
  if (process.env.DZT_DEATH) {
    setTimeout(() => {
      const s = world.spawns[0]; P.pos.copy(s); P.vel.set(0, 0, 0); P.state = 'alive'; P.onGround = true; P.yaw = 0; P.pitch = 0; P.spawnProtect = 0;
      bots.forEach((b, i) => { if (i === 0) { b.pos.set(s.x + 6, s.y, s.z - 22); b.state = 'alive'; b.hp = 64; b.shield = 30; b.shieldMax = 75; } else b.pos.set(0, -200, 0); });
    }, 500);
    setTimeout(() => {
      const b = bots[0];
      applyDamage(P, 10, false, 'b5', new V3(P.pos.x - 15, P.pos.y, P.pos.z), 'Hornet');
      for (let i = 0; i < 9; i++) applyDamage(P, 14, i % 3 === 0, 'b0', b.pos, 'Ranger');
      console.log('DEATH after hits state=' + P.state);
      setTimeout(() => { for (let i = 0; i < 18; i++) applyDamage(P, 14, false, 'b0', b.pos, 'Ranger'); console.log('DEATH state=' + P.state + ' killer=' + P.killer + ' card=' + $('deathCard').textContent); }, 300);
    }, 1500);
    setTimeout(() => console.log('DEATH live=' + $('dcKillerHP').textContent + ' text=' + $('deadText').textContent), 2600);
    setTimeout(() => ipcRenderer.send('quit'), 3500);
    return;
  }
  if (process.env.DZT_HIT) {
    setTimeout(() => { const s = world.spawns[0]; P.pos.copy(s); P.vel.set(0, 0, 0); P.state = 'alive'; P.onGround = true; P.yaw = 0; P.pitch = 0; P.spawnProtect = 0; for (const b of bots) b.pos.set(0, -200, 0); }, 500);
    // shooter to the right (+x is right when yaw=0) and one behind-left
    setTimeout(() => { damageLocal(18, new V3(P.pos.x + 20, P.pos.y, P.pos.z)); damageLocal(12, new V3(P.pos.x - 10, P.pos.y, P.pos.z + 15)); console.log('HIT hp=' + Math.round(P.hp) + ' sh=' + Math.round(P.shield) + ' aura=' + P.hitAura.toFixed(2) + ' active=' + indPool.filter((i) => i.t > 0).length); }, 1500);
    setTimeout(() => console.log('HIT later active=' + indPool.filter((i) => i.t > 0).length + ' aura=' + (P.hitAura || 0).toFixed(2) + ' glowShown=' + indPool.filter((i) => i.glow.style.display === 'block').length), 4000);
    setTimeout(() => ipcRenderer.send('quit'), 4500);
    return;
  }
  if (process.env.DZT_LANDT) {
    const t0 = performance.now(), landed = new Map(); let pT = -1;
    const iv = setInterval(() => {
      if (P.state === 'sky') { keys.KeyW = true; P.pitch = -75 * DEG; }
      const t = (performance.now() - t0) / 1000;
      if (pT < 0 && P.state !== 'sky') pT = t;
      for (const b of bots) if (b.state !== 'sky' && !landed.has(b)) landed.set(b, t);
      if (t > 30) { clearInterval(iv); const ts = [...landed.values()].sort((a, b) => a - b); const q = (p) => (ts[Math.floor(p * (ts.length - 1))] || 0).toFixed(1); console.log('LANDT player=' + pT.toFixed(1) + 's bots landed=' + ts.length + ' first=' + q(0) + ' p25=' + q(0.25) + ' median=' + q(0.5) + ' p75=' + q(0.75) + ' last=' + q(1)); ipcRenderer.send('quit'); }
    }, 20);
    return;
  }
  if (process.env.DZT_SKY) {
    if (process.env.DZT_SKY === 'w') setInterval(() => { if (P.state === 'sky') { keys.KeyW = true; P.pitch = -40 * DEG; } }, 20);
    if (process.env.DZT_SKY === 'dive') setInterval(() => { if (P.state === 'sky') P.pitch = -70 * DEG; }, 20);
    const t0 = performance.now(); setInterval(() => console.log('SKY t=' + ((performance.now() - t0) / 1000).toFixed(1) + ' state=' + P.state + ' alt=' + (P.alt || 0).toFixed(1) + ' tp=' + (P.tpCam || 0).toFixed(2) + ' mesh=' + (P.mesh && P.mesh.g.visible) + ' trails=' + skyTrails.count() + ' fps=' + $('fps').textContent + ' calls=' + renderer.info.render.calls), 500);
    setTimeout(() => ipcRenderer.send('quit'), +(process.env.DZT_SECS || 14) * 1000);
    return;
  }
  if (process.env.DZT_SND) {
    setTimeout(() => {
      const keys = Object.keys(require('./soundbank')).filter((k) => k !== 'MUSIC');
      const miss = keys.filter((k) => !sfx.has(k));
      console.log('SND bank=' + Object.keys(sfx.bank).length + '/' + keys.length + ' missing=' + miss.join(','));
      const p = new V3(P.pos.x + 6, P.pos.y, P.pos.z);
      const calls = [() => { for (const k of ['pistol', 'smg', 'ar', 'lmg', 'dmr', 'sg', 'sniper']) sfx.shot(k, 1, null); }, () => sfx.shot('ar', 1, p), () => sfx.step(null, 0.3, true), () => sfx.step(p, 1), () => sfx.reload('sg'), () => sfx.reload('sniper'), () => sfx.reload('ar'),
        () => sfx.draw(), () => sfx.inspect(), () => sfx.jump(), () => sfx.slide(), () => sfx.land(null, 1, true), () => sfx.whiz(p), () => sfx.impact(p, false), () => sfx.impact(p, true), () => sfx.nadePin(), () => sfx.nadeThrow(), () => sfx.nadeBounce(p), () => sfx.smoke(p), () => sfx.explosion(1, p),
        () => sfx.loot(), () => sfx.pickup('ammo'), () => sfx.pickup('item'), () => sfx.bag(), () => ['syringe', 'medkit', 'cell', 'battery'].forEach((i) => sfx.healStart(i)), () => sfx.heal(), () => sfx.knock(), () => sfx.death(), () => sfx.revive(), () => sfx.botDown(p), () => sfx.ringWarn(), () => sfx.ringHurt(), () => sfx.matchStart(),
        () => ['hover', 'click', 'confirm', 'back', 'select', 'notify'].forEach((k) => sfx.ui(k)), () => sfx.wheelOpen(), () => sfx.wheelTick(), () => sfx.shieldBreak(), () => sfx.hurt(), () => sfx.punch(), () => sfx.hit(true), () => sfx.kill(),
        () => { for (const m of ['grapple', 'grappleHit', 'padDeploy', 'padLaunch', 'sonar', 'overwatch', 'stim', 'whistle', 'barrageCall', 'domeUp', 'domeHit', 'wallUp', 'phaseIn', 'blink', 'droneUp', 'supplyCall', 'thud']) sfx[m](p); }];
      let err = 0; calls.forEach((c, i) => { try { sfx.budget = 0; sfx.b3 = 0; c(); } catch (e) { err++; console.log('SNDERR ' + i + ' ' + e.message); } });
      console.log('SND calls=' + calls.length + ' errors=' + err + ' music=' + sfx.musicName + ' musEls=' + sfx.mus.length + ' amb=' + Object.keys(sfx.amb).join(','));
    }, 4000);
    setTimeout(() => { console.log('SND later music=' + sfx.musicName + ' vol=' + (sfx.mus[0] && sfx.mus[0].el.volume.toFixed(2)) + ' playing=' + (sfx.mus[0] && !sfx.mus[0].el.paused) + ' amb=' + Object.entries(sfx.amb).map(([k, a]) => k + ':' + a.v).join(',')); ipcRenderer.send('quit'); }, 7000);
    return;
  }
  if (process.env.DZT_DBGMESH) setTimeout(() => {
    if (process.env.DZT_DBGMESH === 'phase') { const b0 = bots.find((b) => b.state === 'alive'); b0.phaseT = 3; setTimeout(() => console.log('DBG phased ghost=' + b0.mesh.ghost.visible + ' other=' + bots.filter((b) => b !== b0 && b.mesh.ghost.visible).length), 100); }
    const near = bots.filter((b) => b.state === 'alive').sort((a, b) => a.pos.distanceTo(P.pos) - b.pos.distanceTo(P.pos)).slice(0, 3);
    for (const b of near) { const out = []; b.mesh.g.traverseVisible((o) => { if (o.material && (o.material.transparent || o.material.opacity < 1)) out.push((o.geometry && o.geometry.type) + ':' + (o.geometry && o.geometry.parameters ? JSON.stringify(o.geometry.parameters).slice(0, 60) : '') + ' c=' + (o.material.color && o.material.color.getHexString()) + ' op=' + o.material.opacity + ' parent=' + (o.parent && o.parent.type) + ' xrayVis=' + b.mesh.xray.visible + ' ghostType=' + (b.mesh.ghost && b.mesh.ghost.type) + ' ghostVis=' + (b.mesh.ghost && b.mesh.ghost.visible) + ' parentIsGhost=' + (o.parent === b.mesh.ghost) + ' parentIsXray=' + (o.parent === b.mesh.xray) + ' pvis=' + o.parent.visible); }); console.log('DBG bot ' + b.legend.id + ' phaseT=' + b.phaseT + ' revealT=' + b.revealT + ' now=' + now.toFixed(1) + ' :: ' + out.join(' | ')); }
  }, 6500);
  if (process.env.DZT_PICK) setTimeout(() => { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(0, 0.3), camera); const hits = rc.intersectObjects(scene.children, true).filter((h) => !(h.object.geometry && h.object.geometry.parameters && h.object.geometry.parameters.radius > 500)).slice(0, 4); console.log('PICK ' + hits.map((h) => h.object.type + ':' + (h.object.geometry && h.object.geometry.type) + ' d=' + h.distance.toFixed(0) + ' col=' + (h.object.material && h.object.material.color && h.object.material.color.getHexString()) + ' op=' + (h.object.material && h.object.material.opacity) + ' tr=' + (h.object.material && h.object.material.transparent) + ' pos=' + h.object.position.toArray().map((v) => v.toFixed(0)).join(',') + ' sc=' + h.object.scale.toArray().map((v) => v.toFixed(0)).join(',') + ' vis=' + h.object.visible).join(' || ')); }, 3300);
  if (process.env.DZT_RINGEND) { setTimeout(() => { const out = {}; for (let sd = 1; sd <= 40; sd++) { initRing(sd * 7919); out[ring.endName] = (out[ring.endName] || 0) + 1; } const lp = world.lava[0]; P.pos.set(lp[0], 0.05, lp[1]); P.state = 'alive'; P.onGround = true; P.hp = 100; P.spawnProtect = 0; match.time = 10; const hp0 = P.hp; setTimeout(() => { console.log('RINGEND ' + JSON.stringify(out) + ' lavaHP ' + hp0 + '->' + Math.round(P.hp) + ' spawns=' + world.spawns.length + ' lava=' + world.lava.length); ipcRenderer.send('quit'); }, 2600); }, 1500); return; }
  if (process.env.DZT_REAL) { window.__dbg = () => console.log('REAL state=' + state + ' locked=' + locked + ' bag=' + (P && P.bagOpen) + ' screen=' + visibleScreen() + ' clickLock=' + $('clickLock').style.display + ' yaw=' + P.yaw.toFixed(2) + ' t=' + now.toFixed(1) + ' frame=' + renderer.info.render.frame + ' ctxLost=' + renderer.getContext().isContextLost() + ' hp=' + Math.round(P.hp) + ' heal=' + !!P.heal + ' pos=' + P.pos.x.toFixed(1)); canvas.addEventListener('webglcontextlost', () => console.log('REALERR context lost')); setTimeout(() => { P.state = 'alive'; P.onGround = true; P.pos.copy(randomSpawn()); P.vel.set(0, 0, 0); P.spawnProtect = now + 999; P.weapons[0] = makeWeapon('vanguard'); P.weapons[1] = makeWeapon('sniper'); P.cur = 0; P.fists.model.group.visible = false; P.weapons[0].model.group.visible = true; P.inv.medkit = 2; P.inv.cell = 3; P.ammo.heavy = 60; P.hp = 50; P.shieldMax = 2; P.shield = 10; }, 2000); window.addEventListener('error', (e) => console.log('REALERR ' + e.message)); return; }
  if (process.env.DZT_BAGI) {
    const key = (code) => dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
    let f0 = 0; const fr = () => { f0++; requestAnimationFrame(fr); }; requestAnimationFrame(fr);
    setTimeout(() => { P.state = 'alive'; P.onGround = true; P.pos.copy(randomSpawn()); key('KeyI'); console.log('BAGI open=' + P.bagOpen + ' state=' + state); }, 3000);
    setTimeout(() => { dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyI' })); key(process.env.DZT_BAGI === 'esc' ? 'Escape' : 'KeyI'); console.log('BAGI closed=' + !P.bagOpen + ' state=' + state + ' screen=' + visibleScreen()); f0 = 0; }, 4000);
    setTimeout(() => { console.log('BAGI after: frames1s=' + f0 + ' state=' + state + ' locked=' + locked + ' screen=' + visibleScreen() + ' match.t=' + (match && match.time.toFixed(1))); ipcRenderer.send('quit'); }, 5000);
    return;
  }
  if (process.env.DZT_PUNCH) {
    let b, b0;
    setTimeout(() => {
      b = bots[0]; b.state = 'alive'; b.onGround = true; b.think = () => {}; P.pos.copy(randomSpawn()); P.vel.set(0, 0, 0);
      for (const o of bots) if (o !== b) o.pos.set(0, -300, 0);
      P.state = 'alive'; P.onGround = true; P.spawnProtect = 0; P.hp = 100; P.shield = 0; P.cur = 2; P.swapT = 0;
    }, 2500);
    setTimeout(() => {
      b.pos.set(P.pos.x, P.pos.y, P.pos.z - 1.4); b.vel.set(0, 0, 0); P.yaw = 0; P.pitch = -0.1; b0 = b.pos.clone();
      }, 2700);
    setTimeout(() => {
      shakeT = 0; P.nextPunch = 0; b.pos.copy(b0); b.vel.set(0, 0, 0); P.yaw = 0; P.pitch = -0.1; const hp0 = b.hp + b.shield; punch();
      console.log('PUNCH botDmg=' + (hp0 - b.hp - b.shield) + ' hitShake=' + shakeT.toFixed(2) + ' botVel=' + b.vel.x.toFixed(1) + ',' + b.vel.y.toFixed(1) + ',' + b.vel.z.toFixed(1));
    }, 2850);
    setTimeout(() => {
      console.log('PUNCH botMoved=' + b.pos.distanceTo(b0).toFixed(2) + 'm');
      shakeT = 0; const p0 = P.pos.clone(); damageLocal(30, new V3(P.pos.x + 1.5, P.pos.y, P.pos.z), labelOf(b), PUNCH_W);
      console.log('PUNCH gotHit shake=' + shakeT.toFixed(2) + ' hp=' + P.hp + ' vel=' + P.vel.x.toFixed(1) + ',' + P.vel.y.toFixed(1));
      setTimeout(() => { console.log('PUNCH pushed=' + P.pos.distanceTo(p0).toFixed(2) + 'm'); ipcRenderer.send('quit'); }, 600);
    }, 3300);
    return;
  }
  if (process.env.DZT_ZIP) {
    setTimeout(() => {
      if (process.env.DZT_ZIPVIEW) { const L = world.ziplines.find((l) => l.kind === process.env.DZT_ZIPVIEW); P.state = 'alive'; P.spawnProtect = now + 99; P.hp = 100; for (const b of bots) b.pos.set(0, -300, 0); P.pos.set(L.a[0] + 9, world.groundY(L.a[0] + 9, L.a[2] + 9, 200) + 0.02, L.a[2] + 9); P.yaw = Math.atan2(9, 9); P.pitch = L.kind === 'tower' ? 0.55 : 0.25; P.vel.set(0, 0, 0); console.log('ZIPVIEW ' + L.a.map(Math.round)); return; }
      const lift = world.ziplines.find((l) => l.kind === 'lift'), tower = world.ziplines.find((l) => l.kind === 'tower');
      P.state = 'alive'; P.onGround = true; P.spawnProtect = now + 99; P.pos.set(lift.a[0], 0.05, lift.a[2] + 0.3);
      const zn = zipNear(); console.log('ZIP lift@' + lift.a.map(Math.round) + ' tower@' + tower.a.map(Math.round) + ' near=' + (zn && zn.L.kind) + ' up=' + (zn && zn.up)); startZip(zn);
      setTimeout(() => { console.log('ZIP lift done zip=' + !!P.zip + ' y=' + P.pos.y.toFixed(1) + ' roof=' + lift.exit[1].toFixed(1) + ' onGround=' + P.onGround);
        P.pos.set(tower.a[0], 0.6, tower.a[2]); P.onGround = true; startZip(zipNear());
        setTimeout(() => { console.log('ZIP mid y=' + P.pos.y.toFixed(1)); pressed.ControlLeft = true; }, 1500);
        setTimeout(() => { console.log('ZIP dropped zip=' + !!P.zip + ' vy=' + P.vel.y.toFixed(1)); P.pos.set(tower.a[0], 0.6, tower.a[2]); P.onGround = true; P.state = 'alive'; startZip(zipNear()); }, 1700);
        setTimeout(() => console.log('ZIP tower launched state=' + P.state + ' y=' + P.pos.y.toFixed(1) + ' vy=' + P.vel.y.toFixed(1) + ' place=' + tower.place), 5200);
        setTimeout(() => ipcRenderer.send('quit'), 5600);
      }, 1800);
    }, 1500);
    return;
  }
  if (process.env.DZT_BIGMAP) {
    setTimeout(() => { openBigMap(); if (process.env.DZT_BIGMAP === 'zoom') { BM.zoom = 3; BM.cx = 0; BM.cz = 240; drawBigMap(); } console.log('BIGMAP open=' + BM.open + ' img=' + !!MAPI.img + ' locs=' + (world.locations || []).length + ' end=' + ring.endName + ' stages=' + ring.stages.map((s2) => Math.round(s2.x) + ',' + Math.round(s2.z) + ',' + s2.r).join(' | ')); }, 2500);
    setTimeout(() => ipcRenderer.send('quit'), 4500);
    return;
  }
  if (process.env.DZT_STRESS) {
    setTimeout(() => {
      const s = world.spawns[0]; P.pos.copy(s); P.vel.set(0, 0, 0); P.state = 'alive'; P.onGround = true; P.spawnProtect = now + 999;
      const w = makeWeapon('vanguard'); P.weapons[0] = w; P.cur = 0; P.ammo.light = 240;
      bots.forEach((b, i) => { if (i < 30) { const a = i / 30 * Math.PI * 2, d = 10 + (i % 5) * 5; b.pos.set(s.x + Math.cos(a) * d, 30, s.z + Math.sin(a) * d); b.state = 'sky'; } });
      setInterval(() => { mouse.l = true; P.yaw += 0.02; P.spawnProtect = now + 999; P.hp = 100; }, 30);
      if (PROF) for (const k in PROF) delete PROF[k];
    }, 500);
    setInterval(() => {
      if (!PROF || !PROF.frames) return;
      const n = PROF.frames, out = Object.entries(PROF).filter(([k]) => k !== 'frames').sort((a, b) => b[1] - a[1]).map(([k, v]) => k + '=' + (v / n).toFixed(2)).join(' ');
      const st = {}; for (const b of bots) st[b.state] = (st[b.state] || 0) + 1;
      console.log('PROF fps=' + $('fps').textContent + ' ms/frame: ' + out + ' bots=' + JSON.stringify(st) + ' calls=' + renderer.info.render.calls + ' tracers=' + tracerPool.filter((t) => t.mesh.visible).length + ' bullets=' + bullets.length);
      for (const k in PROF) delete PROF[k];
    }, 1000);
    setTimeout(() => { const lg = {}; for (const b of bots) lg[b.legend.id] = (lg[b.legend.id] || 0) + 1; console.log('SKILLS ' + JSON.stringify(SKLOG) + ' legends=' + JSON.stringify(lg) + ' nadesLive=' + nades.length + ' smokes=' + smokes.length); ipcRenderer.send('quit'); }, +(process.env.DZT_SECS || 12) * 1000);
    return;
  }
  if (process.env.DZT_RING) {
    const log = (tag) => { const st = {}; for (const b of bots) st[b.state] = (st[b.state] || 0) + 1; const outB = bots.filter((b) => b.state === 'alive' && ringDist(b.pos) > 0).length; console.log('RING ' + tag + ' t=' + match.time.toFixed(0) + ' idx=' + ring.idx + ' phase=' + ring.phase + ' r=' + ring.r.toFixed(1) + ' c=' + ring.cx.toFixed(0) + ',' + ring.cz.toFixed(0) + ' next=' + ring.nr + ' P=' + P.state + ' hp=' + Math.round(P.hp) + ' sh=' + Math.round(P.shield) + ' outside=' + ring.outside + ' bots=' + JSON.stringify(st) + ' botsOutside=' + outB + ' alive=' + aliveCount() + ' over=' + match.over + ' info=' + $('ringInfo').textContent); };
    setTimeout(() => { log('start'); const s = world.spawns[0]; P.state = 'alive'; P.onGround = true; P.vel.set(0, 0, 0); match.time = 104; }, 1500);
    setTimeout(() => { // put player outside the shrinking ring
      const a = Math.atan2(ring.stages[1].z, ring.stages[1].x) + Math.PI; P.pos.set(clamp(ring.cx + Math.cos(a) * (ring.r + 8), -115, 115), 0.05, clamp(ring.cz + Math.sin(a) * (ring.r + 8), -115, 115)); P.hp = 100; P.shield = 50;
      P.yaw = Math.atan2(-(ring.cx - P.pos.x), -(ring.cz - P.pos.z)); P.pitch = 0.05;
      log('placed');
    }, 2500);
    setTimeout(() => log('after3s'), 5600);
    setTimeout(() => { P.spawnProtect = now + 999; match.time = 300; log('late'); }, 6500);
    setTimeout(() => log('late+3'), 9500);
    setTimeout(() => { match.time = 600; log('closed'); }, 10000);
    setTimeout(() => log('closed+5'), 15000);
    setTimeout(() => { log('end'); ipcRenderer.send('quit'); }, 22000);
    return;
  }
  if (process.env.DZT_GUN) {
    const hold = () => { if (process.env.DZT_ADS) mouse.r = true; if (process.env.DZT_FIRE) mouse.l = true; };
    setTimeout(() => {
      const s = randomSpawn(); P.pos.copy(s); P.vel.set(0, 0, 0); P.state = 'alive'; P.onGround = true; P.yaw = 0.6; P.pitch = 0.05;
      const w = makeWeapon(process.env.DZT_GUN); P.weapons[0] = w; P.cur = 0; if (process.env.DZT_OPTIC) setOptic(w, process.env.DZT_OPTIC);
      if (process.env.DZT_SHAKE) setTimeout(() => { const out = []; for (const d of [4, 15, 30, 60]) { shakeT = 0; spawnExplosionFx(new V3(P.pos.x + d, P.pos.y + 1, P.pos.z)); out.push(d + 'm=' + shakeT.toFixed(2)); } shakeT = 0; spawnExplosionFx(new V3(P.pos.x + 4, P.pos.y + 1, P.pos.z)); setTimeout(() => console.log('SHAKE ' + out.join(' ') + ' after0.4s=' + shakeT.toFixed(2) + ' camRz=' + camera.rotation.z.toFixed(3)), 400); }, 1500); P.ammo[w.def.ammo] = 100; P.swapT = 0;
      if (process.env.DZT_INSPECT) setTimeout(() => { P.cur = +process.env.DZT_INSPECT_SLOT || 0; pressed.KeyC = true; }, 300);
      if (process.env.DZT_SHOWCASE) {
        const sc = process.env.DZT_SHOWCASE;
        P.nades.frag = 3; P.nades.smoke = 2; P.inv.medkit = 2; P.inv.syringe = 2; P.inv.cell = 2; P.inv.battery = 2; P.hp = 40; P.shield = 0;
        if (sc === 'items') {
          // one of every item in a row in front of the camera
          const list = [['ammo', 'light'], ['ammo', 'heavy'], ['ammo', 'shells'], ['ammo', 'sniper'], ['heal', 'syringe'], ['heal', 'medkit'], ['heal', 'cell'], ['heal', 'battery'], ['nade', 'frag'], ['nade', 'smoke']];
          const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
          list.forEach(([k, key], i) => { const off = (i - 4.5) * 0.75; addFloorItem(k, key, 1, P.pos.x + fx * 3.2 + rx * off, P.pos.y + 0.02, P.pos.z + fz * 3.2 + rz * off); });
          P.pitch = -0.32; document.getElementById('hud').style.opacity = 0;
        }
        if (sc === 'aim') setTimeout(() => { equipNade('frag'); setTimeout(() => { mouse.l = true; }, 300); }, 200);
        if (sc === 'zone') {
          const [x, z, yaw, pitch, y] = process.env.DZT_AT.split(',').map(Number);
          P.pos.set(x, y || world.groundY(x, z, 200) + 0.02, z); P.vel.set(0, 0, 0); P.yaw = yaw; P.pitch = pitch; P.onGround = true;
          for (const b of bots) b.pos.set(0, -300, 0);
          document.getElementById('hud').style.opacity = 0.35;
        }
        if (sc.startsWith('skill-')) {
          const [, lg, key] = sc.split('-');
          P.legend = legendOf(lg); P.tacCd = 0; P.ult = 100; P.pitch = lg === 'blitz' && key === 'z' ? -0.3 : -0.05;
          for (const b of bots) b.pos.set(0, -300, 0);
          // a bot standing in front so the scan / strike have a target area
          const fx0 = -Math.sin(P.yaw), fz0 = -Math.cos(P.yaw);
          bots[0].pos.set(P.pos.x + fx0 * 14, P.pos.y, P.pos.z + fz0 * 14); bots[0].state = 'alive';
          setTimeout(() => { if (key === 'q') useTac(); else useUlt(); console.log('SKILL ' + lg + ' ' + key + ' used: tacCd=' + P.tacCd.toFixed(1) + ' ult=' + P.ult + ' domes=' + ab.domes.length + ' walls=' + ab.walls.length + ' pads=' + ab.pads.length + ' strikes=' + ab.strikes.length + ' drone=' + P.droneT.toFixed(1) + ' phase=' + P.phaseT.toFixed(1) + ' stim=' + P.stimT.toFixed(1)); }, +(process.env.DZT_SKILL_AT || 300));
        }
        if (sc === 'healwheel') setTimeout(() => { pressed.Digit4 = true; keys.Digit4 = true; setTimeout(() => { mouse.dy = -60; }, 400); }, 200);
        if (sc === 'healflow') {
          P.shieldMax = 50; P.shield = 10;
          setTimeout(() => { pressed.Digit4 = true; keys.Digit4 = true; }, 200);
          setTimeout(() => { keys.Digit4 = false; }, 260);
          setTimeout(() => { console.log('HF tap 4 -> heal=' + (P.heal && P.heal.id) + ' (smart pick, shield missing)'); P.heal = null; pressed.Digit4 = true; keys.Digit4 = true; }, 600);
          setTimeout(() => { mouse.dy = -60; }, 1000);
          setTimeout(() => { console.log('HF hold 4 -> wheel=' + wheel.open + ' type=' + wheel.type + ' sel=' + wheel.sel + ' opts=' + wheel.opts.map((o) => o.k + ':' + o.n).join(',')); keys.Digit4 = false; }, 1300);
          setTimeout(() => { console.log('HF release 4 -> heal=' + (P.heal && P.heal.id) + ' wheel=' + wheel.open); }, 1450);
        }
        if (sc === 'wheel') setTimeout(() => { pressed.KeyG = true; keys.KeyG = true; setTimeout(() => { mouse.dx = 60; }, 400); }, 200);
        if (sc === 'bag') setTimeout(() => {
          P.weapons[1] = makeWeapon('kestrel'); P.ammo.light = 80; P.ammo.sniper = 12; P.shieldMax = 75; P.shield = 60; P.optics = ['2x', '8x', '4x']; setOptic(P.weapons[0], 'reddot'); openBag();
          if (process.env.DZT_BAGTEST === 'drag') setTimeout(() => {
            const ctr = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
            const pe = (type, el, x, y) => (el || window).dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
            const drag = (from, x2, y2) => { const [x, y] = ctr(from); pe('pointerdown', from, x, y); pe('pointermove', null, x + 20, y + 5); pe('pointermove', null, x2, y2); pe('pointerup', null, x2, y2); };
            const s0 = document.querySelector('[data-slot="0"]'), s1 = document.querySelector('[data-slot="1"]');
            drag(s0, ...ctr(s1));
            const sw = P.weapons[0].def.id + '/' + P.weapons[1].def.id;
            const n0 = floorItems.length; drag(document.querySelector('[data-drag="ammo:light"]'), 30, 30);
            drag(document.querySelector('[data-drag="heal:syringe"]'), ...ctr(document.querySelector('[data-drag="heal:medkit"]')));
            const o0 = P.weapons.map((w) => w && w.optic).join('/') + ' stash=' + P.optics.join(',');
            drag(document.querySelector('[data-drag="ostash:1"]'), ...ctr(document.querySelector('[data-slot="0"]')));   // 8x onto kestrel (now slot 0 after the gun swap)
            const o1 = P.weapons.map((w) => w && w.optic).join('/') + ' stash=' + P.optics.join(',');
            drag(document.querySelector('[data-drag="ostash:0"]'), ...ctr(document.querySelector('[data-slot="0"]')));   // 2x onto kestrel -> swap 8x back
            const o2 = P.weapons.map((w) => w && w.optic).join('/') + ' stash=' + P.optics.join(',');
            drag(document.querySelector('[data-drag="osock:1"]'), ...ctr(document.getElementById('bagOptics')));   // reddot off the vanguard into the stash
            const o3 = P.weapons.map((w) => w && w.optic).join('/') + ' stash=' + P.optics.join(',');
            const nf = floorItems.length; drag(document.querySelector('[data-drag="ostash:0"]'), 25, 25);   // drop one outside
            console.log('OPT start=' + o0 + ' | 8x->kestrel ' + o1 + ' | 2x swap ' + o2 + ' | reddot->stash ' + o3 + ' | dropped=' + (floorItems.length - nf) + ' stash=' + P.optics.join(',') + ' zoom0=' + weaponZoom(P.weapons[0]));
            console.log('DRAG swapped=' + sw + ' light=' + P.ammo.light + ' dropped=' + (floorItems.length - n0) + ' syringe=' + P.inv.syringe + ' healing=' + !!P.heal + ' bagOpen=' + P.bagOpen);
          }, 800);
          if (process.env.DZT_BAGTEST) setTimeout(() => {
            const w0 = P.weapons[0].def.id, n0 = floorItems.length; swapGuns(0, 1); const sw = P.weapons[0].def.id + '/' + P.weapons[1].def.id + ' cur=' + P.cur;
            dropFromBag('ammo:light', true); dropFromBag('nade:frag', false); dropFromBag('heal:medkit', true); dropFromBag('armor:75', false); dropFromBag('gun:1', false); renderBag();
            console.log('BAG was0=' + w0 + ' swapped=' + sw + ' light=' + P.ammo.light + ' frag=' + P.nades.frag + ' medkit=' + P.inv.medkit + ' armor=' + P.shieldMax + ' w1=' + (P.weapons[1] && P.weapons[1].def.id) + ' floorAdded=' + (floorItems.length - n0) + ' icons=' + Object.keys(ICONS || {}).length + ' imgs=' + document.querySelectorAll('#bag img.bico').length);
          }, 800);
        }, 300);
        if (sc.startsWith('heal-')) setTimeout(() => { startHeal(sc.slice(5)); if (process.env.DZT_HEALT) setInterval(() => { if (P.heal) P.heal.t = +process.env.DZT_HEALT * P.heal.dur; }, 5); }, 100);
        if (sc === 'flow') {
          setTimeout(() => { pressed.KeyG = true; keys.KeyG = true; }, 200);
          setTimeout(() => { keys.KeyG = false; console.log('FLOW tap G -> equip=' + P.nadeEquip + ' frags=' + P.nades.frag); }, 260);
          setTimeout(() => { mouse.l = true; }, 500);
          setTimeout(() => { console.log('FLOW holding LMB -> aim=' + P.nadeAim + ' arc=' + act.aimLine.visible); mouse.r = true; }, 900);
          setTimeout(() => { mouse.r = false; console.log('FLOW RMB while aiming -> aim=' + P.nadeAim + ' (cancelled) still equipped=' + P.nadeEquip + ' frags=' + P.nades.frag); mouse.l = false; }, 1000);
          setTimeout(() => { mouse.l = true; }, 1200);
          setTimeout(() => { mouse.l = false; }, 1600);
          setTimeout(() => { console.log('FLOW release -> thrown, equip=' + P.nadeEquip + ' frags=' + P.nades.frag + ' live=' + nades.length); pressed.KeyG = true; keys.KeyG = true; }, 1800);
          setTimeout(() => { wheel.vx = 80; wheel.vy = 0; wheel.sel = 'smoke'; console.log('FLOW hold G -> wheel=' + wheel.open); }, 2200);
          setTimeout(() => { keys.KeyG = false; }, 2300);
          setTimeout(() => { console.log('FLOW release G on smoke -> equip=' + P.nadeEquip); }, 2400);
        }
      }
      if (process.env.DZT_VMTUNE) { const T = JSON.parse(process.env.DZT_VMTUNE); const hs = w.model.hands; if (T.r) { hs[0].g.position.set(T.r[0], T.r[1], T.r[2]); Robots.orientHand(hs[0].g, T.r.slice(3, 6), T.r.slice(6, 9)); } if (T.l) { hs[1].g.position.set(T.l[0], T.l[1], T.l[2]); Robots.orientHand(hs[1].g, T.l.slice(3, 6), T.l.slice(6, 9)); } $("hud").style.opacity = T.hud ? 1 : 0; }
      for (const b of bots) { b.pos.set(0, -200, 0); }
      setInterval(hold, 50);
    }, 500);
    setTimeout(() => {
      let err = null;
      try { for (const k of ['pistol', 'smg', 'ar', 'lmg', 'dmr', 'sg', 'sniper']) { sfx.shot(k, 0.5, new V3(P.pos.x + 10, P.pos.y, P.pos.z)); sfx.budget = 0; sfx.b3 = 0; } sfx.step(new V3(P.pos.x - 5, P.pos.y, P.pos.z), 0.5, true); sfx.step(null, 0.3); } catch (e) { err = e.stack; }
      console.log('GUN ' + process.env.DZT_GUN + ' optic=' + curW().optic + ' fov=' + camera.fov.toFixed(1) + ' ads=' + P.ads.toFixed(2) + ' scope=' + $('scope').style.display + ' cls=' + $('scope').className + ' vmVisible=' + curW().model.group.visible + ' parts=' + curW().model.group.children.length + ' audio=' + (sfx.ctx && sfx.ctx.state) + ' audioErr=' + err + ' floorGunVerts=' + floorGunGeo(process.env.DZT_GUN).attributes.position.count);
    }, 2600);
    setTimeout(() => ipcRenderer.send('quit'), 3600);
    return;
  }
  if (process.env.DZT_SPRINT2) {
    setTimeout(() => { const sp = randomSpawn(); P.pos.copy(sp); P.vel.set(0, 0, 0); P.state = 'alive'; P.onGround = true; keys.KeyW = true; }, 500);
    setTimeout(() => { pressed.ShiftLeft = true; }, 900);
    setTimeout(() => { pressed.ShiftLeft = true; }, 1000);
    setTimeout(() => { pressed.ShiftLeft = true; }, 1100);
    setTimeout(() => console.log('SP2 after 3 taps: sprintOn=' + P.sprintOn + ' sprinting=' + P.sprinting + ' speed=' + Math.hypot(P.vel.x, P.vel.z).toFixed(2)), 1800);
    setTimeout(() => { keys.KeyW = false; }, 2000);
    setTimeout(() => { console.log('SP2 released W: sprintOn=' + P.sprintOn); keys.KeyW = true; }, 2300);
    setTimeout(() => console.log('SP2 W again, no shift: sprinting=' + P.sprinting + ' speed=' + Math.hypot(P.vel.x, P.vel.z).toFixed(2)), 2900);
    setTimeout(() => { keys.ShiftLeft = true; }, 3000);
    setTimeout(() => { console.log('SP2 holding shift: sprinting=' + P.sprinting + ' speed=' + Math.hypot(P.vel.x, P.vel.z).toFixed(2)); ipcRenderer.send('quit'); }, 3700);
    return;
  }
  if (process.env.DZT_SPRINT) {
    setTimeout(() => { const s = randomSpawn(); P.pos.copy(s); P.vel.set(0, 0, 0); P.state = 'alive'; P.onGround = true; keys.KeyW = true; }, 500);
    setTimeout(() => { pressed.ShiftLeft = true; }, 900);
    setTimeout(() => console.log('SPRINT after tap: state=' + state + ' sprintOn=' + P.sprintOn + ' sprinting=' + P.sprinting + ' speed=' + Math.hypot(P.vel.x, P.vel.z).toFixed(2) + ' shiftHeld=' + !!keys.ShiftLeft), 1800);
    setTimeout(() => { keys.KeyW = false; }, 2000);
    setTimeout(() => { console.log('SPRINT after release W: sprintOn=' + P.sprintOn); keys.KeyW = true; }, 2300);
    setTimeout(() => { console.log('SPRINT W again (no shift): sprinting=' + P.sprinting + ' speed=' + Math.hypot(P.vel.x, P.vel.z).toFixed(2)); ipcRenderer.send('quit'); }, 3000);
    return;
  }
  setInterval(() => {
    ticks++;
    const st = {}; for (const b of bots) st[b.state] = (st[b.state] || 0) + 1;
    if (!P) { console.log('TEST waiting mode=' + mode + ' lobby=' + lobby.players.length + ' status=' + $('lobbyStatus').textContent); return; }
    console.log('TEST ' + mode + ' state=' + state + ' locked=' + locked + ' t=' + now.toFixed(1), 'humans=' + humans.size, 'fps=' + $('fps').textContent, 'P=' + P.state, 'pos=' + P.pos.x.toFixed(1) + ',' + P.pos.y.toFixed(1) + ',' + P.pos.z.toFixed(1), 'hp=' + Math.round(P.hp) + '/' + Math.round(P.shield), 'lives=' + P.lives, 'bots=' + JSON.stringify(st), 'alive=' + aliveCount(), 'tracersVisible=' + tracerPool.filter((t) => t.mesh.visible).length + '/' + tracerPool.length, 'fx=' + fxList.length, 'calls=' + renderer.info.render.calls, 'tris=' + renderer.info.render.triangles);
    if (ticks === 2) { keys.KeyW = true; pressed.ShiftLeft = true; mouse.l = true; const it = floorItems.find((i) => i.kind === 'gun'); P.pos.copy(it.pos); P.pos.y += 0.05; P.yaw = 0; P.pitch = -60 * DEG; setCamera(0.016); tryPickup(); P.ammo.light = 100; P.ammo.heavy = 100; P.ammo.shells = 20; console.log('TEST picked=' + curW().def.name + ' slots=' + P.weapons.map((w) => w && w.def.name) + ' items=' + floorItems.length); }
    if (ticks === 3) { mouse.l = false; keys.KeyW = true; P.lastFire = -9; pressed.ShiftLeft = true; setTimeout(() => console.log('TEST state=' + P.state + ' sprintOn=' + P.sprintOn + ' sprinting=' + P.sprinting + ' speed=' + Math.hypot(P.vel.x, P.vel.z).toFixed(2) + ' shiftHeld=' + !!keys.ShiftLeft), 600); openBag(); console.log('TEST bag=' + $('bag').style.display + ' html=' + $('bagWeapons').textContent.slice(0, 60)); closeBag(); pressed.Digit3 = true; }
    if (ticks === 4) { addEvo(P, 160); console.log('TEST evo lvl=' + P.evoLvl + ' max=' + P.shieldMax + ' sh=' + P.shield + ' evo=' + P.evo); addEvo(P, 400); console.log('TEST evo2 lvl=' + P.evoLvl + ' max=' + P.shieldMax); }
    if (ticks === 7) { const sh = bots.filter((b) => b.state === 'alive').map((b) => b.shield); console.log('TEST botEvo=' + bots.map((b) => b.evoLvl).filter((x) => x > 0).length + ' botShields=' + sh.slice(0, 12).join(',') + ' fists=' + (P.cur === 2)); }
    if (ticks === 3) { pressed.ControlLeft = true; keys.ControlLeft = true; }
    if (ticks === 4) { keys.ControlLeft = false; pressed.Space = true; useTac(); P.ult = 100; useUlt(); }
    if (ticks === 5) { P.hp = 1; P.shield = 0; damageLocal(50, new V3(), 'b0'); }
    if (ticks === 6) { damageLocal(200, new V3(), 'b1'); }
    if (ticks >= +(process.env.DZT_SECS || 14)) { console.log('TEST DONE kills=' + match.kills + ' shots=' + match.shots + ' feed=' + document.querySelectorAll('.feedItem').length); ipcRenderer.send('quit'); }
  }, 1000);
}
