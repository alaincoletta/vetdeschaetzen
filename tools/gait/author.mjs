// Authors the movements of the hero (piaffe, passage, a jump) for a horse that only knows how
// to gallop.
//
// The model has no rig, only 15 gallop keyframes. But a gallop already contains every limb
// position these movements need: each leg planted anywhere under the body, lifted and flexed,
// folded tight under the chest, trailing behind, reaching forward. So they are assembled from
// the gallop itself:
//
//   • a trunk is chosen (one keyframe held still, or a slow passage through a few);
//   • each leg is transplanted from the keyframes that hold the wanted poses, riding on the
//     rigid motion of the part of the trunk it hangs from, so the modellers' own shoulder and
//     thigh deformation comes with it;
//   • between any two such poses the limb is interpolated joint by joint (the mesh's edge
//     rings are the joints), so bones keep their length;
//   • the whole pose is then stood on the ground, or thrown along a ballistic arc.
//
// Piaffe:  on the spot, one diagonal lifting as the other is set down.
// Passage: the same diagonals, travelling, with suspension (not in the loop; see `passage`).
// Jump:    from the gallop, off both hind legs, forelegs folded, and back into the gallop.
//
// Output: cage keyframes per clip, consumed by the landmark builder and by the site.
import { frames as G, N, triangles } from '../landmarks/glb.mjs';
import { rings } from '../landmarks/rings.mjs';
import { rigidFit, mulv } from '../landmarks/rigid.mjs';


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
/** How much higher than the model's own the neck is carried, in degrees at the withers. */
const NECK_RAISE = 5;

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
const POLL = nearest([0, 176, 103]), DOCK = nearest([0, 134, -90]), WITHERS = nearest([0, 150, 28]);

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
/** The whole mesh of gallop keyframe `f`, carried onto a trunk (the base, unless given) by the rigid motion of `part`. */
function transplant(part, f, trunk = base) {
  const source = gallop(f), ids = PARTS[part];
  const fit = rigidFit(ids.map(i => get(source, i)), ids.map(i => get(trunk, i)));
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
  for (let i = 4; i >= 1; i--) {
    const a = sub(cA[i], cA[i + 1]), b = sub(cB[i], cB[i + 1]);
    c[i] = add(c[i + 1], slerp(unit(a), unit(b), s), len(a) + (len(b) - len(a)) * s);
  }
  // the hoof capsule (sole and coronet rings) is one rigid piece: a single turn for both
  const capsule = [...r.bottom, ...r.coronet];
  const hoofTurn = partial(rigidFit(capsule.map(v => get(A, v)), capsule.map(v => get(B, v))).R, s);
  c[0] = add(c[1], mulv(hoofTurn, sub(cA[0], cA[1])));
  ORDER.forEach((name, i) => {
    const ids = r[name];
    const turn = i < 2 ? hoofTurn : partial(rigidFit(ids.map(v => get(A, v)), ids.map(v => get(B, v))).R, s);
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
/**
 * A gallop is not symmetrical, so a right leg sometimes has to do what the left one does.
 * Takes the twin's motion from its pose A to its pose B, mirrors it, and applies it to this
 * leg's `own` pose (the counterpart of A). Rings are written into `out`.
 */
function borrow(leg, twin, A, B, own, out) {
  const from = rings[twin], to = rings[leg];
  const cA = ORDER.map(n => centroid(A, from[n])), cB = ORDER.map(n => centroid(B, from[n])), cO = ORDER.map(n => centroid(own, to[n]));
  const flip = v => [-v[0], v[1], v[2]], flipR = R => [R[0], -R[1], -R[2], -R[3], R[4], R[5], -R[6], R[7], R[8]];
  const c = [];
  c[5] = add(cO[5], flip(sub(cB[5], cA[5])));
  for (let i = 4; i >= 1; i--) {
    const a = unit(sub(cA[i], cA[i + 1])), b = unit(sub(cB[i], cB[i + 1]));
    const angle = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
    const swing = angle < 1e-5 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : flipR(rotation(unit(cross(a, b)), angle));
    c[i] = add(c[i + 1], mulv(swing, sub(cO[i], cO[i + 1])));
  }
  const capsule = [...from.bottom, ...from.coronet];
  const hoofTurn = flipR(rigidFit(capsule.map(v => get(A, v)), capsule.map(v => get(B, v))).R);
  c[0] = add(c[1], mulv(hoofTurn, sub(cO[0], cO[1])));
  ORDER.forEach((name, i) => {
    const turn = i < 2 ? hoofTurn : flipR(rigidFit(from[name].map(v => get(A, v)), from[name].map(v => get(B, v))).R);
    for (const v of to[name]) put(out, v, add(c[i], mulv(turn, sub(get(own, v), cO[i]))));
  });
  return out;
}
// give the right legs the left legs' lift, starting from their own standing pose
for (const [leg, spec] of Object.entries(LEGS)) {
  if (spec.like) borrow(leg, spec.like, sources[spec.like].stance, sources[spec.like].lift, sources[leg].stance, sources[leg].lift);
}

const legs = Object.keys(LEGS);
const eachLeg = fn => Object.fromEntries(legs.map(leg => [leg, fn(leg)]));

/** One pose from a trunk (the base, unless given) and a whole mesh per leg, of which only that leg's share is used. */
function combine(posed, trunk = base) {
  const out = Float32Array.from(trunk);
  const weight = new Float32Array(N), offset = new Float32Array(N * 3);
  for (const leg of legs) {
    const P = posed[leg];
    for (let i = 0; i < N; i++) {
      const w = follow[leg][i];
      if (w <= 0) continue;
      weight[i] += w;
      for (let k = 0; k < 3; k++) offset[i * 3 + k] += w * (P[i * 3 + k] - trunk[i * 3 + k]);
    }
  }
  for (let i = 0; i < N; i++) { const k = 1 / Math.max(1, weight[i]); for (let c = 0; c < 3; c++) out[i * 3 + c] += offset[i * 3 + c] * k; }
  for (const [i, leg] of ringOf) put(out, i, get(posed[leg], i));
  return out;
}

/** A leg lifted `s` (0..1) of the way to `share` of its lifted pose, the knee brought forward by `reach` degrees. */
function raised(leg, s, share, reach) {
  const P = blendLimb(leg, sources[leg].stance, sources[leg].lift, s * share);
  if (reach && s > 0) {
    // swing everything below the elbow forward, so the hoof hangs under the raised knee
    const r = rings[leg], pivot = centroid(P, r.top), angle = -reach * DEG * s;
    for (const name of ORDER.slice(0, 5)) for (const i of r[name]) put(P, i, pitch(get(P, i), pivot, angle));
  }
  return P;
}

// stand the horse level on its four planted hooves
const standing = combine(eachLeg(leg => sources[leg].stance));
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
/** How much of each lifted pose raises the toe to the wanted clearance. */
function shares(clearance, reach) {
  return eachLeg(leg => {
    const height = share => {
      const P = grounded(combine({ ...eachLeg(l => sources[l].stance), [leg]: raised(leg, 1, share, reach(leg)) }));
      return Math.min(...rings[leg].bottom.map(i => P[i * 3 + 1]));
    };
    let lo = 0, hi = 1.6; // past 1 the lifted pose is extrapolated: the same joints, flexed a little further
    for (let n = 0; n < 20; n++) { const mid = (lo + hi) / 2; if (height(mid) < clearance(leg)) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  });
}
const isFore = leg => LEGS[leg].part === 'thorax';

// how much of the body's spring reaches each vertex: none at the hoof, all of it above the elbow and stifle
const spring = new Float32Array(N).fill(1);
const SPRING = { bottom: 0, coronet: 0, fetlock: 0.2, lo: 0.55, hi: 0.65, top: 1 };
for (const r of Object.values(rings)) for (const name of ORDER) for (const i of r[name]) spring[i] = SPRING[name];
// the neck is carried from the withers up, the poll flexes over its top third, the tail hangs from its dock
const carry = Float32Array.from({ length: N }, (_, i) => (HEAD.includes(i) ? 1 : REST[i * 3 + 1] > 110 && !ringOf.has(i) ? smooth(REST[i * 3 + 2], 44, 84) : 0));
const flex = Float32Array.from({ length: N }, (_, i) => (HEAD.includes(i) ? 1 : REST[i * 3 + 1] > 110 && !ringOf.has(i) ? smooth(REST[i * 3 + 2], 62, 100) * 0.85 : 0));
const along = Float32Array.from({ length: N }, (_, i) => (TAIL.includes(i) ? Math.min(1, Math.max(0, (-88 - REST[i * 3 + 2]) / 82)) : -1));

// ── the last touches, shared by every movement ───────────────────────────
// Zonik Plus is a leggier, narrower type than the model: a little longer, taller and slimmer.
const BUILD = { x: 0.9, y: 1.03, z: 1.04 };
/** Carry the neck a little higher, flex the poll, hang the tail, and apply the build. */
function finish(P, phase, tailAngle, tailSwing) {
  const beat = Math.sin(4 * Math.PI * phase);
  const poll = get(P, POLL), dock = get(P, DOCK), withers = get(P, WITHERS);
  for (let i = 0; i < N; i++) {
    let p = get(P, i);
    if (carry[i] > 0) p = pitch(p, withers, -NECK_RAISE * DEG * carry[i]);
    if (flex[i] > 0) p = pitch(p, pitch(poll, withers, -NECK_RAISE * DEG), (POLL_FLEXION + 1.2 * beat) * DEG * flex[i]);
    if (along[i] >= 0) p = pitch(p, dock, -(tailAngle + tailSwing * Math.sin(4 * Math.PI * phase - 2.4 * along[i])) * DEG * smooth(along[i], 0, 0.5));
    put(P, i, [p[0] * BUILD.x, (p[1] + 0.6) * BUILD.y, p[2] * BUILD.z]);
  }
  return P;
}

// ── piaffe ───────────────────────────────────────────────────────────────
const PIAFFE = { keyframes: 16, period: 1.16, reach: leg => (isFore(leg) ? 10 : 0), clearance: leg => (isFore(leg) ? 19 : 9) };
const piaffeShare = shares(PIAFFE.clearance, PIAFFE.reach);

export function piaffe(phase) {
  // diagonal pairs alternate, with a breath of double support between them
  const up = pair => { const u = (((phase - pair * 0.5 + 1) % 1) / 0.5 - 0.05) / 0.9; return u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 : 0; };
  const P = grounded(combine(eachLeg(leg => raised(leg, up(LEGS[leg].pair), piaffeShare[leg], PIAFFE.reach(leg)))));
  for (let i = 0; i < N; i++) P[i * 3 + 1] += (1.1 * Math.cos(4 * Math.PI * phase) - 1.1) * spring[i];
  return finish(P, phase, 62, 5);
}

// ── passage ──────────────────────────────────────────────────────────────
const PASSAGE = {
  keyframes: 24,
  period: 1.12,
  stance: 0.38,   // share of the cycle each diagonal spends on the ground; the rest of each half is suspension
  stride: 50,     // how far a planted hoof travels under the body
  spring: 5.5,    // the body's rise and fall about its standing height, twice a stride
  reach: leg => (isFore(leg) ? 22 : 0),
  clearance: leg => (isFore(leg) ? 40 : 18),
};
// the keyframes each leg passes through with its hoof on or near the ground, front to back
const TRACK = { LF: [2, 3, 4, 5, 6], RF: [14, 15, 16, 17], LH: [11, 12, 13, 14, 15, 16], RH: [8, 9, 10, 11, 12] };
const tracks = eachLeg(leg => TRACK[leg].map(f => transplant(LEGS[leg].part, f)));
const hoofZ = (leg, P) => centroid(P, rings[leg].bottom)[2];
/** The leg planted with its hoof at `z` along the body. */
function planted(leg, z) {
  const T = tracks[leg];
  for (let k = 0; k < T.length - 1; k++) {
    if ((hoofZ(leg, T[k]) - z) * (hoofZ(leg, T[k + 1]) - z) > 0) continue;
    let lo = 0, hi = 1;
    for (let n = 0; n < 22; n++) { const mid = (lo + hi) / 2; if (hoofZ(leg, blendLimb(leg, T[k], T[k + 1], mid)) > z) lo = mid; else hi = mid; }
    return blendLimb(leg, T[k], T[k + 1], (lo + hi) / 2);
  }
  throw new Error(`${leg} cannot stand at ${z.toFixed(0)}`);
}
const passageShare = shares(PASSAGE.clearance, PASSAGE.reach);
const share = new Float32Array(N); // how far down its limb each ring vertex sits, 0 at the top ring … 1 at the hoof
for (const r of Object.values(rings)) {
  const c = ORDER.map(n => centroid(standing, r[n]));
  let total = 0; const at = [0];
  for (let i = 4; i >= 0; i--) { total += len(sub(c[i], c[i + 1])); at[5 - i] = total; }
  ORDER.forEach((name, i) => { for (const v of r[name]) share[v] = at[5 - i] / total; });
}
const afterLevel = (leg, P) => Math.min(...rings[leg].bottom.map(i => pitch(get(P, i), [0, 0, 0], LEVEL)[1]));
const strides = eachLeg(leg => {
  const neutral = hoofZ(leg, sources[leg].stance);
  const land = planted(leg, neutral + 0.55 * PASSAGE.stride), off = planted(leg, neutral - 0.45 * PASSAGE.stride);
  const high = raised(leg, 1, passageShare[leg], PASSAGE.reach(leg));
  return { neutral, land, off, high, hang: blendLimb(leg, high, land, 0.1), settleLand: GROUND - afterLevel(leg, land), settleOff: GROUND - afterLevel(leg, off) };
});

export function passage(phase) {
  const ST = PASSAGE.stance;
  const state = eachLeg(leg => {
    const t = (((phase - LEGS[leg].pair * 0.5) % 1) + 1) % 1, k = strides[leg];
    if (t < ST) {
      const P = planted(leg, k.neutral + (0.55 - t / ST) * PASSAGE.stride);
      return { P, air: 0, settle: GROUND - afterLevel(leg, P) };
    }
    // lift and fold, hold the raised leg for a beat, then reach forward and set it down
    const u = (t - ST) / (1 - ST);
    const P = u < 0.34 ? blendLimb(leg, k.off, k.high, smooth(u, 0, 0.34))
      : u < 0.6 ? blendLimb(leg, k.high, k.hang, (u - 0.34) / 0.26)
      : blendLimb(leg, k.hang, k.land, smooth(u, 0.6, 1));
    // a hoof leaves the ground, and meets it again, with the leg; in between it rides with the body
    return { P, air: smooth(u, 0, 0.12) * (1 - smooth(u, 0.88, 1)), settle: k.settleOff + (k.settleLand - k.settleOff) * u };
  });
  const P = level(combine(eachLeg(leg => state[leg].P)));
  // The body sinks into each landing and is sprung up off it: lowest early in the stance, highest
  // in the suspension that follows. The planted legs give and stretch to allow it.
  const h = ((phase % 0.5) + 0.5) % 0.5;
  const bob = -PASSAGE.spring * Math.cos((2 * Math.PI * (h - 0.45 * ST)) / 0.5);
  for (let i = 0; i < N; i++) {
    const leg = ringOf.get(i);
    P[i * 3 + 1] += -GROUND + (leg ? state[leg].settle * share[i] + bob * (spring[i] + (1 - spring[i]) * state[leg].air) : bob);
  }
  return finish(P, phase, 40, 9);
}

// ── jump ─────────────────────────────────────────────────────────────────
// Leaves the gallop at keyframe 12 (both hind legs under the body, forelegs already in the
// air) and rejoins it at keyframe 6 of the next stride (forelegs down, hind legs coming
// through). In between, each leg follows its own script of gallop poses: time (0..1 of the
// jump) → keyframe, or 'tuck' for the tightest fold of the forelegs.
const JUMP = {
  keyframes: 32,
  takeoff: 0.16,   // until here the hind hooves are on the ground and the forehand rises
  landing: 0.86,   // from here the fore hooves are down and the hindquarters follow
  height: 112,     // how high the flight carries the horse at its apex
  rear: 26,        // degrees the forehand rises at take-off
  dive: 20,        // degrees it points down at landing
  trunk: [[0, 12], [0.5, 8], [1, 6]],
  LF: [[0, 12], [0.22, 'tuck'], [0.6, 'tuck'], [0.76, 13], [0.82, 14.5], [0.87, 16.6], [0.9, 17.6], [0.94, 18.6], [1, 21]],
  RF: [[0, 12], [0.22, 'tuck'], [0.58, 'tuck'], [0.7, 12], [0.79, 14], [0.84, 15], [0.89, 16.5], [0.94, 18.5], [1, 21]],
  LH: [[0, 12], [0.1, 14], [0.17, 15.5], [0.32, 17.5], [0.58, 8.5], [0.84, 8.5], [1, 6]],
  RH: [[0, 12], [0.13, 13.5], [0.3, 15.5], [0.56, 7], [0.84, 7], [1, 6]],
};
const script = (keys, t) => { let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++; return [keys[i][1], keys[i + 1][1], smooth(t, keys[i][0], keys[i + 1][0])]; };

export function jump(t) {
  // the trunk drifts from the take-off keyframe, through the rounded back of the gathered one, to the landing keyframe
  const [f0, f1, k] = script(JUMP.trunk, t);
  const A = gallop(f0), B = gallop(f1), trunk = A.map((v, i) => v + (B[i] - v) * k);
  const pose = (leg, key) => {
    const part = LEGS[leg].part;
    if (key !== 'tuck') return transplant(part, key, trunk);
    // folded as tight as the leading foreleg ever folds in the gallop; the other foreleg borrows it
    if (leg === 'LF') return transplant(part, 10, trunk);
    return borrow(leg, 'LF', transplant(part, 3, trunk), transplant(part, 10, trunk), transplant(part, 0, trunk), transplant(part, 6, trunk));
  };
  const P = combine(eachLeg(leg => { const [a, b, s] = script(JUMP[leg], t); return blendLimb(leg, pose(leg, a), pose(leg, b), s); }), trunk);

  // the arc: rear off the hind hooves, fly, come down onto the fore hooves
  const flight = Math.min(1, Math.max(0, (t - JUMP.takeoff) / (JUMP.landing - JUMP.takeoff)));
  const rise = t < JUMP.takeoff ? JUMP.rear * smooth(t, 0, JUMP.takeoff)
    : t > JUMP.landing ? -JUMP.dive * (1 - smooth(t, JUMP.landing, 1))
    : JUMP.rear - (JUMP.rear + JUMP.dive) * smooth(flight, 0, 1);
  const pivot = [0, 0, -85 + 160 * smooth(flight, 0, 1)]; // from under the hind hooves to under the fore hooves
  const height = JUMP.height * 4 * flight * (1 - flight);
  for (let i = 0; i < N; i++) {
    const p = pitch(get(P, i), pivot, -rise * DEG);
    put(P, i, [p[0] * BUILD.x, (p[1] + height) * BUILD.y, p[2] * BUILD.z]);
  }
  return P;
}

const sample = (fn, count, last = count) => Array.from({ length: count }, (_, k) => fn(k / last));
/** The clips the hero's loop is cut from. `gallop` is the model's own, given the same build as the rest. */
export const clips = {
  piaffe: () => sample(piaffe, PIAFFE.keyframes),
  gallop: () => G.map(f => f.map((v, i) => v * [BUILD.x, BUILD.y, BUILD.z][i % 3])),
  jump: () => sample(jump, JUMP.keyframes, JUMP.keyframes - 1),
};
export const facts = {
  slim: BUILD.x,
  piaffe: { period: PIAFFE.period },
  gallop: { travel: 395 * BUILD.z },
  jump: { takeoff: JUMP.takeoff, landing: JUMP.landing },
};

if (process.argv[1] === import.meta.filename) {
  const { sideView } = await import('./view.mjs');
  const which = process.argv[2] || 'jump', fn = { piaffe, passage, jump }[which];
  const shown = (process.argv[3] || '0,0.16,0.3,0.5,0.7,0.86,0.93,1').split(',').map(Number);
  console.log(JSON.stringify(sideView(shown.map(p => ({ label: which + ' ' + p, position: fn(p) })), '/tmp/gait.html', 4, 1.0)));
}
