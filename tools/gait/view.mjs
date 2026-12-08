// Debug view of cage poses: node tools/gait/view.mjs  (used while authoring a gait; writes /tmp/gait.html)
import fs from 'node:fs';
import { triangles } from '../landmarks/glb.mjs';

/** poses: [{ label, position: Float32Array }] drawn side-on (left side of the horse towards the viewer). */
export function sideView(poses, file = '/tmp/gait.html', cols = 3, S = 1.45) {
  const W = 420 * S, H = 320 * S;
  let svg = '';
  poses.forEach(({ label, position: f }, n) => {
    const ox = (n % cols) * W + 20, oy = Math.floor(n / cols) * H + 12;
    const X = i => ox + (190 - f[i * 3 + 2]) * S, Y = i => oy + (300 - f[i * 3 + 1]) * S;
    const tris = [];
    for (let t = 0; t < triangles.length; t += 3) { const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]]; tris.push([(f[a * 3] + f[b * 3] + f[c * 3]) / 3, a, b, c]); }
    tris.sort((p, q) => p[0] - q[0]);
    for (const [x, a, b, c] of tris) { const shade = Math.round(120 + x * 2.2); svg += `<polygon points="${[a, b, c].map(i => X(i).toFixed(1) + ',' + Y(i).toFixed(1)).join(' ')}" fill="rgb(${shade},${shade - 20},${shade - 40})" stroke="#0004" stroke-width="0.3"/>`; }
    svg += `<line x1="${ox}" y1="${oy + 300 * S}" x2="${ox + W - 30}" y2="${oy + 300 * S}" stroke="#06c" stroke-width="0.6"/><text x="${ox}" y="${oy + 10}" font-size="12" font-family="monospace">${label}</text>`;
  });
  const rows = Math.ceil(poses.length / cols);
  fs.writeFileSync(file, `<body style="margin:0;background:#fff"><svg width="${cols * W + 20}" height="${rows * H + 20}" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`);
  return { width: Math.round(cols * W + 20), height: Math.round(rows * H + 20) };
}
