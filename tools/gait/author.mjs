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
// A show jump, as a horse does it:
//   take-off  both hind legs plant under the body and extend to their full length while the
//             forehand rises steeply and the forelegs fold up tight;
//   flight    forelegs folded; the hind legs, left trailing, flex up behind and are then
//             thrown out backwards so the hindquarters clear the rail;
//   descent   the forelegs unfold and reach straight for the ground;
//   landing   forelegs first, one a moment before the other; the hind legs swing under and
//             come down close to where the forelegs landed, and the horse is cantering again.
// It leaves the gallop at keyframe 12 (hind legs under the body, forelegs already up) and
// rejoins it at keyframe 13 of the next stride. Each leg follows its own script: moment
// (0..1 of the jump) → a gallop keyframe, or one of the poses named in `pose` below.
const JUMP = {
  keyframes: 44,
  seconds: 1.224,
  takeoff: 0.147,  // the hind hooves leave the ground
  landing: 0.79,   // the fore hooves meet it
  settled: 0.93,   // the hind hooves are down too
  height: 52,      // what the flight adds at its apex to the height the take-off has already won
  rear: 38,        // degrees the body points up at take-off
  dive: 30,        // degrees it points down at landing
  pace: 395 / 0.74, // ground speed, model units per second (the same canter as the strides around it)
  trunk: [[0, 12], [0.45, 8], [0.8, 17], [1, 28]],
  LF: [[0, 12], [0.16, 'tuck'], [0.56, 'tuck'], [0.7, 14.6], [0.77, 16.4], [0.8, 17.6], [0.82, 18], [0.9, 20.4], [0.95, 23.5], [1, 28]],
  RF: [[0, 12], [0.16, 'tuck'], [0.54, 'tuck'], [0.68, 12], [0.75, 14], [0.776, 15], [0.86, 17], [0.93, 20.5], [1, 28]],
  LH: [[0, 12], [0.147, 'push'], [0.26, 'push'], [0.37, 'fold'], [0.45, 'fold'], [0.55, 'kick'], [0.63, 'kick'], [0.77, 8.5], [0.9, 11.2], [0.925, 11.4], [1, 13]],
  RH: [[0, 12], [0.147, 'push'], [0.26, 'push'], [0.37, 'fold'], [0.45, 'fold'], [0.55, 'kick'], [0.63, 'kick'], [0.77, 7], [0.84, 9.2], [0.86, 9.5], [1, 13]],
};
/** How far past the gallop's own reach the hind legs are thrown back in the push, in degrees at the hip. */
const PUSH = 30;
/** The folded foreleg: how far past the gallop's lifted pose it is carried, where the forearm points (degrees above level, as seen from the ground, whatever the body is doing), and how far the elbow is drawn back. */
const TUCK = { fold: 1.5, forearm: -4, back: 8 };
/** The flexed hind legs over the fence: the gallop keyframe whose hock is bent to a right angle, swung back about the hip (degrees) until the gaskin lies level and the cannon hangs plumb. */
const FOLD = { LH: { from: 7, swing: 40 }, RH: { from: 4.2, swing: 42 } };
const script = (keys, t) => { let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++; return [keys[i][1], keys[i + 1][1], smooth(t, keys[i][0], keys[i + 1][0])]; };
const side = leg => (leg[0] === 'L' ? 1 : -1);
/** Nose-up angle through the jump. */
const attitude = t => (t < JUMP.takeoff ? JUMP.rear * smooth(t, 0, JUMP.takeoff)
  : t < JUMP.landing ? JUMP.rear - (JUMP.rear + JUMP.dive) * smooth(t, JUMP.takeoff, JUMP.landing)
  : -JUMP.dive * (1 - smooth(t, JUMP.landing, JUMP.settled)));
/** Turn a whole mesh about a transverse axis through `pivot`: positive swings what hangs below it backwards. */
const swing = (P, pivot, degrees) => { for (let i = 0; i < N; i++) put(P, i, pitch(get(P, i), pivot, degrees * DEG)); return P; };

/** The jump before it is thrown into the air: trunk and legs, in the gallop's own frame. */
function gathered(t) {
  // the trunk drifts from the take-off keyframe through the rounded back of the gathered one to the landing keyframes
  const [f0, f1, k] = script(JUMP.trunk, t);
  const A = gallop(f0), B = gallop(f1), trunk = A.map((v, i) => v + (B[i] - v) * k);
  const hip = leg => rigidFit(PARTS.croup.map(i => get(REST, i)), PARTS.croup.map(i => get(trunk, i)))([13 * side(leg), 117, -65]);
  const pose = (leg, key) => {
    const part = LEGS[leg].part, at = f => transplant(part, f, trunk);
    if (typeof key === 'number') return at(key);
    if (key === 'tuck') {
      // Folded tighter than the gallop ever folds it: the leading foreleg's lifted pose carried further, the cannon
      // folded back under the forearm. Only the limb itself is carried further; the shoulder keeps the shape it has
      // in the gallop, or the forearm seems to grow out of the middle of the chest. The forearm is then laid level
      // with the ground, not with the body: as the horse rears the knees stay down, clear of the head.
      const lead = LEGS.LF.part, lifted = transplant(lead, 12, trunk);
      const folded = blendLimb('LF', transplant(lead, 3, trunk), lifted, TUCK.fold);
      for (let i = 0; i < N; i++) if (!ringOf.has(i)) put(folded, i, get(lifted, i));
      const elbow = centroid(folded, rings.LF.top), knee = centroid(folded, rings.LF.hi);
      const drop = Math.atan2(knee[1] - elbow[1], knee[2] - elbow[2]) / DEG + attitude(t) - TUCK.forearm;
      for (const n of ORDER.slice(0, 5)) for (const i of rings.LF[n]) put(folded, i, pitch(get(folded, i), elbow, drop * DEG));
      // the shoulder closes as the leg folds: the elbow, and the limb with it, is drawn back under the chest
      for (const n of ORDER) for (const i of rings.LF[n]) folded[i * 3 + 2] -= TUCK.back;
      return leg === 'LF' ? folded : borrow('RF', 'LF', transplant(lead, 3, trunk), folded, at(0), at(6));
    }
    // hind legs behind the horse: flexed up under the tail, or thrown straight out
    // at full stretch behind the hip, in line with the rearing body: the push that sends the horse up
    if (key === 'push') return swing(at(leg === 'LH' ? 17 : 15.5), hip(leg), PUSH);
    // the gaskin level behind the stifle, the cannon hanging from the hock
    if (key === 'fold') return swing(at(FOLD[leg].from), hip(leg), FOLD[leg].swing);
    if (key === 'kick') return swing(at(leg === 'LH' ? 17.5 : 15.6), hip(leg), 16);
    throw new Error(`unknown pose ${key}`);
  };
  return combine(eachLeg(leg => { const [a, b, s] = script(JUMP[leg], t); return blendLimb(leg, pose(leg, a), pose(leg, b), s); }), trunk);
}

// The bascule. Over a fence the horse stretches its neck out until poll, crest, withers, back and
// croup lie on one line, and lets its face hang just in front of the vertical. The model's neck is
// carried high and arched. It is straightened the way a bent rod is: every vertex of the neck is
// described by how far along the neck's own curved axis it sits and how far off that axis, and is
// then laid out at the same distances along a straight axis. That axis starts at the neck's root,
// deep between the shoulders, and runs forward parallel to the back: so as the neck comes down it
// swings about its root and the head travels forward. Length and thickness are kept.
const CROUP = nearest([0, 139, -84]), CREST = nearest([0, 167, 55]), MUZZLE = nearest([0, 122, 126]);
const NECK = {
  axis: [[127, 40], [147, 63], [158, 99]], // the neck's axis in the model's own pose, as a curve through (height, length) points
  root: [116, 55], // where the neck is rooted in the chest: the junction of the last cervical and first thoracic vertebrae
  face: -86, // the face over the fence, as seen from the ground: hanging just in front of the vertical
};
const neckAxis = (() => {
  const [a, b, c] = NECK.axis, at = t => [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * b[0] + t * t * c[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * b[1] + t * t * c[1]];
  const samples = Array.from({ length: 65 }, (_, k) => at(k / 64)), along = [0];
  for (let k = 1; k < samples.length; k++) along.push(along[k - 1] + Math.hypot(samples[k][0] - samples[k - 1][0], samples[k][1] - samples[k - 1][1]));
  /** Where a point (height, length) sits: distance along the axis (running on past its end, for the head) and height off it. */
  return (y, z) => {
    let best = 0, d = Infinity;
    for (let k = 0; k < samples.length; k++) { const e = Math.hypot(samples[k][0] - y, samples[k][1] - z); if (e < d) { d = e; best = k; } }
    const k = Math.min(samples.length - 2, Math.max(1, best)), p = samples[k], q = samples[k + 1], o = samples[k - 1];
    const t = unit([0, q[0] - o[0], q[1] - o[1]]), r = [0, y - p[0], z - p[1]];
    return { s: along[k] + r[1] * t[1] + r[2] * t[2], n: r[1] * t[2] - r[2] * t[1] };
  };
})();
const isNeck = i => HEAD.includes(i) || (REST[i * 3 + 1] > 106 && !ringOf.has(i) && REST[i * 3 + 2] > 28);
const neckPlace = Array.from({ length: N }, (_, i) => (isNeck(i) ? neckAxis(REST[i * 3 + 1], REST[i * 3 + 2]) : null));
const NECK_FROM = neckPlace[WITHERS].s, NECK_ROOT = neckAxis(NECK.root[0], NECK.root[1]);
/** Lay the neck of pose P out straight, in line with its back. `amount` 0..1; `atPoll` degrees (+ brings the nose in). */
function straighten(P, amount, atPoll, tilt = NECK_SET.tilt) {
  const croup = get(P, CROUP), withers = get(P, WITHERS);
  // The neck is a cone standing on the chest: deep where it leaves the trunk, slender at the poll. For its top to
  // lie along the line of the back, its axis has to climb towards the poll: `tilt` degrees above that line.
  const forward = unit(pitch(sub(withers, croup), [0, 0, 0], -tilt * DEG)), up = [0, forward[2], -forward[1]];
  // It turns about its root, the junction of the neck and chest vertebrae deep between the shoulders, which goes
  // where the ribcage goes. Lowering the neck from there carries the head forward: the neck reaches, it does not withdraw.
  const root = rigidFit(PARTS.thorax.map(i => get(REST, i)), PARTS.thorax.map(i => get(P, i)))([0, NECK.root[0], NECK.root[1]]);
  const start = add(add(root, forward, -NECK_ROOT.s), up, -NECK_ROOT.n);
  const out = Float32Array.from(P);
  for (let i = 0; i < N; i++) {
    const place = neckPlace[i];
    if (!place) continue;
    const target = add(add(start, forward, place.s), up, place.n);
    const k = amount * (HEAD.includes(i) ? 1 : smooth(place.s - NECK_FROM, -4, 30)); // eased in from the base, so withers, shoulders and chest stay put
    put(out, i, [P[i * 3], P[i * 3 + 1] + (target[1] - P[i * 3 + 1]) * k, P[i * 3 + 2] + (target[2] - P[i * 3 + 2]) * k]);
  }
  const poll = get(out, POLL);
  for (let i = 0; i < N; i++) if (flex[i] > 0) put(out, i, pitch(get(out, i), poll, atPoll * DEG * amount * flex[i]));
  return out;
}
/** Solved at the top of the jump: the tilt that lays the top of the neck along the line of the back (the poll just under it, the crest just over). */
const NECK_SET = { tilt: 0 };
{
  const top = gathered(0.45);
  const above = (P, i) => { const c = get(P, CROUP), d = unit(sub(get(P, WITHERS), c)), p = sub(get(P, i), c); return p[1] * d[2] - p[2] * d[1]; };
  let lo = -5, hi = 50;
  for (let n = 0; n < 30; n++) { const mid = (lo + hi) / 2; if ((above(straighten(top, 1, 0, mid), POLL) + 5) * (above(straighten(top, 1, 0, lo), POLL) + 5) > 0) lo = mid; else hi = mid; }
  NECK_SET.tilt = (lo + hi) / 2;
}
/** The jump before it is thrown into the air, neck stretched: growing through the ascent, given back before landing. */
function stretched(t) {
  // in line with the back from the moment the horse leaves the ground until its forefeet are down again
  const amount = smooth(t, 0.0, 0.16) * (1 - smooth(t, 0.8, 0.97));
  if (amount <= 0) return gathered(t);
  // the face is hung by the ground, not by the body: however steeply the horse is climbing, it stays near the vertical
  const P = straighten(gathered(t), amount, 0), o = get(P, POLL), m = get(P, MUZZLE);
  let off = Math.atan2(m[1] - o[1], m[2] - o[2]) / DEG + attitude(t) - NECK.face;
  while (off > 180) off -= 360; while (off < -180) off += 360;
  for (let i = 0; i < N; i++) if (flex[i] > 0) put(P, i, pitch(get(P, i), o, off * DEG * amount * flex[i]));
  return P;
}
const turn = (p, degrees) => pitch(p, [0, 0, 0], -degrees * DEG); // nose up by `degrees`, about the origin
const hooves = (P, pair) => { const c = [0, 0, 0]; for (const leg of pair) { const b = centroid(P, rings[leg].bottom); for (let k = 0; k < 3; k++) c[k] += b[k] / 2; } return c; };
const HIND = ['LH', 'RH'], FORE = ['LF', 'RF'];
// Where the body has to be for its feet to be where the ground is. At take-off the hind hooves
// stay planted (the ground carrying them back at its own pace) while the body rears over them;
// at landing the same holds for the fore hooves. In between the body is simply in flight.
const slide = (t, since) => [0, 0, -JUMP.pace * JUMP.seconds * (t - since)];
const start = hooves(stretched(0), HIND);
const overHind = (t, P) => sub(add(start, slide(t, 0)), turn(hooves(P, HIND), attitude(t)));
const liftOff = overHind(JUMP.takeoff, stretched(JUMP.takeoff));
const touch = (() => { const h = turn(hooves(stretched(JUMP.landing), FORE), attitude(JUMP.landing)); return [h[0], start[1], h[2]]; })(); // straight under where the fore hooves are, on the ground
const overFore = (t, P) => sub(add(touch, slide(t, JUMP.landing)), turn(hooves(P, FORE), attitude(t)));
const touchDown = overFore(JUMP.landing, stretched(JUMP.landing));

export function jump(t) {
  const P = stretched(t), angle = attitude(t);
  let shift;
  if (t <= JUMP.takeoff) shift = overHind(t, P);
  else if (t < JUMP.landing) {
    const s = (t - JUMP.takeoff) / (JUMP.landing - JUMP.takeoff);
    shift = add(mix(liftOff, touchDown, s), [0, JUMP.height * 4 * s * (1 - s), 0]);
  } else {
    // the fore hooves carry the landing; as the hind legs take over, the horse is simply galloping again
    const w = 1 - smooth(t, JUMP.settled - 0.04, 1);
    shift = overFore(t, P).map(v => v * w);
  }
  for (let i = 0; i < N; i++) {
    const p = add(turn(get(P, i), angle), shift);
    put(P, i, [p[0] * BUILD.x, p[1] * BUILD.y, p[2] * BUILD.z]);
  }
  return P;
}

const sample = (fn, count, last = count) => Array.from({ length: count }, (_, k) => fn(k / last));
/** The clips the hero's loop is cut from. `gallop` is the model's own, given the same build as the rest. */
export const clips = {
  passage: () => sample(passage, PASSAGE.keyframes),
  gallop: () => G.map(f => f.map((v, i) => v * [BUILD.x, BUILD.y, BUILD.z][i % 3])),
  jump: () => sample(jump, JUMP.keyframes, JUMP.keyframes - 1),
};
export const facts = {
  slim: BUILD.x,
  passage: { period: PASSAGE.period, travel: PASSAGE.stride * BUILD.z / PASSAGE.stance },
  gallop: { travel: 395 * BUILD.z },
  // `over`: the moment the fence is under the middle of the horse, placed so fore and hind hooves clear it alike
  jump: { seconds: JUMP.seconds, takeoff: JUMP.takeoff, landing: JUMP.landing, over: 0.41, from: 12, to: 13 },
};

/** Angles (degrees; 0 forward, 90 up, -90 down, ±180 back) of the lines a jumping horse is judged by. */
export function lines(P) {
  const dir = (a, b) => Math.round(Math.atan2(b[1] - a[1], b[2] - a[2]) / DEG);
  const c = (leg, n) => centroid(P, rings[leg][n]);
  const croup = get(P, nearest([0, 139, -84])), withers = get(P, WITHERS), poll = get(P, POLL), muzzle = get(P, nearest([0, 122, 126]));
  const line = unit(sub(withers, croup)), over = i => { const p = sub(get(P, i), croup); return Math.round(p[1] * line[2] - p[2] * line[1]); };
  const out = { back: dir(croup, withers), neck: dir(withers, poll), head: dir(poll, muzzle), crestAboveLine: over(CREST), pollAboveLine: over(POLL), kneeToMuzzle: Math.round(len(sub(muzzle, centroid(P, rings.LF.hi)))), kneeBelowMuzzle: Math.round(muzzle[1] - centroid(P, rings.LF.hi)[1]) };
  for (const leg of legs) out[leg] = `${dir(c(leg, 'top'), c(leg, 'hi'))}/${dir(c(leg, 'lo'), c(leg, 'fetlock'))}`;
  return out;
}

if (process.argv[1] === import.meta.filename) {
  if (process.argv[2] === 'neck') {
    const show = (label, P) => console.log(label, Object.entries({ CROUP, WITHERS, CREST, POLL, MUZZLE }).map(([n, i]) => `${n} ${get(P, i).slice(1).map(v => v.toFixed(0)).join('/')}`).join('  '));
    show('rest   ', REST); show('before ', gathered(0.45)); show('after  ', stretched(0.45)); console.log('neck set', JSON.stringify(NECK_SET));
    process.exit(0);
  }
  if (process.argv[2] === 'lines') {
    for (const t of (process.argv[3] || '0.147,0.3,0.4,0.47,0.55,0.62').split(',').map(Number)) console.log(t, JSON.stringify(lines(jump(t))));
    process.exit(0);
  }
  const { sideView } = await import('./view.mjs');
  const which = process.argv[2] || 'jump', fn = { piaffe, passage, jump }[which];
  const shown = (process.argv[3] || '0,0.08,0.147,0.25,0.4,0.5,0.62,0.72,0.79,0.86,0.93,1').split(',').map(Number);
  console.log(JSON.stringify(sideView(shown.map(p => ({ label: which + ' ' + p, position: fn(p) })), '/tmp/gait.html', 4, 0.95)));
  if (which === 'jump') console.log('lift-off shift', liftOff.map(v => v.toFixed(0)).join(','), '| touch-down shift', touchDown.map(v => v.toFixed(0)).join(','), '| lowest hoof by moment:', [0.3, 0.4, 0.47, 0.55, 0.62, 0.7].map(t => { const P = jump(t); return t + ':' + ['LF', 'LH'].map(l => { const c = centroid(P, rings[l].bottom); return `${l} ${c[1].toFixed(0)}@${c[2].toFixed(0)}`; }).join(' '); }).join(' | '));
}
