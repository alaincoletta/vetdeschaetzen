// Marks, per cage vertex, how far up each limb it sits (0 at the hoof … 1 above knee and hock)
// and which vertices belong to the hoof capsule, so the runtime can paint a bay coat: black
// points on the lower limbs, horn-coloured hooves. Distances are measured along the surface,
// so they hold in every pose.
// Run: npm run landmarks   →  src/hero/coat.json
import fs from 'node:fs';
import { frames, N, triangles } from './glb.mjs';
import { rings } from './rings.mjs';

const adjacency = Array.from({ length: N }, () => new Set());
for (let t = 0; t < triangles.length; t += 3) for (let e = 0; e < 3; e++) { const a = triangles[t + e], b = triangles[t + (e + 1) % 3]; adjacency[a].add(b); adjacency[b].add(a); }
const edge = (a, b) => frames.reduce((s, f) => s + Math.hypot(f[a * 3] - f[b * 3], f[a * 3 + 1] - f[b * 3 + 1], f[a * 3 + 2] - f[b * 3 + 2]), 0) / frames.length;

const distance = new Float64Array(N).fill(Infinity), done = new Uint8Array(N);
const hoof = new Uint8Array(N);
for (const leg of Object.values(rings)) {
  for (const i of leg.bottom) distance[i] = 0;
  for (const i of [...leg.bottom, ...leg.coronet]) hoof[i] = 1;
}
for (;;) {
  let u = -1;
  for (let i = 0; i < N; i++) if (!done[i] && (u < 0 || distance[i] < distance[u])) u = i;
  if (u < 0 || distance[u] === Infinity) break;
  done[u] = 1;
  for (const v of adjacency[u]) distance[v] = Math.min(distance[v], distance[u] + edge(u, v));
}
// hoof → knee/hock is about 55–65 units along the skin; fade the black out over the forearm and gaskin
const limb = Array.from(distance, d => +Math.min(1, Math.max(0, (d - 50) / 55)).toFixed(3));
fs.writeFileSync(new URL('../../src/hero/coat.json', import.meta.url), JSON.stringify({ limb, hoof: Array.from(hoof) }));
console.log('coat:', limb.filter(v => v < 1).length, 'limb vertices,', hoof.reduce((a, b) => a + b, 0), 'hoof vertices');
