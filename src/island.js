'use strict';
// =====================================================================
// Island outline: the playable area is an irregular island (bays and headlands),
// not a square. One radius per direction, smooth and deterministic, shared by the
// cliffs, the boundary walls, spawns, the ring and the map renderer.
// =====================================================================
const EXT = 430;                       // half-size of the bounding square (map render / loops)
function radius(a) {
  a += 2.43;   // rotate the shape: the narrowest bay faces west, where the old city only reaches ~200 m
  return 352 + 24 * Math.sin(3 * a + 0.7) + 16 * Math.sin(5 * a + 2.1) + 10 * Math.sin(8 * a + 4.2) + 6 * Math.sin(13 * a + 1.3);
}
const radiusAt = (x, z) => radius(Math.atan2(z, x));
// inside the island with a margin (m) from the shore
const inside = (x, z, margin = 0) => Math.hypot(x, z) < radius(Math.atan2(z, x)) - margin;
// outline polygon (for the map + walls)
function outline(n = 360) { const pts = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = radius(a); pts.push([Math.cos(a) * r, Math.sin(a) * r]); } return pts; }
module.exports = { EXT, radius, radiusAt, inside, outline };
