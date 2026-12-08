// Verifies that the skeleton stays inside the horse as the plate sees it: for a set of
// stride phases, samples bone vertices and counts how many fall outside the silhouette
// of the (morphed) skin from the camera.
// Needs the dev server:  npm run dev -- --port 5199 && node tools/check-inside.mjs [nameRegex]
import { chromium } from 'playwright';
const filter = process.argv[2] || '';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(process.env.URL || 'http://localhost:5199/', { waitUntil: 'load' }); await page.waitForTimeout(2000);
const result = await page.evaluate(async filter => {
  const hero = window.__hero, horse = hero.horse;
  const V3 = hero.skeleton.root.position.constructor;
  const idx = horse.geometry.index.array, nv = horse.geometry.attributes.position.count;
  const P = new Float32Array(nv * 3), v = new V3(), w = new V3();
  const eye = hero.camera.position;
  // does the sight line from the camera to p pass through the skin at all?
  const covered = (p) => {
    const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-9) continue;
      const tx = eye.x - P[a], ty = eye.y - P[a + 1], tz = eye.z - P[a + 2];
      const u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const s = (dx * qx + dy * qy + dz * qz) / det; if (s < 0 || u + s > 1) continue;
      return true;
    }
    return false;
  };
  const re = new RegExp(filter); const worst = {}; let sum = 0;
  for (let k = 0; k < 90; k++) {
    hero.debug.phase = k / 90;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (let i = 0; i < nv; i++) { horse.getVertexPosition(i, v); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
    for (const m of hero.skeleton.root.children) {
      if (!re.test(m.name)) continue;
      const pos = m.geometry.attributes.position, den = m.geometry.attributes.density; let o = 0, n = 0;
      for (let i = 0; i < pos.count; i += 5) { if (den.getX(i) <= 0) continue; w.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); n++; if (!covered(w)) o++; }
      const f = o / Math.max(1, n); sum += f;
      if (!worst[m.name] || f > worst[m.name].f) worst[m.name] = { f, phase: k / 90 };
    }
  }
  const bad = Object.entries(worst).filter(([, o]) => o.f > 0.004).sort((a, b) => b[1].f - a[1].f);
  return `total ${sum.toFixed(2)}\n` + (bad.length ? bad.map(([name, o]) => `   ${name.padEnd(18)} ${(o.f * 100).toFixed(1).padStart(5)}% outside at phase ${o.phase.toFixed(2)}`).join('\n') : '   every bone stays inside the silhouette');
}, filter);
console.log(result);
await browser.close();
