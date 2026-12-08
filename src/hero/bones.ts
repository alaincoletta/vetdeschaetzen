// The equine skeleton, bone by bone.
//
// Dimensions are in model units (≈ 1 cm; the horse stands ~150 at the withers)
// and are fitted to this particular mesh rather than to a textbook, so every
// bone stays under the skin through the whole gallop. Limb bones are authored
// in a local frame where +Y runs distal → proximal, +Z is dorsal/cranial and
// +X is the horse's left. `l` is +1 for a left limb, -1 for a right one.
import * as THREE from 'three'
import { ellipsoid, hull, longBone, merge, mirrorX, profile, slab, tube, type Geo, type V3 } from './geom'

const taper = (a: number, b: number) => (u: number): [number, number] => { const r = a + (b - a) * u; return [r, r] }

// ───────────────────────────── digit ─────────────────────────────

/** Coffin bone (P3) and navicular, in the hoof frame: +Y sole-normal, +Z towards the toe. */
export function coffinBone(hind: boolean): Geo {
  const z = hind ? 0.7 : 0
  return merge([
    slab([
      [0, 1.5, 4.6 + z, 1.4], [0, 1.1, 4.0 + z, 3.0], [0, 1.1, 1.5 + z, 4.0], [0, 1.2, -1.5 + z, 3.9],
      [0, 1.6, -3.9 + z, 3.5], [0, 3.1, -3.9 + z, 3.2], [0, 4.2, 2.5 + z, 2.4],
      [0, 6.0, -1.7 + z, 2.3], [0, 6.9, 0.1 + z, 1.0],
    ]),
    ellipsoid([0, 4.6, -3.0 + z], [2.3, 0.7, 1.0], 1, [0.5, 0, 0]),
  ])
}

export const shortPastern = (L: number): Geo =>
  longBone({ L, distal: [2.3, 1.65], shaft: [2.0, 1.45], proximal: [2.35, 1.75], cavity: 0, endLen: 0.3 })

export const longPastern = (L: number): Geo =>
  longBone({ L, distal: [2.05, 1.5], shaft: [1.65, 1.3], proximal: [2.35, 1.7], cavity: 0.42, endLen: 0.26 })

/** Cannon bone with its two splint bones and the paired proximal sesamoids behind the fetlock. */
export function cannon(L: number, hind: boolean): Geo {
  const parts = [
    longBone({
      L, endLen: 0.15, cavity: 0.52, shiftZ: hind ? 0.15 : 0.3,
      distal: hind ? [2.6, 2.3] : [2.7, 2.1], shaft: hind ? [1.95, 2.0] : [2.0, 1.75], proximal: hind ? [2.7, 2.5] : [2.8, 2.2],
    }),
  ]
  for (const s of [-1, 1]) {
    parts.push(tube([[s * 1.9, L - 0.6, -1.35], [s * 1.6, L * 0.62, -1.25], [s * 1.35, L * 0.3, -1.0]], taper(0.62, 0.18), { samples: 6, sides: 6 }))
    parts.push(ellipsoid([s * 1.35, -0.1, hind ? -2.2 : -2.5], [0.95, 1.55, 1.05]))
  }
  return merge(parts)
}

// ─────────────────────────── forelimb ───────────────────────────

/** Two rows of carpal bones plus the accessory carpal; origin at the distal ring, +Y up the limb. */
export function carpus(l: number): Geo {
  return merge([
    ellipsoid([-1.6 * l, 2.0, 0.1], [1.2, 1.35, 1.5]),
    ellipsoid([0.3 * l, 2.0, 0.6], [1.6, 1.4, 1.7]),
    ellipsoid([1.9 * l, 2.0, -0.6], [1.1, 1.35, 1.45]),
    ellipsoid([-1.4 * l, 5.2, 0.6], [1.5, 1.6, 1.7]),
    ellipsoid([0.9 * l, 5.3, 0.5], [1.3, 1.6, 1.6]),
    ellipsoid([2.1 * l, 5.0, -1.1], [1.0, 1.5, 1.3]),
    ellipsoid([1.9 * l, 5.5, -2.7], [0.7, 1.7, 1.2]),
  ])
}

export function radiusUlna(L: number): Geo {
  return merge([
    longBone({ L, distal: [3.3, 2.5], shaft: [2.3, 1.95], proximal: [3.4, 2.5], bow: 0.9, cavity: 0.5, endLen: 0.17 }),
    // ulna: fused to the back of the radius, rising behind the elbow into the olecranon
    profile(
      [[-1.6, L - 13], [-1.9, L - 4], [-0.9, L + 0.6], [-2.2, L + 3.2], [-3.2, L + 6.6], [-5.6, L + 6.4], [-6.0, L + 3.4], [-4.4, L - 1], [-3.0, L - 7]],
      () => [0, 1.0],
    ),
  ])
}

export function humerus(L: number): Geo {
  return merge([
    longBone({ L, distal: [3.3, 3.0], shaft: [2.6, 2.5], proximal: [3.3, 3.3], bow: -0.6, cavity: 0.5 }),
    ellipsoid([0, L - 0.9, -2.2], [2.6, 2.4, 2.4]),
    ellipsoid([0, L + 0.2, 2.1], [2.8, 1.9, 1.7]),
    ellipsoid([0, 0.3, -0.4], [3.4, 2.0, 2.6]),
  ])
}

/** Blade with its spine; origin at the glenoid, +Y towards the dorsal border. */
export function scapula(L: number, l: number): Geo {
  return merge([
    profile(
      [[-2.2, 0], [2.0, 0], [3.4, 1.2], [1.9, 5], [3.2, 14], [6.0, 26], [8.2, L - 3], [4, L], [-2, L + 0.6], [-9.5, L - 1.5], [-5.6, 26], [-3.0, 14], [-2.0, 5]],
      () => [0, 0.7],
    ),
    // spine of the scapula, and the thickened cranial and caudal borders
    tube([[l * 1.1, 6, 0.4], [l * 1.6, L * 0.5, 0.8], [l * 1.1, L - 5, 0.6]], u => [0.6 + 0.6 * Math.sin(Math.PI * u), 0.5], { samples: 6, sides: 6 }),
    tube([[0, 5, 1.9], [0, 14, 3.1], [0, 26, 5.8], [0, L - 3.5, 7.8]], () => [0.8, 0.6], { samples: 8, sides: 6 }),
    tube([[0, 5, -2.0], [0, 14, -3.0], [0, 26, -5.5], [0, L - 2, -9.0]], () => [0.8, 0.6], { samples: 8, sides: 6 }),
    ellipsoid([0, 1.0, 0.2], [1.5, 1.6, 2.4]),
  ])
}

// ─────────────────────────── hindlimb ───────────────────────────

/** Tarsal rows and talus; origin at the distal hock ring, +Y up the limb. */
export function tarsus(): Geo {
  return merge([
    slab([[0, -1.7, -1.5, 2.3], [0, -1.7, 2.2, 2.1], [0, -0.3, 2.3, 2.1], [0, -0.3, -1.5, 2.3]]),
    slab([[0, 0.1, -1.4, 2.3], [0, 0.1, 2.4, 2.1], [0, 1.6, 2.5, 2.1], [0, 1.6, -1.3, 2.3]]),
    ellipsoid([0, 4.2, 1.0], [2.4, 2.5, 2.4]),
  ])
}

/** Calcaneus: the lever of the hock, running up its plantar side to the point of the hock. */
export const calcaneus = (L: number): Geo =>
  tube([[0, 0, 0], [0, L * 0.5, -0.5], [0, L, 0]], u => [1.1, 1.75 - 0.5 * u], { samples: 8, sides: 8 })

export function tibia(L: number, l: number): Geo {
  return merge([
    longBone({ L, distal: [3.2, 2.6], shaft: [2.3, 2.2], proximal: [4.4, 4.1], bow: 0.5, cavity: 0.5, endLen: 0.3 }),
    slab([[0, L - 0.8, 2.4, 0.9], [0, L - 1.2, 4.9, 0.7], [0, L - 5, 4.2, 0.6], [0, L - 12, 2.0, 0.5], [0, L - 10, 0.8, 0.6]]),
    tube([[3.4 * l, L - 2.2, -1.2], [3.0 * l, L * 0.72, -0.9], [2.3 * l, L * 0.48, -0.4]], taper(0.55, 0.17), { samples: 6, sides: 6 }),
  ])
}

/** Femur with condyles, trochlea, patella, head and trochanters. */
export function femur(L: number, l: number): Geo {
  return merge([
    longBone({ L, distal: [3.4, 3.2], shaft: [2.7, 2.7], proximal: [3.5, 3.0], bow: 0.8, cavity: 0.5 }),
    ellipsoid([-1.9, 0.2, -2.0], [1.7, 2.4, 2.9]),
    ellipsoid([1.9, 0.2, -2.0], [1.7, 2.4, 2.9]),
    ellipsoid([0, 2.2, 2.3], [2.3, 2.8, 1.7]),
    ellipsoid([0, 2.4, 4.7], [1.5, 2.2, 1.2]),
    ellipsoid([-2.6 * l, L - 0.2, 0.2], [2.5, 2.5, 2.5]),
    ellipsoid([2.4 * l, L + 0.8, -1.2], [1.7, 3.0, 2.4]),
    ellipsoid([3.0 * l, L * 0.62, -0.3], [0.9, 2.2, 1.3]),
  ])
}

/** Both hip bones, in the croup frame (origin over the sacrum, +Z cranial, +Y dorsal). */
export const HIP_SOCKET: V3 = [13, -14, -3]
export function pelvis(): Geo {
  const mix = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t))
  // Lateral silhouette of one os coxae: the wing of the ilium sweeping from the point of the croup to
  // the point of the hip, its shaft down to the socket, then ischium and pubis around the obturator foramen.
  const half = merge([
    profile(
      [[7.5, 8.2], [14, 4.0], [18.5, -1.5], [18, -6.5], [9, -6.5], [3, -9.5], [-0.5, -14], [-1, -20], [-6, -23], [-18, -22.5],
        [-25, -20.3], [-27, -17.6], [-23.5, -15.2], [-12, -12.5], [-5, -10], [1, -5], [4, 1.5], [5.5, 6.8]],
      (z, y) => {
        const wing = 4.5 + 12.5 * Math.min(1, Math.max(0, (9.5 - y) / 13.5)) // medial at the croup, lateral at the point of the hip
        const rear = 12.5 - Math.max(0, -14 - y) * 0.85                      // the floor of the pelvis runs in towards the midline
        return [mix(rear, wing, z / 6), 0.8]
      },
      { holes: [[[-7, -18], [-10, -15.6], [-16, -15.8], [-19.5, -18], [-16, -20.4], [-10, -20.4]]] },
    ),
    ellipsoid([17.2, -4.2, 17.8], [1.3, 2.4, 1.8]),
    ellipsoid([4.4, 7.2, 7.0], [1.4, 1.5, 2.0]),
    ellipsoid([HIP_SOCKET[0], HIP_SOCKET[1], HIP_SOCKET[2]], [2.2, 3.1, 3.1]),
    ellipsoid([10.4, -18.2, -26], [2.0, 1.9, 1.6]),
  ])
  return merge([half, mirrorX(half)])
}

// ───────────────────────────── skull ─────────────────────────────

/** Skull and mandible in the head frame: origin at the poll, +Z rostral, +Y dorsal. */
export function skull(): Geo {
  const ramp = (z: number, stops: [number, number][]) => {
    for (let i = 1; i < stops.length; i++) {
      if (z <= stops[i][0]) { const [z0, w0] = stops[i - 1], [z1, w1] = stops[i]; return w0 + ((w1 - w0) * Math.max(0, z - z0)) / (z1 - z0) }
    }
    return stops[stops.length - 1][1]
  }
  const skullWidth: [number, number][] = [[0, 3.6], [6, 5.2], [14, 6.0], [24, 6.2], [34, 5.0], [44, 3.2], [57, 2.2]]
  const parts: Geo[] = [
    // cranium and face in one silhouette: poll, forehead, nasal bones, the nasoincisive notch,
    // premaxilla, hard palate and the base of the skull back to the occipital condyles
    profile(
      [[0.5, 1.0], [6, 3.3], [13, 4.0], [22, 4.0], [34, 3.4], [44, 2.2], [47, 1.2], [45, -0.4], [41, -2.0], [45, -2.9], [51, -3.3], [55, -3.8],
        [56.3, -5.6], [54.6, -7.6], [50, -8.0], [45, -8.2], [42, -8.7], [34, -9.3], [26, -9.9], [21, -9.6], [15, -9.0], [9, -8.6], [3, -7.2], [0.3, -3.5]],
      z => [0, ramp(z, skullWidth)],
    ),
    // …hollowed by the braincase, and by the nasal cavity and paranasal sinuses
    ellipsoid([0, -2.6, 8.4], [3.6, 4.6, 6.6], -0.9),
    profile(
      [[17, 2.3], [24, 2.6], [34, 2.2], [42, 1.1], [40, -1.6], [43, -4.2], [41, -6.6], [34, -7.3], [26, -7.8], [19, -7.4], [16.5, -3]],
      z => [0, ramp(z, skullWidth) - 1.0], { density: -0.9 },
    ),
    // incisors
    slab([[0, -5.2, 54.4, 2.1], [0, -7.2, 56.9, 1.9], [0, -8.3, 56.0, 1.9], [0, -7.2, 53.4, 2.1]], 1.5),
    slab([[0, -8.6, 55.9, 1.9], [0, -9.5, 53.6, 1.9], [0, -10.9, 54.4, 1.9], [0, -9.9, 56.8, 1.8]], 1.5),
  ]
  const occlusal = (z: number) => -10.5 + (z - 25.5) * 0.078
  const jawX: [number, number][] = [[11, 5.4], [22, 5.3], [37, 4.2], [46, 3.0], [54, 1.4], [57, 1.2]]
  const side: Geo[] = []
  // orbit rim and zygomatic arch running into the facial crest
  const rim = new THREE.TorusGeometry(2.6, 0.6, 6, 16)
  rim.rotateY(Math.PI / 2)
  rim.translate(6.6, -0.4, 19.5)
  side.push(withTorus(rim))
  side.push(tube([[6.4, -3.6, 10.5], [7.6, -4.3, 19], [7.0, -4.9, 27], [5.6, -5.4, 35]], () => [0.8, 0.9], { samples: 8, sides: 6 }))
  // hemimandible: condyle and coronoid process, the broad ramus, the angle, and the body tapering to the chin
  side.push(profile(
    [[11.5, -6.5], [11.4, -14], [13.5, -20.5], [18, -22.2], [26, -20], [37, -17], [46, -13.4], [53.5, -11.4], [56.2, -10.2], [56.4, -8.9],
      [54.2, -8.9], [46, -10.3], [43, -10.9], [26, -12.4], [21.5, -12.2], [19.8, -6], [17.8, -2.2], [16.2, -3], [15.2, -6.8], [13.2, -5.6]],
    z => [ramp(z, jawX), 0.85],
  ))
  // cheek teeth: six upper, six lower
  for (let k = 0; k < 6; k++) {
    const z0 = 25.5 + 3 * k, z1 = z0 + 2.7, y0 = occlusal(z0), y1 = occlusal(z1)
    const xu = 4.4 - 0.2 * k, xl = 3.9 - 0.25 * k
    side.push(slab([[xu, y0 + 0.15, z0, 1.0], [xu, y1 + 0.15, z1, 1.0], [xu, y0 + 3.4, z0 + 0.2, 0.9], [xu, y1 + 3.4, z1 - 0.2, 0.9]], 1.5))
    side.push(slab([[xl, y0 - 0.15, z0, 0.8], [xl, y1 - 0.15, z1, 0.8], [xl, y0 - 3.0, z0 + 0.2, 0.7], [xl, y1 - 3.0, z1 - 0.2, 0.7]], 1.5))
  }
  const left = merge(side)
  parts.push(left, mirrorX(left))
  return merge(parts)
}

function withTorus(g: THREE.TorusGeometry): Geo {
  const out = g.toNonIndexed()
  for (const name of Object.keys(out.attributes)) if (name !== 'position') out.deleteAttribute(name)
  out.setAttribute('density', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count).fill(1), 1))
  g.dispose()
  return out
}

// ──────────────────────────── vertebrae ────────────────────────────

export interface VertebraSpec {
  len: number          // cranio-caudal length of the body
  r: number            // body half-height
  w: number            // body half-width
  arch?: number        // height of the neural arch above the body
  spine?: number       // spinous process length
  lean?: number        // its caudal lean in the vertebra's own frame (radians)
  spineLen?: number    // its cranio-caudal extent
  wing?: number        // transverse process length
  wingLen?: number     // its cranio-caudal extent
  wingDrop?: number    // how far it sags ventrally
  facets?: number      // radius of the articular processes (0 = none)
}

/** One vertebra, centred on its body: +Z cranial, +Y dorsal. */
export function vertebra(s: VertebraSpec): Geo {
  const { len, r, w, arch = 1.2, spine = 0, lean = 0, spineLen = len * 0.6, wing = 0, wingLen = len * 0.5, wingDrop = 0, facets = 0 } = s
  const parts: Geo[] = []
  const body: V3[] = []
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    body.push([Math.cos(a) * w, Math.sin(a) * r, -len / 2], [Math.cos(a) * w, Math.sin(a) * r, len / 2])
  }
  parts.push(hull(body))
  parts.push(slab([[0, r * 0.5, -len * 0.4, w * 0.75], [0, r * 0.5, len * 0.4, w * 0.75], [0, r + arch, -len * 0.36, w * 0.5], [0, r + arch, len * 0.36, w * 0.5]]))
  if (spine > 0) {
    const ty = r + arch + spine * Math.cos(lean), tz = -spine * Math.sin(lean)
    parts.push(slab([
      [0, r + arch * 0.5, -spineLen / 2, 0.42], [0, r + arch * 0.5, spineLen / 2, 0.42],
      [0, ty, tz - spineLen * 0.42, 0.34], [0, ty, tz + spineLen * 0.42, 0.34],
    ]))
  }
  if (wing > 0) {
    for (const l of [1, -1]) {
      const pts: V3[] = []
      for (const t of [-0.3, 0.3]) {
        pts.push([l * w * 0.7, r * 0.2 + t, -wingLen / 2], [l * w * 0.7, r * 0.2 + t, wingLen / 2])
        pts.push([l * (w + wing), r * 0.2 - wingDrop + t, -wingLen * 0.4], [l * (w + wing), r * 0.2 - wingDrop + t, wingLen * 0.4])
      }
      parts.push(hull(pts))
    }
  }
  if (facets > 0) {
    for (const l of [1, -1]) for (const e of [1, -1]) parts.push(ellipsoid([l * w * 0.85, r + arch * 0.45, e * len * 0.43], [facets, facets * 0.8, facets]))
  }
  return merge(parts)
}

/**
 * A rib hanging from its vertebra: an elliptical hoop that bulges out to `width`
 * and sweeps along `down` (a unit vector in the vertebra's frame) for `drop`.
 */
export function rib(l: number, width: number, drop: number, down: V3, arc: number): Geo {
  const full = drop / ((1 - Math.cos(arc)) / 2)
  const path: V3[] = []
  const n = 12
  for (let i = 0; i <= n; i++) {
    const phi = 0.1 + (arc - 0.1) * (i / n)
    const out = Math.sin(phi) * width, d = (full * (1 - Math.cos(phi))) / 2
    path.push([l * (1.6 + out), 0.4 + down[1] * d, down[2] * d])
  }
  return tube(path, u => [0.8 - 0.2 * u, 0.5], { ref: [0, 0, 1], sides: 6 })
}

/** Segmented sternum along +Y. */
export function sternum(L: number): Geo {
  const n = 7
  return merge(Array.from({ length: n }, (_, i) => ellipsoid([0, ((i + 0.5) / n) * L, 0], [1.2, (L / n) * 0.44, 1.7 - 0.5 * Math.abs(i / (n - 1) - 0.4)])))
}
