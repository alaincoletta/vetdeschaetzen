// Derives per-keyframe skeletal landmarks for every clip the hero performs (tools/gait), and
// writes those clips' keyframes for the site. The model has no rig, so joints are recovered
// from the surface itself:
//  - limb joints  = centroids of the edge rings that encircle each limb segment
//  - trunk points = anatomical points chosen in frame 0, carried along by a
//                   rigid (Kabsch) fit of the surrounding skin vertices.
// Anatomy is defined once, on the model's own first keyframe (W); the clips' keyframes (M),
// laid end to end, are then followed from there.
// Run: npm run landmarks   →  src/hero/landmarks.json, src/hero/clips.json, public/models/poses.bin
import fs from 'node:fs';
import { frames as W, N as NW } from './glb.mjs';
import { rigidFit } from './rigid.mjs';
import { rings } from './rings.mjs';
import { clips, facts } from '../gait/author.mjs';

const index = {}; const M = [];
for (const [name, make] of Object.entries(clips)) { const frames = make(); index[name] = { start: M.length, count: frames.length }; M.push(...frames); }

const P0 = W[0];
const pt = (f, i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
const cen = (f, ids) => { const c = [0, 0, 0]; for (const i of ids) for (let k = 0; k < 3; k++) c[k] += f[i * 3 + k] / ids.length; return c; };
const inRing = new Set(Object.values(rings).flatMap(r => Object.values(r).flat()));
const sel = fn => [...Array(NW).keys()].filter(i => !inRing.has(i) && fn(P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2]));
const groups = {
  head: sel((x, y, z) => z > 100 && y > 112),
  croup: sel((x, y, z) => z > -95 && z < -45 && y >= 108),
  tail: sel((x, y, z) => z < -86 && y > 120),
  trunk: sel((x, y, z) => !(z > 16 && y > 126) && !(z > 64 && y > 102) && !(z < -100 && y > 120)),
};
const fitGroup = ids => M.map(f => rigidFit(ids.map(i => pt(P0, i)), ids.map(i => pt(f, i))));
groups.thorax = sel((x, y, z) => z > -20 && z < 45 && y >= 105 && !(z > 16 && y > 128));
const groupFits = { head: fitGroup(groups.head), croup: fitGroup(groups.croup), thorax: fitGroup(groups.thorax) };
const knn = (p, K, pool) => pool.map(i => [Math.hypot(P0[i * 3] - p[0], P0[i * 3 + 1] - p[1], P0[i * 3 + 2] - p[2]), i]).sort((a, b) => a[0] - b[0]).slice(0, K).map(e => e[1]);

const out = {}; const report = [];
const bindGroup = (name, p, g) => { out[name] = groupFits[g].map(f => f(p)); };
const bindKnn = (name, p, K = 12, pool = groups.trunk) => { const ids = knn(p, K, pool); const fits = fitGroup(ids); out[name] = fits.map(f => f(p)); report.push(`${name}: knn rms max ${Math.max(...fits.map(f => f.rms)).toFixed(2)}`); };
const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth01 = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };

// ---- limbs
for (const [leg, r] of Object.entries(rings)) {
  for (const k of ['bottom', 'coronet', 'fetlock', 'lo', 'hi', 'top']) out[`${leg}_${k}`] = M.map(f => cen(f, r[k]));
  // toe: rigid with the hoof capsule, defined in the keyframe where the sole is flattest on the ground
  let ref = 0, best = 1e9;
  W.forEach((f, k) => { const ys = r.bottom.map(i => f[i * 3 + 1]); const s = Math.max(...ys) - Math.min(...ys) + Math.max(0, cen(f, r.bottom)[1] - 4) * 0.5; if (s < best) { best = s; ref = k; } });
  const hoof = [...r.bottom, ...r.coronet]; const A = hoof.map(i => pt(W[ref], i)); const c = cen(W[ref], r.bottom);
  out[`${leg}_toe`] = M.map(f => rigidFit(A, hoof.map(i => pt(f, i)))([c[0], c[1], c[2] + 8]));
  report.push(`${leg}: hoof reference frame ${ref} (flatness ${best.toFixed(2)})`);
  if (leg[1] === 'H') {
    // point of the hock: the three skin vertices of the hock that sit furthest back and highest while the limb stands
    const hock = [...r.lo, ...r.hi]; const hc = cen(W[ref], hock);
    const tip = hock.map(i => [(hc[2] - W[ref][i * 3 + 2]) + 0.6 * (W[ref][i * 3 + 1] - hc[1]), i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(e => e[1]);
    out[`${leg}_cal`] = M.map(f => cen(f, tip));
    report.push(`${leg}: point of hock from vertices ${tip.join(',')}`);
  }
}
// ---- skull (rigid with the head): poll, muzzle, left
bindGroup('sk_o', [0, 176, 103], 'head'); bindGroup('sk_m', [0, 122, 126], 'head'); bindGroup('sk_l', [10, 176, 103], 'head');
// ---- vertebral column control points [name, y, z, binding]
const spine = [
  ['c1', 167, 98, 'head'],
  ['t1', 114.5, 52, 'thorax'], ['t3', 118.5, 42, 'thorax'], ['t6', 122.5, 29], ['t10', 125, 13], ['t14', 126, 0], ['t18', 126.5, -15],
  ['l3', 127, -32], ['l6', 129.5, -49], ['s3', 131.5, -65, 'croup'], ['s5', 133, -78, 'croup'],
  ['cd3', 136, -93, 'tail'], ['cd6', 138, -108, 'tail'], ['cd9', 140.5, -122, 'tail'], ['cd12', 139, -138, 'tail'], ['cd15', 135.5, -152, 'tail'],
];
for (const [n, y, z, b] of spine) {
  // the first thoracic vertebrae sit in the ribcage; C2–C7 span the mobile cervical column from T1 to the atlas (C1)
  if (b === 'head' || b === 'croup' || b === 'thorax') bindGroup('sp_' + n, [0, y, z], b);
  else if (b === 'tail') bindKnn('sp_' + n, [0, y, z], 8, groups.tail);
  else bindKnn('sp_' + n, [0, y, z], 12);
}
// Cervical column (C7…C2) and cervicothoracic inlet flexion: in a raised neck the column dips into a gentle S-curve
// at the base (exact rest positions [-4.5, -6, -5.5, -4, -2.5, -1] below the T1→C1 chord); as the horse stretches into
// a jumping bascule, that S-curve uncoils into a straight, evenly spaced column aligned with the thoracic spine.
const CERVICAL_SAG = [4.5, 6.0, 5.5, 4.0, 2.5, 1.0]; // C7, C6, C5, C4, C3, C2 ventral dip in collected/rest posture
for (let c = 7; c >= 2; c--) out[`sp_c${c}`] = [];
M.forEach((_, f) => {
  const fit = groupFits.thorax[f];
  const up = [fit.R[1], fit.R[4], fit.R[7]]; // dorsal axis of the ribcage in frame f
  const c1 = out.sp_c1[f];
  let t1 = out.sp_t1[f], t3 = out.sp_t3[f];
  const rise = (c1[0] - t1[0]) * up[0] + (c1[1] - t1[1]) * up[1] + (c1[2] - t1[2]) * up[2];
  const collected = smooth01((rise - 14) / (52.5 - 14));
  // When the neck stretches straight out in bascule, T1 lifts gently out of its resting inlet dip to meet the T3→C1 line.
  const lift = 1 - collected;
  t1 = [t1[0] + up[0] * 2.5 * lift, t1[1] + up[1] * 2.5 * lift, t1[2] + up[2] * 2.5 * lift];
  void t3;
  out.sp_t1[f] = t1;
  for (let k = 1; k <= 6; k++) {
    const c = 8 - k, u = k / 7, sag = CERVICAL_SAG[k - 1] * collected;
    out[`sp_c${c}`].push([
      t1[0] + (c1[0] - t1[0]) * u - up[0] * sag,
      t1[1] + (c1[1] - t1[1]) * u - up[1] * sag,
      t1[2] + (c1[2] - t1[2]) * u - up[2] * sag,
    ]);
  }
});
// ---- sternum, scapular pivots, pelvis frame, hips
bindGroup('st_a', [0, 91, 59], 'thorax'); bindGroup('st_b', [0, 84, 22], 'thorax');
bindGroup('LF_piv', [7.5, 129.5, 27], 'thorax'); bindGroup('RF_piv', [-7.5, 129.5, 27], 'thorax');
bindGroup('pv_o', [0, 132, -62], 'croup'); bindGroup('pv_f', [0, 132, -52], 'croup'); bindGroup('pv_l', [10, 132, -62], 'croup');

const names = Object.keys(out);
const data = { frames: M.length, names, points: names.map(n => out[n].flat().map(v => Math.round(v * 100) / 100)) };
const outFile = new URL('../../src/hero/landmarks.json', import.meta.url);
fs.writeFileSync(outFile, JSON.stringify(data));
console.log(report.join('\n')); console.log(names.length, 'landmarks,', fs.statSync(outFile).size, 'bytes');
console.log('croup rms', groupFits.croup.map(f => f.rms.toFixed(1)).join(' '));

// the clips themselves: cage keyframes for the site to refine and animate
const poses = new Float32Array(M.length * NW * 3);
M.forEach((f, k) => poses.set(f, k * NW * 3));
fs.writeFileSync(new URL('../../public/models/poses.bin', import.meta.url), Buffer.from(poses.buffer));
const round = v => Math.round(v * 1000) / 1000;
fs.writeFileSync(new URL('../../src/hero/clips.json', import.meta.url), JSON.stringify({
  vertices: NW, frames: M.length, slim: facts.slim,
  passage: { ...index.passage, period: facts.passage.period, travel: round(facts.passage.travel) },
  gallop: { ...index.gallop, travel: round(facts.gallop.travel) },
  jump: { ...index.jump, ...facts.jump },
}, null, 2) + '\n');
console.log('clips:', Object.entries(index).map(([n, c]) => `${n} ${c.count}`).join(', '), `(${M.length} keyframes, ${(poses.byteLength / 1024).toFixed(0)} kB)`);
