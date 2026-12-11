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
// In Horse.glb's collected gallop keyframes (G[6..13], including BASE = 12) the mid-belly sags 13–16 cm
// below the sternum-to-flank chord while the flank bunches forward. Drawing the ventral underline taut
// between sternum and groin gives an athletic sport-horse barrel across every gait and transition.
const STERNUM_V = 135, FLANK_V = 210, GROIN_V = 139;
function tautenUnderline(P, amount = 1, unbunchFlank = 0) {
  if (amount <= 0) return P;
  // During the jump, G[8]'s flank ring (z0 ≈ -51) is bunched 15 cm forward and high; relax it toward the groin→sternum line first.
  if (unbunchFlank > 0) {
    const yG = P[GROIN_V * 3 + 1], zG = P[GROIN_V * 3 + 2], yS = P[STERNUM_V * 3 + 1], zS = P[STERNUM_V * 3 + 2];
    for (let i = 0; i < N; i++) {
      if (ringOf.has(i)) continue;
      const x0 = REST[i * 3], y0 = REST[i * 3 + 1], z0 = REST[i * 3 + 2], ax = Math.abs(x0);
      if (z0 < -62 || z0 > -40 || y0 > 96 || ax > 21) continue;
      const w = unbunchFlank * (1 - smooth(Math.abs(z0 + 51), 3, 11)) * (1 - smooth(y0, 84, 96)) * (1 - smooth(ax, 14, 21));
      const u = (z0 - REST[GROIN_V * 3 + 2]) / (REST[STERNUM_V * 3 + 2] - REST[GROIN_V * 3 + 2]);
      P[i * 3 + 1] += (yG + (yS - yG) * u - 2.5 + Math.max(0, y0 - 81) - P[i * 3 + 1]) * w * 0.5;
      P[i * 3 + 2] += (zG + (zS - zG) * u - P[i * 3 + 2]) * w * 0.7;
    }
  }
  const zA = REST[FLANK_V * 3 + 2], zB = REST[STERNUM_V * 3 + 2]; // -50.5 .. +42.1
  const yFlank = P[FLANK_V * 3 + 1], zFlank = P[FLANK_V * 3 + 2];
  const yStern = P[STERNUM_V * 3 + 1], zStern = P[STERNUM_V * 3 + 2];
  for (let i = 0; i < N; i++) {
    if (ringOf.has(i)) continue;
    const x0 = REST[i * 3], y0 = REST[i * 3 + 1], z0 = REST[i * 3 + 2], ax = Math.abs(x0);
    if (z0 <= zA + 1 || z0 >= zB - 1 || y0 >= 103 || ax > 26) continue;
    const u = (z0 - zA) / (zB - zA); // 0 at flank (-50.5) → 1 at sternum (+42.1)
    const restChord = 80.8 + (81.6 - 80.8) * u - 7.8 * Math.sin(Math.PI * u);
    const lateralRise = Math.max(0, y0 - restChord);
    const chordY = yFlank + (yStern - yFlank) * u;
    const chordZ = zFlank + (zStern - zFlank) * u;
    // Gentle athletic barrel arc (~4.6 cm deepest at girth u ≈ 0.58, ~2.3 cm at mid-belly u ≈ 0.27, 0 at flank & sternum).
    const barrelDepth = 4.6 * Math.sin(Math.PI * u ** 0.85);
    const k = amount * smooth(u, 0.02, 0.16) * (1 - smooth(u, 0.84, 0.98)) * (1 - smooth(y0, 86, 102)) * (1 - smooth(ax, 18, 26));
    if (k <= 0) continue;
    P[i * 3 + 1] += (chordY - barrelDepth + lateralRise - P[i * 3 + 1]) * k;
    P[i * 3 + 2] += (chordZ - P[i * 3 + 2]) * k * 0.35;
  }
  return P;
}
/** Carry the neck a little higher, flex the poll, hang the tail, tauten the underline, and apply the build. */
function finish(P, phase, tailAngle, tailSwing) {
  tautenUnderline(P, 1);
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
  height: 38,      // what the flight adds at its apex to the height the take-off has already won
  rear: 38,        // degrees the body points up at take-off
  dive: 30,        // degrees it points down at landing
  pace: 395 / 0.74, // ground speed, model units per second (the same canter as the strides around it)
  trunk: [[0, 12], [0.45, 8], [0.8, 17], [1, 28]],
  LF: [[0, 12], [0.15, 'tuck'], [0.56, 'tuck'], [0.7, 14.6], [0.77, 16.4], [0.8, 17.6], [0.82, 18], [0.9, 20.4], [0.95, 23.5], [1, 28]],
  RF: [[0, 12], [0.15, 'tuck'], [0.54, 'tuck'], [0.68, 12], [0.75, 14], [0.776, 15], [0.86, 17], [0.93, 20.5], [1, 28]],
  LH: [[0, 12], [0.147, 'push'], [0.26, 'push'], [0.37, 'fold'], [0.45, 'fold'], [0.55, 'kick'], [0.63, 'kick'], [0.77, 8.5], [0.9, 11.2], [0.925, 11.4], [1, 13]],
  RH: [[0, 12], [0.147, 'push'], [0.26, 'push'], [0.37, 'fold'], [0.45, 'fold'], [0.55, 'kick'], [0.63, 'kick'], [0.77, 7], [0.84, 9.2], [0.86, 9.5], [1, 13]],
};
/** How far past the gallop's own reach the hind legs are thrown back in the push, in degrees at the hip. */
const PUSH = 30;
/** The folded foreleg over the fence: forearm horizontal to the ground, elbow drawn back under the closed shoulder, cannon folded tight underneath. */
const TUCK = { forearm: { LF: -2, RF: -5 }, back: { LF: -10, RF: -13 }, lift: 5, carpusDrop: 80, cannonFold: 157 };
/** The flexed hind legs over the fence: the gallop keyframe whose hock is bent to a right angle, swung back about the hip (degrees) until the gaskin lies level and the cannon hangs plumb. */
const FOLD = { LH: { from: 7, swing: 40 }, RH: { from: 4.2, swing: 42 } };
/** Ribcage vertices unaffected by neck lowering or elbow lift, used to anchor the shoulder and thoracic inlet during the jump. */
const RIBCAGE = where((x, y, z) => z > -20 && z < 45 && y >= 105 && !(z > 16 && y > 128));
const script = (keys, t) => { let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++; return [keys[i][1], keys[i + 1][1], smooth(t, keys[i][0], keys[i + 1][0])]; };
const side = leg => (leg[0] === 'L' ? 1 : -1);
/** Nose-up angle through the jump. */
const attitude = t => (t < JUMP.takeoff ? JUMP.rear * smooth(t, 0, JUMP.takeoff)
  : t < JUMP.landing ? JUMP.rear - (JUMP.rear + JUMP.dive) * smooth(t, JUMP.takeoff, JUMP.landing)
  : -JUMP.dive * (1 - smooth(t, JUMP.landing, JUMP.settled)));
/** Turn a whole mesh about a transverse axis through `pivot`: positive swings what hangs below it backwards. */
const swing = (P, pivot, degrees) => { for (let i = 0; i < N; i++) put(P, i, pitch(get(P, i), pivot, degrees * DEG)); return P; };

/** Fold a foreleg joint by joint from its clean standing pose, keeping the carpus rounded and the elbow back under the shoulder. */
function foldForeleg(leg, trunk, bodyPitchDeg) {
  const standFrame = leg === 'LF' ? 3 : 0;
  const fit = rigidFit(RIBCAGE.map(i => get(gallop(standFrame), i)), RIBCAGE.map(i => get(trunk, i)));
  const A = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) put(A, i, fit(get(gallop(standFrame), i)));
  const out = Float32Array.from(A);
  const r = rings[leg];
  const c0 = Object.fromEntries(ORDER.map(n => [n, centroid(A, r[n])]));

  const segLen = (p, q) => len(sub(q, p));
  const ang0 = (p, q) => Math.atan2(q[1] - p[1], q[2] - p[2]) / DEG;
  const a0Forearm = ang0(c0.top, c0.hi);
  const a0Carpus = ang0(c0.hi, c0.lo);
  const a0Cannon = ang0(c0.lo, c0.fetlock);
  const a0Hoof = ang0(c0.coronet, c0.bottom);

  const fA = TUCK.forearm[leg] - bodyPitchDeg;
  const carpA = fA - TUCK.carpusDrop;
  const canA = fA - TUCK.cannonFold;
  const pasA = canA - 8;
  const hoofA = pasA - 5;

  const dir = deg => [0, Math.sin(deg * DEG), Math.cos(deg * DEG)];
  const step = (from, x, deg, L) => { const d = dir(deg); return [x, from[1] + d[1] * L, from[2] + d[2] * L]; };

  const c1 = {};
  c1.top = [c0.top[0], c0.top[1] + TUCK.lift, c0.top[2] + TUCK.back[leg]];
  c1.hi = step(c1.top, c0.hi[0], fA, segLen(c0.top, c0.hi));
  c1.lo = step(c1.hi, c0.lo[0], carpA, segLen(c0.hi, c0.lo));
  c1.fetlock = step(c1.lo, c0.fetlock[0], canA, segLen(c0.lo, c0.fetlock));
  c1.coronet = step(c1.fetlock, c0.coronet[0], pasA, segLen(c0.fetlock, c0.coronet));
  c1.bottom = step(c1.coronet, c0.bottom[0], hoofA, segLen(c0.coronet, c0.bottom));

  // Miter each ring across its joint bend so the flexed knee stays blunt and round instead of flattening into a beak.
  const turnFor = {
    top: -22 * DEG,
    hi: (a0Forearm - (fA - 32)) * DEG,
    lo: (a0Carpus - (carpA - 35)) * DEG,
    fetlock: (a0Cannon - 0.5 * (canA + pasA)) * DEG,
    coronet: (a0Hoof - hoofA) * DEG,
    bottom: (a0Hoof - hoofA) * DEG,
  };
  for (const n of ORDER) {
    const rot = turnFor[n];
    for (const i of r[n]) put(out, i, add(c1[n], pitch(sub(get(A, i), c0[n]), [0, 0, 0], rot)));
  }
  return out;
}

/** The jump before it is thrown into the air: trunk and legs, in the gallop's own frame. */
function gathered(t) {
  // the trunk drifts from the take-off keyframe through the rounded back of the gathered one to the landing keyframes
  const [f0, f1, k] = script(JUMP.trunk, t);
  const A = gallop(f0), B = gallop(f1), trunk = A.map((v, i) => v + (B[i] - v) * k);
  const hip = leg => rigidFit(PARTS.croup.map(i => get(REST, i)), PARTS.croup.map(i => get(trunk, i)))([13 * side(leg), 117, -65]);
  const pose = (leg, key) => {
    const part = LEGS[leg].part, at = f => transplant(part, f, trunk);
    if (typeof key === 'number') return at(key);
    if (key === 'tuck') return foldForeleg(leg, trunk, attitude(t));
    // hind legs behind the horse: flexed up under the tail, or thrown straight out
    // at full stretch behind the hip, in line with the rearing body: the push that sends the horse up
    if (key === 'push') return swing(at(leg === 'LH' ? 17 : 15.5), hip(leg), PUSH);
    // the gaskin level behind the stifle, the cannon hanging from the hock
    if (key === 'fold') return swing(at(FOLD[leg].from), hip(leg), FOLD[leg].swing);
    if (key === 'kick') return swing(at(leg === 'LH' ? 17.5 : 15.6), hip(leg), 16);
    throw new Error(`unknown pose ${key}`);
  };
  const air = smooth(t, 0.0, 0.14) * (1 - smooth(t, 0.8, 0.96));
  return tautenUnderline(combine(eachLeg(leg => { const [a, b, s] = script(JUMP[leg], t); return blendLimb(leg, pose(leg, a), pose(leg, b), s); }), trunk), 1, air);
}

// The bascule. Over a fence the horse stretches its neck forward in 180° continuation of the true
// back (croup top → fore-back just ahead of the saddle), opening the throatlatch and hanging its
// face just in front of the vertical. Because the neck meets the trunk along an oblique plane
// (withers high and back, thoracic inlet low and forward), it is parameterized as a two-rail
// dorsal–ventral ribbon between the crest curve and the chest-to-throatlatch curve. Mapping those
// two rails onto the stretched bascule lays croup, back, withers, crest and poll onto one line
// with no kink at the withers, aligns the cervical spine with the thoracic column, and carries
// the skull well ahead of the folded knees.
const CROUP = nearest([0, 144, -55.5]), FORE_BACK = nearest([0, 141, 11.6]), CREST = nearest([0, 167, 55]), MUZZLE = nearest([0, 122, 126]);
const bez2 = (a, b, c, u) => [(1 - u) ** 2 * a[0] + 2 * u * (1 - u) * b[0] + u * u * c[0], (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * b[1] + u * u * c[1]];
const NECK = {
  dorsalRest: u => bez2([140.8, 11.6], [171.0, 56.0], [175.6, 103.2], u),
  ventralRest: u => bez2([103.0, 68.0], [120.0, 72.0], [141.0, 93.0], u),
  inlet: [0, 103.0, 68.0], // ventral base of the neck at the front of the chest
  condyle: [0, 167.0, 99.0], // atlanto-occipital pivot (~9 cm below dorsal poll)
  reach: 1.16, // stretched bascule crest length relative to collected rest arc
  tilt: 2.3, // slight dorsal rise (degrees) so the withers and crest align with croup-to-back and cover T3–T8
  arch: 2.8, // subtle convex bascule arch (cm) along mid-crest
  face: -84, // world angle of the face over the fence: just in front of the vertical
};
const dorsalArc = [0];
for (let k = 1; k <= 100; k++) {
  const p = NECK.dorsalRest((k - 1) / 100), q = NECK.dorsalRest(k / 100);
  dorsalArc.push(dorsalArc[k - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]));
}
const DORSAL_LEN = dorsalArc[100];
const crestFraction = u => {
  const uc = Math.max(0, Math.min(1, u)) * 100, k = Math.min(99, Math.floor(uc));
  const s = (dorsalArc[k] + (dorsalArc[k + 1] - dorsalArc[k]) * (uc - k)) / DORSAL_LEN;
  return u < 0 ? u : u > 1 ? 1 + (u - 1) : s;
};
const neckCoords = Array.from({ length: N }, (_, i) => {
  if (ringOf.has(i) || HEAD.includes(i)) return null;
  const y = REST[i * 3 + 1], z = REST[i * 3 + 2];
  if (y < 98 || z < 10) return null;
  let bestU = 0, bestScore = Infinity, bestTau = 0, bestOff = 0;
  for (let k = 0; k <= 240; k++) {
    const u = -0.05 + (k / 240) * 1.2;
    const v = NECK.ventralRest(u), d = NECK.dorsalRest(u);
    const dy = d[0] - v[0], dz = d[1] - v[1], L2 = dy * dy + dz * dz, L = Math.sqrt(L2);
    const ry = y - v[0], rz = z - v[1];
    const tau = (ry * dy + rz * dz) / L2;
    const off = (rz * dy - ry * dz) / L;
    const score = Math.abs(off) + (tau < 0 ? -tau * 15 : tau > 1 ? (tau - 1) * 15 : 0);
    if (score < bestScore) { bestScore = score; bestU = u; bestTau = tau; bestOff = off; }
  }
  return bestU > 0 ? { u: bestU, tau: bestTau, off: bestOff, w: smooth(bestU, 0.0, 0.14) } : null;
});

/** Lay the neck and head of pose `P` out into a stretched bascule aligned with the true back. */
function straighten(P, amount, worldAttitude = 0) {
  if (amount <= 0) return P;
  const out = Float32Array.from(P);
  const backA = get(P, CROUP), backB = get(P, FORE_BACK);
  const fwd = unit(pitch(sub(backB, backA), [0, 0, 0], -NECK.tilt * DEG));
  const up = [0, fwd[2], -fwd[1]];

  const ribFit = rigidFit(RIBCAGE.map(i => get(REST, i)), RIBCAGE.map(i => get(P, i)));
  const dStart = [0, backB[1], backB[2]];
  const vInlet = ribFit(NECK.inlet);
  const vStart = [0, vInlet[1], vInlet[2]];

  const crestReach = DORSAL_LEN * NECK.reach;
  const dEnd = add(dStart, fwd, crestReach);
  const vEnd = add(add(dEnd, up, -29.0), fwd, -12.0);
  const vMid = add(mix(vStart, vEnd, 0.46), up, -2.0);

  const dorsalAt = u => {
    const s = crestFraction(u);
    return add(add(dStart, fwd, crestReach * s), up, NECK.arch * 4 * s * (1 - s));
  };
  const ventralAt = u => bez2([vStart[1], vStart[2]], [vMid[1], vMid[2]], [vEnd[1], vEnd[2]], Math.max(0, Math.min(1.1, u)));

  // Pivot the rigid skull about the atlanto-occipital condyles so poll flexion opens the throat and rolls the poll forward.
  const aoTarget = add(add(dEnd, up, -8.6), fwd, -3.8);
  const pollRest = get(REST, POLL), muzRest = get(REST, MUZZLE);
  const restHeadDeg = Math.atan2(muzRest[1] - pollRest[1], muzRest[2] - pollRest[2]) / DEG;
  const bodyNeckDeg = Math.atan2(fwd[1], fwd[2]) / DEG;
  // Keep at least a ~71° interior throatlatch angle during steep take-off, settling to NECK.face over the fence.
  const wantedBodyHeadDeg = Math.max(bodyNeckDeg - 109, NECK.face - worldAttitude);
  const headTurn = (restHeadDeg - wantedBodyHeadDeg) * DEG;
  const headAt = i => {
    const rot = pitch(sub(get(REST, i), NECK.condyle), [0, 0, 0], headTurn);
    return [REST[i * 3], aoTarget[1] + rot[1], aoTarget[2] + rot[2]];
  };

  for (let i = 0; i < N; i++) {
    if (HEAD.includes(i)) {
      const ht = headAt(i);
      put(out, i, [P[i * 3] + (ht[0] - P[i * 3]) * amount, P[i * 3 + 1] + (ht[1] - P[i * 3 + 1]) * amount, P[i * 3 + 2] + (ht[2] - P[i * 3 + 2]) * amount]);
      continue;
    }
    const c = neckCoords[i];
    if (!c) continue;
    const d = dorsalAt(c.u), v = ventralAt(c.u);
    const dy = d[1] - v[0], dz = d[2] - v[1], L = Math.hypot(dy, dz);
    const tau = c.tau > 1 ? 1 + (c.tau - 1) * 0.45 : c.tau;
    let ty = v[0] + tau * dy + c.off * (-dz / L);
    let tz = v[1] + tau * dz + c.off * (dy / L);
    const headBlend = smooth(c.u, 0.85, 1.04);
    if (headBlend > 0) {
      const ht = headAt(i);
      ty += (ht[1] - ty) * headBlend;
      tz += (ht[2] - tz) * headBlend;
    }
    const k = amount * c.w;
    put(out, i, [P[i * 3], P[i * 3 + 1] + (ty - P[i * 3 + 1]) * k, P[i * 3 + 2] + (tz - P[i * 3 + 2]) * k]);
  }
  return out;
}

/** The jump before it is thrown into the air, neck stretched: growing through take-off, held steady in flight, recovered on landing. */
function stretched(t) {
  const amount = smooth(t, 0.0, 0.15) * (1 - smooth(t, 0.79, 0.96));
  return amount <= 0 ? gathered(t) : straighten(gathered(t), amount, attitude(t));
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
/** The clips the hero's loop is cut from. `gallop` is the model's own, given the same athletic underline and build as the rest. */
export const clips = {
  passage: () => sample(passage, PASSAGE.keyframes),
  gallop: () => G.map(f => tautenUnderline(Float32Array.from(f), 1).map((v, i) => v * [BUILD.x, BUILD.y, BUILD.z][i % 3])),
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
  const croup = get(P, CROUP), foreBack = get(P, FORE_BACK), poll = get(P, POLL), muzzle = get(P, MUZZLE);
  const line = unit(sub(foreBack, croup)), over = i => { const p = sub(get(P, i), croup); return Math.round(p[1] * line[2] - p[2] * line[1]); };
  const maxKneeZ = Math.max(...rings.LF.hi.map(i => P[i * 3 + 2]), ...rings.RF.hi.map(i => P[i * 3 + 2]));
  const out = { back: dir(croup, foreBack), neck: dir(foreBack, poll), head: dir(poll, muzzle), crestAboveLine: over(CREST), pollAboveLine: over(POLL), muzzleAheadOfKnee: Math.round(muzzle[2] - maxKneeZ), kneeToMuzzle: Math.round(len(sub(muzzle, centroid(P, rings.LF.hi)))), kneeBelowMuzzle: Math.round(muzzle[1] - centroid(P, rings.LF.hi)[1]) };
  for (const leg of legs) out[leg] = `${dir(c(leg, 'top'), c(leg, 'hi'))}/${dir(c(leg, 'lo'), c(leg, 'fetlock'))}`;
  return out;
}

if (process.argv[1] === import.meta.filename) {
  if (process.argv[2] === 'neck') {
    const show = (label, P) => console.log(label, Object.entries({ CROUP, FORE_BACK, WITHERS, CREST, POLL, MUZZLE }).map(([n, i]) => `${n} ${get(P, i).slice(1).map(v => v.toFixed(0)).join('/')}`).join('  '));
    show('rest   ', REST); show('before ', gathered(0.45)); show('after  ', stretched(0.45));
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
