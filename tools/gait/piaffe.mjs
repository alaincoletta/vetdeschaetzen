// Authors a piaffe for a horse that only knows how to gallop.
//
// The model has no rig, only 15 gallop keyframes. But a gallop already contains every limb
// position a piaffe needs: each leg standing under the body, and each leg lifted and flexed.
// So the piaffe is assembled from the gallop itself:
//
//   • the trunk of one keyframe is kept still;
//   • each leg is transplanted from the keyframes where it stands, and where it is lifted,
//     riding on the rigid motion of the part of the trunk it hangs from, so the modellers'
//     own shoulder and thigh deformation comes with it;
//   • between "standing" and "lifted" the limb is interpolated joint by joint (the mesh's
//     edge rings are the joints), so bones keep their length;
//   • diagonal pairs alternate, the body is levelled on its standing hooves, and the head,
//     tail and a little spring in the fetlocks are added on top.
//
// Output: cage keyframes, consumed by the landmark builder and by the site.
import { frames as G, N, triangles } from '../landmarks/glb.mjs';
import { rings } from '../landmarks/rings.mjs';
import { rigidFit, mulv } from '../landmarks/rigid.mjs';

export const KEYFRAMES = 16;
export const PERIOD = 1.16; // seconds for both diagonals

const BASE = 12; // the gallop keyframe whose trunk the piaffe stands in: level, neck raised
// Where in the gallop each leg stands under the body (`stance`, searched between two keyframes
// for the one that puts the hoof at `under`), and where it is lifted and flexed (`lift`, of which
// as much is used as raises the toe to `clearance`). `reach` brings the lifted knee forward.
// A gallop is not symmetrical: the trailing legs never fold as high as the leading ones. So the
// right legs take their own standing pose but borrow the *motion* of the left ones (`like`).
const LEGS = {
  LF: { part: 'thorax', stance: [3, 3], lift: 12, clearance: 19, reach: 10, pair: 0 },
  RF: { part: 'thorax', stance: [0, 0], lift: 9, like: 'LF', clearance: 19, reach: 10, pair: 1 },
  LH: { part: 'croup', stance: [13, 14], under: -58, lift: 8, clearance: 9, reach: 0, pair: 1 },
  RH: { part: 'croup', stance: [9, 10], under: -58, lift: 6, like: 'LH', clearance: 9, reach: 0, pair: 0 },
};
const ORDER = ['bottom', 'coronet', 'fetlock', 'lo', 'hi', 'top'];
const DEG = Math.PI / 180;
/** How far the head is brought in at the poll. Kept modest: the nose stays in front of the vertical. */
const POLL_FLEXION = 6;

// ── small vector kit ─────────────────────────────────────────────────────
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const get = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
const put = (P, i, v) => { P[i * 3] = v[0]; P[i * 3 + 1] = v[1]; P[i * 3 + 2] = v[2]; };
const centroid = (P, ids) => { const c = [0, 0, 0]; for (const i of ids) for (let k = 0; k < 3; k++) c[k] += P[i * 3 + k] / ids.length; return c; };
/** Rotation matrix (row-major) about a unit axis. */
const rotation = (axis, angle) => {
  const [x, y, z] = axis, c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
};
/** The same rotation, taken only part of the way. */
const partial = (R, t) => {
  const angle = Math.acos(Math.min(1, Math.max(-1, (R[0] + R[4] + R[8] - 1) / 2)));
  if (angle < 1e-5) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return rotation(unit([R[7] - R[5], R[2] - R[6], R[3] - R[1]]), angle * t);
};
const slerp = (a, b, t) => {
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
  if (angle < 1e-5) return a;
  return mulv(rotation(unit(cross(a, b)), angle * t), a);
};
/** Rotate about the transverse axis through `pivot` (positive angles bring +Y towards +Z). */
const pitch = (p, pivot, angle) => {
  const y = p[1] - pivot[1], z = p[2] - pivot[2], c = Math.cos(angle), s = Math.sin(angle);
  return [p[0], pivot[1] + y * c - z * s, pivot[2] + y * s + z * c];
};

// ── the gallop, and what is where on the mesh ────────────────────────────
const gallop = f => {
  const a = ((Math.floor(f) % G.length) + G.length) % G.length, b = (a + 1) % G.length, t = f - Math.floor(f);
  return G[a].map((v, i) => v + (G[b][i] - v) * t);
};
const REST = G[0];
const ringOf = new Map();
for (const [leg, r] of Object.entries(rings)) for (const name of ORDER) for (const i of r[name]) ringOf.set(i, leg);
const where = fn => [...Array(N).keys()].filter(i => !ringOf.has(i) && fn(REST[i * 3], REST[i * 3 + 1], REST[i * 3 + 2]));
const PARTS = {
  thorax: where((x, y, z) => z > 0 && z < 62 && y >= 100),
  croup: where((x, y, z) => z > -95 && z < -45 && y >= 108),
};
const HEAD = where((x, y, z) => z > 100 && y > 112);
const TAIL = where((x, y, z) => z < -88 && y > 118);
const nearest = p => { let best = 0, d = Infinity; for (let i = 0; i < N; i++) { const e = len(sub(get(REST, i), p)); if (e < d) { d = e; best = i; } } return best; };
const POLL = nearest([0, 176, 103]), DOCK = nearest([0, 134, -90]);

// distance along the skin from each hoof, which says how much a vertex belongs to that leg
const adjacency = Array.from({ length: N }, () => new Set());
for (let t = 0; t < triangles.length; t += 3) for (let e = 0; e < 3; e++) { const a = triangles[t + e], b = triangles[t + (e + 1) % 3]; adjacency[a].add(b); adjacency[b].add(a); }
const edge = (a, b) => G.reduce((s, f) => s + len(sub(get(f, a), get(f, b))), 0) / G.length;
function fromHoof(leg) {
  const d = new Float64Array(N).fill(Infinity), done = new Uint8Array(N);
  for (const i of rings[leg].bottom) d[i] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < N; i++) if (!done[i] && (u < 0 || d[i] < d[u])) u = i;
    if (u < 0 || d[u] === Infinity) break;
    done[u] = 1;
    for (const v of adjacency[u]) d[v] = Math.min(d[v], d[u] + edge(u, v));
  }
  return d;
}
/** How strongly each non-ring vertex follows a leg: 1 at the top ring, fading into the trunk. */
const follow = {};
for (const [leg, spec] of Object.entries(LEGS)) {
  const d = fromHoof(leg), top = rings[leg].top.reduce((s, i) => s + d[i], 0) / rings[leg].top.length;
  const reach = spec.part === 'thorax' ? 55 : 75;
  follow[leg] = Float32Array.from({ length: N }, (_, i) => (ringOf.has(i) ? 0 : 1 - smooth(d[i] - top, 0, reach)));
}

// ── assembling a pose ────────────────────────────────────────────────────
const base = gallop(BASE);
/** The whole mesh of gallop keyframe `f`, carried into the base trunk by the rigid motion of `part`. */
function transplant(part, f) {
  const source = gallop(f), ids = PARTS[part];
  const fit = rigidFit(ids.map(i => get(source, i)), ids.map(i => get(base, i)));
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) put(out, i, fit(get(source, i)));
  return out;
}
/**
 * `s` of the way from mesh A to mesh B for one leg: its rings are interpolated joint by joint,
 * from the top ring down, so every segment keeps its length; everything else moves linearly.
 */
function blendLimb(leg, A, B, s) {
  const out = new Float32Array(N * 3);
  for (let i = 0; i < out.length; i++) out[i] = A[i] + (B[i] - A[i]) * s;
  const r = rings[leg];
  const cA = ORDER.map(n => centroid(A, r[n])), cB = ORDER.map(n => centroid(B, r[n]));
  const c = [];
  c[5] = mix(cA[5], cB[5], s);
  for (let i = 4; i >= 0; i--) {
    const a = sub(cA[i], cA[i + 1]), b = sub(cB[i], cB[i + 1]);
    c[i] = add(c[i + 1], slerp(unit(a), unit(b), s), len(a) + (len(b) - len(a)) * s);
  }
  ORDER.forEach((name, i) => {
    const ids = r[name];
    const turn = partial(rigidFit(ids.map(v => get(A, v)), ids.map(v => get(B, v))).R, s);
    for (const v of ids) put(out, v, add(c[i], mulv(turn, sub(get(A, v), cA[i]))));
  });
  return out;
}
const sources = Object.fromEntries(Object.entries(LEGS).map(([leg, spec]) => {
  const [f0, f1] = spec.stance, A = transplant(spec.part, f0);
  let stance = A;
  if (f1 !== f0) {
    const B = transplant(spec.part, f1), z = t => centroid(blendLimb(leg, A, B, t), rings[leg].bottom)[2] - spec.under;
    let lo = 0, hi = 1;
    for (let n = 0; n < 24; n++) { const mid = (lo + hi) / 2; if (Math.sign(z(mid)) === Math.sign(z(lo))) lo = mid; else hi = mid; }
    stance = blendLimb(leg, A, B, (lo + hi) / 2);
  }
  return [leg, { stance, lift: transplant(spec.part, spec.lift) }];
}));
// give the right legs the left legs' motion, mirrored, starting from their own standing pose
for (const [leg, spec] of Object.entries(LEGS)) {
  if (!spec.like) continue;
  const A = sources[spec.like].stance, B = sources[spec.like].lift, own = sources[leg].stance, out = sources[leg].lift;
  const from = rings[spec.like], to = rings[leg];
  const cA = ORDER.map(n => centroid(A, from[n])), cB = ORDER.map(n => centroid(B, from[n])), cO = ORDER.map(n => centroid(own, to[n]));
  const flip = v => [-v[0], v[1], v[2]], flipR = R => [R[0], -R[1], -R[2], -R[3], R[4], R[5], -R[6], R[7], R[8]];
  const c = [];
  c[5] = add(cO[5], flip(sub(cB[5], cA[5])));
  for (let i = 4; i >= 0; i--) {
    const a = unit(sub(cA[i], cA[i + 1])), b = unit(sub(cB[i], cB[i + 1]));
    const angle = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
    const swing = angle < 1e-5 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : flipR(rotation(unit(cross(a, b)), angle));
    c[i] = add(c[i + 1], mulv(swing, sub(cO[i], cO[i + 1])));
  }
  ORDER.forEach((name, i) => {
    const turn = flipR(rigidFit(from[name].map(v => get(A, v)), from[name].map(v => get(B, v))).R);
    for (const v of to[name]) put(out, v, add(c[i], mulv(turn, sub(get(own, v), cO[i]))));
  });
}
const amount = Object.fromEntries(Object.keys(LEGS).map(leg => [leg, 0.5]));

/** `lift`: how far each leg is lifted, 0..1. */
function assemble(lift) {
  const out = Float32Array.from(base);
  const weight = new Float32Array(N), offset = new Float32Array(N * 3);
  const posed = {};
  for (const leg of Object.keys(LEGS)) {
    const s = lift[leg] * amount[leg];
    const P = posed[leg] = blendLimb(leg, sources[leg].stance, sources[leg].lift, s);
    if (LEGS[leg].reach && s > 0) {
      // swing everything below the elbow forward, so the hoof hangs under the raised knee
      const r = rings[leg], pivot = centroid(P, r.top), angle = -LEGS[leg].reach * DEG * lift[leg];
      for (const name of ORDER.slice(0, 5)) for (const i of r[name]) put(P, i, pitch(get(P, i), pivot, angle));
    }
    for (let i = 0; i < N; i++) {
      const w = follow[leg][i];
      if (w <= 0) continue;
      weight[i] += w;
      for (let k = 0; k < 3; k++) offset[i * 3 + k] += w * (P[i * 3 + k] - base[i * 3 + k]);
    }
  }
  for (let i = 0; i < N; i++) { const k = 1 / Math.max(1, weight[i]); for (let c = 0; c < 3; c++) out[i * 3 + c] += offset[i * 3 + c] * k; }
  for (const [i, leg] of ringOf) put(out, i, get(posed[leg], i));
  return out;
}

// stand the horse level on its four planted hooves
const standing = assemble({ LF: 0, RF: 0, LH: 0, RH: 0 });
const hoof = legs => { const c = [0, 0, 0]; for (const l of legs) { const p = centroid(standing, rings[l].bottom); for (let k = 0; k < 3; k++) c[k] += p[k] / legs.length; } return c; };
const fore = hoof(['LF', 'RF']), hind = hoof(['LH', 'RH']);
const LEVEL = Math.atan2(fore[1] - hind[1], fore[2] - hind[2]);
const level = P => { for (let i = 0; i < N; i++) put(P, i, pitch(get(P, i), [0, 0, 0], LEVEL)); return P; };
level(standing);
// A leg borrowed from another keyframe never lands exactly on the ground: settle each hoof by
// the small difference, taken up along the limb the way a real fetlock and pastern would.
const lowest = leg => Math.min(...rings[leg].bottom.map(i => standing[i * 3 + 1]));
const GROUND = Math.min(...Object.keys(LEGS).map(lowest));
const settle = Object.fromEntries(Object.keys(LEGS).map(leg => [leg, GROUND - lowest(leg)]));

// settle is shared out evenly along the limb, by how far down it each ring sits
const drop = new Float32Array(N);
for (const [leg, r] of Object.entries(rings)) {
  const c = ORDER.map(n => centroid(standing, r[n]));
  let total = 0; const at = [0];
  for (let i = 4; i >= 0; i--) { total += len(sub(c[i], c[i + 1])); at[5 - i] = total; }
  ORDER.forEach((name, i) => { for (const v of r[name]) drop[v] = settle[leg] * at[5 - i] / total; });
}
const grounded = (P) => { level(P); for (let i = 0; i < N; i++) P[i * 3 + 1] += drop[i] - GROUND; return P; };
// use as much of each lifted pose as raises the toe to the wanted clearance
for (const [leg, spec] of Object.entries(LEGS)) {
  const clearance = a => { amount[leg] = a; const P = grounded(assemble({ LF: 0, RF: 0, LH: 0, RH: 0, [leg]: 1 })); return Math.min(...rings[leg].bottom.map(i => P[i * 3 + 1])); };
  let lo = 0, hi = 1;
  for (let n = 0; n < 20; n++) { const mid = (lo + hi) / 2; if (clearance(mid) < spec.clearance) lo = mid; else hi = mid; }
  amount[leg] = (lo + hi) / 2;
}

// how much of the body's spring reaches each vertex: none at the hoof, all of it above the elbow and stifle
const spring = new Float32Array(N).fill(1);
const SPRING = { bottom: 0, coronet: 0, fetlock: 0.2, lo: 0.55, hi: 0.65, top: 1 };
for (const r of Object.values(rings)) for (const name of ORDER) for (const i of r[name]) spring[i] = SPRING[name];
// the poll flexes over the top third of the neck; the tail hangs from its dock
const flex = Float32Array.from({ length: N }, (_, i) => (HEAD.includes(i) ? 1 : REST[i * 3 + 1] > 110 && !ringOf.has(i) ? smooth(REST[i * 3 + 2], 62, 100) * 0.85 : 0));
const along = Float32Array.from({ length: N }, (_, i) => (TAIL.includes(i) ? Math.min(1, Math.max(0, (-88 - REST[i * 3 + 2]) / 82)) : -1));

export function piaffe(phase) {
  // diagonal pairs alternate, with a breath of double support between them
  const up = pair => { const u = (((phase - pair * 0.5 + 1) % 1) / 0.5 - 0.05) / 0.9; return u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 : 0; };
  const P = grounded(assemble(Object.fromEntries(Object.entries(LEGS).map(([leg, s]) => [leg, up(s.pair)]))));
  const beat = Math.sin(4 * Math.PI * phase);
  const poll = get(P, POLL), dock = get(P, DOCK);
  for (let i = 0; i < N; i++) {
    let p = get(P, i);
    if (flex[i] > 0) p = pitch(p, poll, (POLL_FLEXION + 1.2 * beat) * DEG * flex[i]);
    if (along[i] >= 0) p = pitch(p, dock, -(62 + 5 * Math.sin(4 * Math.PI * phase - 2.2 * along[i])) * DEG * smooth(along[i], 0, 0.5));
    p[1] += 0.6 + (1.1 * Math.cos(4 * Math.PI * phase) - 1.1) * spring[i];
    put(P, i, p);
  }
  return P;
}

export const frames = Array.from({ length: KEYFRAMES }, (_, k) => piaffe(k / KEYFRAMES));

if (process.argv[1] === import.meta.filename) {
  const { sideView } = await import('./view.mjs');
  const shown = [0, 0.125, 0.25, 0.375, 0.5, 0.75];
  console.log(JSON.stringify(sideView(shown.map(p => ({ label: 'piaffe ' + p, position: piaffe(p) })))), 'level', (LEVEL / DEG).toFixed(1), 'settle', JSON.stringify(settle, (k, v) => typeof v === 'number' ? +v.toFixed(1) : v), 'amount', JSON.stringify(amount, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
}

/** Hoof track of every leg through the cycle: [height above ground, position along the body]. */
export function report() {
  const rows = {};
  for (const leg of Object.keys(LEGS)) rows[leg] = [];
  for (let k = 0; k < 16; k++) { const P = piaffe(k / 16); for (const leg of Object.keys(LEGS)) { const c = centroid(P, rings[leg].bottom); rows[leg].push(`${(Math.min(...rings[leg].bottom.map(i => P[i * 3 + 1]))).toFixed(0)}/${c[2].toFixed(0)}`); } }
  return Object.entries(rows).map(([leg, r]) => leg + '  ' + r.join(' ')).join('\n');
}
if (process.argv[1] === import.meta.filename) console.log(report());
