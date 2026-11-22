'use strict';
// Apocalyptic sky: real-time shader (no external files).
// Dusty red-orange gradient, layered smoky clouds lit from below, hazy low sun, faint embers glow on the horizon.
const THREE = require('three');

function createSky(scene, sunDir) {
  const uniforms = {
    uTime: { value: 0 },
    uSun: { value: sunDir.clone().normalize() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_Position.z = gl_Position.w; // always behind everything
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uSun;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        // base gradient: ember horizon -> rust mid -> dark smoky zenith
        vec3 horizon = vec3(0.95, 0.47, 0.22);
        vec3 mid = vec3(0.47, 0.17, 0.09);
        vec3 zenith = vec3(0.11, 0.05, 0.05);
        vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.22, h));
        col = mix(col, zenith, smoothstep(0.2, 0.85, h));
        if (h < 0.0) col = mix(horizon * 0.55, vec3(0.12, 0.06, 0.05), smoothstep(0.0, -0.25, h));
        // hazy low sun with a wide glow
        float sd = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.62, 0.3) * pow(sd, 6.0) * 0.55;
        col += vec3(1.0, 0.8, 0.55) * pow(sd, 120.0) * 1.6;
        // clouds: two drifting smoke layers projected on a dome
        if (h > -0.05) {
          vec2 uv = d.xz / (h + 0.18);
          float t = uTime * 0.008;
          float c1 = fbm(uv * 1.3 + vec2(t, t * 0.6));
          float c2 = fbm(uv * 3.1 - vec2(t * 1.7, -t));
          float cloud = smoothstep(0.42, 0.85, c1 * 0.75 + c2 * 0.4);
          float lit = pow(max(dot(normalize(vec3(d.x, 0.15, d.z)), normalize(vec3(uSun.x, 0.15, uSun.z))), 0.0), 3.0);
          vec3 cloudCol = mix(vec3(0.16, 0.08, 0.07), vec3(0.85, 0.38, 0.17), 0.25 + 0.6 * lit);
          cloudCol = mix(cloudCol, vec3(0.06, 0.04, 0.04), smoothstep(0.65, 1.0, c2)); // dark smoke cores
          col = mix(col, cloudCol, cloud * smoothstep(-0.05, 0.12, h) * 0.92);
        }
        // distant fires: warm glow along the horizon in a few directions
        float az = atan(d.z, d.x);
        float fires = pow(max(0.0, sin(az * 3.0 + 1.3)), 6.0) + 0.6 * pow(max(0.0, sin(az * 5.0 - 0.7)), 10.0);
        col += vec3(1.0, 0.35, 0.08) * fires * 0.35 * smoothstep(0.12, 0.0, abs(h - 0.01));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  scene.add(mesh);
  return { mesh, update(t, camPos) { uniforms.uTime.value = t; mesh.position.copy(camPos); } };
}

module.exports = { createSky };
