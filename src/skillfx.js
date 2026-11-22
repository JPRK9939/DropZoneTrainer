'use strict';
// =====================================================================
// Skill visual effects — each legend has its own colour + visual language
//   VEX orange  : glowing grapple cable + hook, launch pad with rising rings
//   PULSE cyan  : sonar cone sweep, giant expanding sonar sphere
//   BLITZ red   : stim trail, falling shells with shock-ring explosions
//   BASTION blue: hexagon shield dome, scan-line energy wall
//   PHASE purple: ghost body, blink streak + flashes
//   MEND green  : hovering heal drone with beam, supply capsule light pillar
// Every effect is a small timed object updated from one list.
// =====================================================================
const THREE = require('three');
const V3 = THREE.Vector3;

const COLORS = { vex: 0xff8a3d, pulse: 0x3dd6ff, blitz: 0xff3a2a, bastion: 0x6f8cff, phase: 0xb36bff, mend: 0x4dff9a };

function fresnelMat(color, opacity = 0.6) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOp: { value: opacity } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOp; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.2); gl_FragColor = vec4(uColor * (0.25 + f * 1.6), (0.12 + f) * uOp); }`,
  });
}
// hexagon shield (BASTION dome): hex grid on the sphere + fresnel rim + travelling scan band
function hexDomeMat(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uOp: { value: 1 }, uHit: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uTime, uOp, uHit; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float hexDist(vec2 p){ p = abs(p); return max(dot(p, normalize(vec2(1.0, 1.732))), p.x); }
      void main(){
        vec3 n = normalize(vP);
        vec2 uv = vec2(atan(n.z, n.x) * 3.0, acos(clamp(n.y, -1.0, 1.0)) * 3.2) * 2.2;
        vec2 r = vec2(1.0, 1.732), h = r * 0.5;
        vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h;
        vec2 g = dot(a, a) < dot(b, b) ? a : b;
        float edge = smoothstep(0.42, 0.5, hexDist(g));
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
        float band = smoothstep(0.06, 0.0, abs(fract(n.y * 0.5 - uTime * 0.35) - 0.5) - 0.42);
        float a2 = 0.05 + edge * 0.55 + f * 0.9 + band * 0.35 + uHit * 0.6;
        gl_FragColor = vec4(uColor * (0.4 + edge + f * 1.3 + uHit), a2 * uOp);
      }`,
  });
}
// energy wall (BASTION ultimate): grid + scan line + bright frame
function wallMat(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uOp: { value: 1 }, uSize: { value: new THREE.Vector3(1, 1, 1) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform vec3 uColor, uSize; uniform float uTime, uOp; varying vec3 vP;
      void main(){
        vec3 q = (vP + 0.5) * uSize;                 // metres inside the box
        vec2 p = vec2(max(q.x, q.z), q.y);
        float grid = max(smoothstep(0.92, 1.0, fract(p.x * 1.4)), smoothstep(0.9, 1.0, fract(p.y * 1.4)));
        float scan = smoothstep(0.15, 0.0, abs(fract(q.y / uSize.y - uTime * 0.6) - 0.5) - 0.35);
        float frame = max(max(smoothstep(0.12, 0.0, q.y), smoothstep(uSize.y - 0.12, uSize.y, q.y)), max(smoothstep(0.12, 0.0, min(q.x, q.z)), smoothstep(max(uSize.x, uSize.z) - 0.12, max(uSize.x, uSize.z), max(q.x, q.z))));
        float a = 0.08 + grid * 0.3 + scan * 0.25 + frame * 0.65;
        gl_FragColor = vec4(uColor * (0.45 + grid * 0.7 + scan * 0.6 + frame * 1.1), a * uOp);
      }`,
  });
}

function create(scene, world) {
  const list = [];
  const add = (o) => { o.t = 0; list.push(o); return o; };
  const G = {
    sphere: new THREE.SphereGeometry(1, 40, 24), ring: new THREE.RingGeometry(0.88, 1, 64).rotateX(-Math.PI / 2),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 24, 1, true), cone: new THREE.ConeGeometry(1, 1, 40, 1, true),
    box: new THREE.BoxGeometry(1, 1, 1), unitZ: new THREE.CylinderGeometry(1, 1, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5),
  };
  const basic = (c, op = 1, add_ = true) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, depthWrite: false, blending: add_ ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide });
  const kill = (o, ...objs) => { for (const m of objs) { scene.remove(m); if (m.material && m.material.dispose) m.material.dispose(); } };

  // ---------- generic building blocks ----------
  function ring(pos, color, r0, r1, dur, y = 0.08, op = 0.9) {
    const m = new THREE.Mesh(G.ring, basic(color, op)); m.position.set(pos.x, pos.y + y, pos.z); scene.add(m);
    return add({ dur, update(k) { const r = r0 + (r1 - r0) * (1 - Math.pow(1 - k, 2.4)); m.scale.set(r, 1, r); m.material.opacity = op * (1 - k); }, end() { kill(this, m); } });
  }
  function sphereWave(pos, color, maxR, dur) {
    const m = new THREE.Mesh(G.sphere, fresnelMat(color, 0.9)); m.position.copy(pos); scene.add(m);
    return add({ dur, update(k) { const r = 0.5 + maxR * (1 - Math.pow(1 - k, 2)); m.scale.setScalar(r); m.material.uniforms.uOp.value = 0.9 * (1 - k); }, end() { kill(this, m); } });
  }
  function pillar(pos, color, h, dur, r = 0.9) {
    const m = new THREE.Mesh(G.cyl, basic(color, 0.5)); m.position.set(pos.x, pos.y + h / 2, pos.z); m.scale.set(r, h, r); scene.add(m);
    const core = new THREE.Mesh(G.cyl, basic(0xffffff, 0.6)); core.position.copy(m.position); core.scale.set(r * 0.25, h, r * 0.25); scene.add(core);
    return add({ dur, update(k) { const p = 0.75 + 0.25 * Math.sin(this.t * 8); m.material.opacity = 0.45 * p * Math.min(1, (1 - k) * 4); core.material.opacity = 0.6 * p * Math.min(1, (1 - k) * 4); }, end() { kill(this, m, core); } });
  }
  function sparks(pos, color, n = 24, speed = 7, dur = 0.7, size = 0.18) {
    const pts = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { const v = new V3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.6)); vel.push(v); pts[i * 3] = pos.x; pts[i * 3 + 1] = pos.y; pts[i * 3 + 2] = pos.z; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const m = new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.frustumCulled = false; scene.add(m);
    return add({ dur, update(k, dt) { const A = g.attributes.position; for (let i = 0; i < n; i++) { vel[i].y -= 14 * dt; A.setXYZ(i, A.getX(i) + vel[i].x * dt, A.getY(i) + vel[i].y * dt, A.getZ(i) + vel[i].z * dt); } A.needsUpdate = true; m.material.opacity = 1 - k; }, end() { kill(this, m); g.dispose(); } });
  }
  function streak(a, b, color, dur = 0.35, w = 0.12) {
    const m = new THREE.Mesh(G.unitZ, basic(color, 0.9)); m.position.copy(a); m.lookAt(b); m.scale.set(w, w, a.distanceTo(b)); scene.add(m);
    return add({ dur, update(k) { m.material.opacity = 0.9 * (1 - k); m.scale.x = m.scale.y = w * (1 - k * 0.7); }, end() { kill(this, m); } });
  }
  function flash(pos, color, size = 2, dur = 0.35) {
    const m = new THREE.Mesh(G.sphere, fresnelMat(color, 1)); m.position.copy(pos); scene.add(m);
    return add({ dur, update(k) { m.scale.setScalar(size * (0.3 + k)); m.material.uniforms.uOp.value = 1 - k; }, end() { kill(this, m); } });
  }

  // ---------- VEX ----------
  // grapple cable: glowing core + hook head, call update(from, to) each frame while active
  function grappleRope(color = COLORS.vex) {
    const cable = new THREE.Mesh(G.unitZ, new THREE.MeshBasicMaterial({ color: 0xffe0b0 }));
    const glow = new THREE.Mesh(G.unitZ, basic(color, 0.45));
    const hook = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color }));
    scene.add(cable, glow, hook);
    return {
      set(a, b, vis) {
        cable.visible = glow.visible = hook.visible = vis; if (!vis) return;
        const d = a.distanceTo(b);
        cable.position.copy(a); cable.lookAt(b); cable.scale.set(0.022, 0.022, d);
        glow.position.copy(a); glow.lookAt(b); glow.scale.set(0.08, 0.08, d);
        hook.position.copy(b); hook.lookAt(a); hook.rotateY(Math.PI);
      },
      remove() { scene.remove(cable, glow, hook); },
    };
  }
  function grappleHit(p) { sparks(p, COLORS.vex, 18, 6, 0.5, 0.15); ring(p, COLORS.vex, 0.1, 1.2, 0.3, 0); }
  // launch pad: base + three rings that keep rising
  function launchPad(pos) {
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.25, 0.16, 32), new THREE.MeshLambertMaterial({ color: 0x2a2f37, emissive: 0x401800 }));
    base.position.y = 0.08; g.add(base);
    const top = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32).rotateX(-Math.PI / 2), basic(COLORS.vex, 0.75)); top.position.y = 0.17; g.add(top);
    const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(G.ring, basic(COLORS.vex, 0.7)); g.add(r); return r; });
    ring(pos, COLORS.vex, 0.3, 3, 0.5);
    return {
      g, update(t) { rings.forEach((r, i) => { const k = ((t * 0.8 + i / 3) % 1); r.position.y = 0.2 + k * 2.2; r.scale.set(1.05 - k * 0.4, 1, 1.05 - k * 0.4); r.material.opacity = 0.7 * (1 - k); }); top.material.opacity = 0.55 + Math.sin(t * 6) * 0.2; },
      launch() { ring(pos, COLORS.vex, 0.5, 2.6, 0.4, 0.2); sparks(new V3(pos.x, pos.y + 0.3, pos.z), COLORS.vex, 20, 8, 0.6); },
      remove() { scene.remove(g); },
    };
  }

  // ---------- PULSE ----------
  // sonar cone sweeping out along the view direction
  function sonarCone(pos, dir, range = 70, halfAngle = 0.87) {
    const m = new THREE.Mesh(G.cone, fresnelMat(COLORS.pulse, 0.8));
    m.geometry = G.cone; scene.add(m);
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, -1, 0), dir.clone().normalize());
    m.quaternion.copy(q);
    for (let i = 0; i < 3; i++) setTimeout(() => ring(pos, COLORS.pulse, 0.5, 9 + i * 3, 0.9, -1.3), i * 120);
    return add({
      dur: 1.1,
      update(k) {
        const L = 2 + range * (1 - Math.pow(1 - k, 2)), r = Math.tan(halfAngle) * L;
        m.scale.set(r, L, r);
        m.position.copy(pos).addScaledVector(dir, L / 2);
        m.material.uniforms.uOp.value = 0.8 * (1 - k);
      },
      end() { kill(this, m); },
    });
  }
  function overwatch(pos) {
    sphereWave(pos, COLORS.pulse, 120, 2.2);
    setTimeout(() => sphereWave(pos, COLORS.pulse, 120, 2.2), 250);
    ring(new V3(pos.x, pos.y - 1.4, pos.z), COLORS.pulse, 1, 60, 1.6, 0.1);
    pillar(new V3(pos.x, pos.y - 1.5, pos.z), COLORS.pulse, 60, 1.6, 0.6);
  }

  // ---------- BLITZ ----------
  // incoming shell from the sky, then a big explosion; onImpact deals the damage
  function shell(p, onImpact) {
    const from = new V3(p.x + (Math.random() - 0.5) * 12, p.y + 70, p.z + (Math.random() - 0.5) * 12);
    const head = new THREE.Mesh(G.sphere, new THREE.MeshBasicMaterial({ color: 0xffd0a0 })); head.scale.setScalar(0.35); scene.add(head);
    const trail = new THREE.Mesh(G.unitZ, basic(COLORS.blitz, 0.8)); scene.add(trail);
    return add({
      dur: 0.45,
      update(k) { const pos = from.clone().lerp(p, k * k); head.position.copy(pos); const back = from.clone().lerp(p, Math.max(0, k * k - 0.15)); trail.position.copy(back); trail.lookAt(pos); trail.scale.set(0.16, 0.16, Math.max(0.1, back.distanceTo(pos))); },
      end() { kill(this, head, trail); if (this.cleared) return; bigBoom(p); if (onImpact) onImpact(p); },
    });
  }
  function bigBoom(p) {
    flash(new V3(p.x, p.y + 0.8, p.z), 0xff7a2a, 5, 0.4);
    ring(p, 0xffb060, 0.5, 6.5, 0.45, 0.1);
    sparks(new V3(p.x, p.y + 0.5, p.z), 0xffa040, 26, 11, 0.8, 0.22);
  }
  // red after-image trail behind a stimmed character
  function stimTrail(pos) { const m = new THREE.Mesh(G.sphere, basic(COLORS.blitz, 0.45)); m.position.set(pos.x, pos.y + 1, pos.z); m.scale.set(0.35, 0.8, 0.35); scene.add(m); return add({ dur: 0.35, update(k) { m.material.opacity = 0.45 * (1 - k); m.scale.set(0.35 * (1 - k * 0.5), 0.8, 0.35 * (1 - k * 0.5)); }, end() { kill(this, m); } }); }

  // ---------- BASTION ----------
  function dome(pos, r, dur) {
    const m = new THREE.Mesh(G.sphere, hexDomeMat(COLORS.bastion)); m.position.copy(pos); scene.add(m);
    ring(new V3(pos.x, pos.y - 0.45, pos.z), COLORS.bastion, 0.5, r * 1.1, 0.5, 0);
    const o = add({
      dur,
      update(k, dt) {
        const grow = Math.min(1, this.t / 0.35);
        m.scale.setScalar(r * (1 - Math.pow(1 - grow, 3)));
        m.material.uniforms.uTime.value += dt;
        m.material.uniforms.uHit.value = Math.max(0, m.material.uniforms.uHit.value - dt * 3);
        m.material.uniforms.uOp.value = Math.min(1, (1 - k) * dur / 0.6);
      },
      end() { kill(this, m); },
    });
    o.mesh = m; o.hit = () => { m.material.uniforms.uHit.value = 1; };
    return o;
  }
  // energy overlay on a wall box (the box itself stays the collider)
  function energyWall(box, dur) {
    const sx = box.max.x - box.min.x, sy = box.max.y - box.min.y, sz = box.max.z - box.min.z;
    const mat = wallMat(COLORS.bastion); mat.uniforms.uSize.value.set(sx, sy, sz);
    const m = new THREE.Mesh(G.box, mat); m.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2); scene.add(m);
    sparks(new V3(m.position.x, box.min.y + 0.1, m.position.z), COLORS.bastion, 30, 6, 0.6);
    return add({
      dur,
      update(k, dt) { const rise = Math.min(1, this.t / 0.4); m.scale.set(sx, sy * rise, sz); m.position.y = box.min.y + sy * rise / 2; mat.uniforms.uTime.value += dt; mat.uniforms.uOp.value = Math.min(1, (1 - k) * dur / 0.6); },
      end() { kill(this, m); },
    });
  }

  // ---------- PHASE ----------
  function blink(a, b) {
    flash(a, COLORS.phase, 2.4, 0.4); flash(b, COLORS.phase, 2.4, 0.4);
    streak(a, b, COLORS.phase, 0.45, 0.35); streak(a, b, 0xffffff, 0.25, 0.08);
    sparks(b, COLORS.phase, 22, 5, 0.6);
  }
  function phaseBurst(p) { flash(p, COLORS.phase, 2, 0.45); ring(new V3(p.x, p.y - 1, p.z), COLORS.phase, 0.3, 3, 0.4, 0); }

  // ---------- MEND ----------
  // heal drone hovering next to its owner with a green beam; getPos() returns the owner's chest
  function healDrone(getPos, dur, hoverFn) {
    const g = new THREE.Group(); scene.add(g);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 10), new THREE.MeshLambertMaterial({ color: 0xe6ecef })); body.scale.y = 0.6; g.add(body);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: COLORS.mend })); eye.position.y = -0.07; g.add(eye);
    const rot = [];
    for (const [x, z] of [[0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22]]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.03), new THREE.MeshLambertMaterial({ color: 0x3a4048 })); arm.position.set(x / 2, 0, z / 2); arm.rotation.y = Math.atan2(z, x); g.add(arm); const r = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12).rotateX(-Math.PI / 2), basic(0xffffff, 0.35)); r.position.set(x, 0.03, z); g.add(r); rot.push(r); }
    const beam = new THREE.Mesh(G.unitZ, basic(COLORS.mend, 0.6)); scene.add(beam);
    const plus = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 0.035), new THREE.MeshBasicMaterial({ color: COLORS.mend })); const plus2 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.035), plus.material); plus.add(plus2); scene.add(plus);
    const o = add({
      dur,
      update(k) {
        const p = getPos(); if (!p) { this.t = this.dur; return; }
        const a = this.t * 1.4;
        const hv = hoverFn && hoverFn(this.t);
        if (hv) g.position.copy(hv); else g.position.set(p.x + Math.cos(a) * 0.9, p.y + 0.9 + Math.sin(this.t * 3) * 0.08, p.z + Math.sin(a) * 0.9);
        g.rotation.y = -a; rot.forEach((r) => { r.rotation.y += 0.6; });
        beam.position.copy(g.position); beam.position.y -= 0.08; beam.lookAt(p);
        // your own drone: thin, faint beam so it never covers the view
        const bw = hv ? 0.008 : 0.035; beam.scale.set(bw, bw, beam.position.distanceTo(p));
        beam.material.opacity = (hv ? 0.18 : 0.45) + Math.sin(this.t * 12) * (hv ? 0.06 : 0.2);
        const kk = (this.t * 1.2) % 1; plus.position.set(p.x + Math.sin(this.t * 2) * 0.3, p.y - 0.4 + kk * 1.4, p.z + Math.cos(this.t * 2) * 0.3); plus.material.opacity = 1 - kk; plus.material.transparent = true;
      },
      end() { scene.remove(g, beam, plus); },
    });
    return o;
  }
  function supplyBeacon(groundPos, dur) { pillar(groundPos, COLORS.mend, 50, dur, 0.7); ring(groundPos, COLORS.mend, 0.5, 4, 1.2, 0.08); }

  return {
    COLORS, ring, sphereWave, pillar, sparks, streak, flash,
    grappleRope, grappleHit, launchPad, sonarCone, overwatch, shell, bigBoom, stimTrail, dome, energyWall, blink, phaseBurst, healDrone, supplyBeacon,
    update(dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const o = list[i]; o.t += dt;
        const k = Math.min(1, o.t / o.dur);
        o.update(k, dt);
        if (o.t >= o.dur) { list.splice(i, 1); if (o.end) o.end(); }
      }
    },
    clear() { const all = list.splice(0); for (const o of all) { o.cleared = true; if (o.end) o.end(); } },
  };
}

module.exports = { create, COLORS };
