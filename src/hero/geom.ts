// Small procedural-geometry kit for bones.
//
// Every helper returns a *closed*, outward-wound, non-indexed geometry carrying
// a per-vertex `density` attribute. Closedness matters: the radiograph is made
// by summing signed depth over all faces, which only equals "thickness of
// material along the ray" for watertight shells. Negative densities carve
// cavities (marrow, sinuses, orbits) out of the bone they sit inside.
import * as THREE from 'three'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type V3 = [number, number, number]
export type Geo = THREE.BufferGeometry

const v = (p: V3) => new THREE.Vector3(p[0], p[1], p[2])

function finish(g: Geo, density: number): Geo {
  const out = g.index ? g.toNonIndexed() : g
  for (const name of Object.keys(out.attributes)) if (name !== 'position') out.deleteAttribute(name)
  const n = out.attributes.position.count
  out.setAttribute('density', new THREE.BufferAttribute(new Float32Array(n).fill(density), 1))
  return out
}

/** Convex hull of a point cloud. */
export function hull(points: V3[], density = 1): Geo {
  return finish(new ConvexGeometry(points.map(v)), density)
}

/**
 * Hull of a sagittal outline: each entry is [x-centre, y, z, half-width],
 * expanded to a left and a right point. Handy for anything roughly
 * plate- or wedge-shaped (vertebral processes, coffin bone, skull blocks).
 */
export function slab(outline: [number, number, number, number][], density = 1): Geo {
  const pts: V3[] = []
  for (const [x, y, z, w] of outline) pts.push([x - w, y, z], [x + w, y, z])
  return hull(pts, density)
}

export function ellipsoid(c: V3, r: V3, density = 1, rot?: V3): Geo {
  const g = new THREE.SphereGeometry(1, 12, 8)
  g.scale(r[0], r[1], r[2])
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])))
  g.translate(c[0], c[1], c[2])
  return finish(g, density)
}

/**
 * Elliptical tube swept along a path with a parallel-transported frame.
 * `radius(u)` returns [a, b]: half-extents along the frame's two normals,
 * the first of which starts out as close to `ref` as the path allows.
 * Ends are rounded off so bones do not finish in flat discs.
 */
export function tube(
  path: V3[],
  radius: (u: number) => [number, number],
  opts: { density?: number; ref?: V3; sides?: number; samples?: number; round?: number } = {},
): Geo {
  const { density = 1, ref = [1, 0, 0], sides = 10, samples = 0, round = 1 } = opts
  let pts = path.map(v)
  if (samples > 0 && pts.length > 2) pts = new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(samples)
  else if (samples > 0) pts = Array.from({ length: samples + 1 }, (_, i) => pts[0].clone().lerp(pts[1], i / samples))

  // arc-length parameter
  const s = [0]
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + pts[i].distanceTo(pts[i - 1]))
  const total = s[s.length - 1]

  // insert extra rings near both ends for the rounded caps
  const ring: { p: THREE.Vector3; u: number; k: number }[] = []
  const r0 = Math.max(...radius(0)), r1 = Math.max(...radius(1))
  const capU0 = Math.min(0.25, (r0 * round) / total), capU1 = Math.min(0.25, (r1 * round) / total)
  const at = (u: number) => {
    const d = u * total
    let i = 1
    while (i < s.length - 1 && s[i] < d) i++
    const t = (d - s[i - 1]) / Math.max(1e-6, s[i] - s[i - 1])
    return pts[i - 1].clone().lerp(pts[i], t)
  }
  const us = new Set<number>()
  for (let i = 0; i < pts.length; i++) us.add(s[i] / total)
  for (const f of [0.15, 0.4, 0.7]) { us.add(capU0 * f); us.add(1 - capU1 * f) }
  us.add(capU0); us.add(1 - capU1)
  for (const u of [...us].sort((a, b) => a - b)) {
    let k = 1
    if (round > 0 && u < capU0) k = Math.sqrt(1 - (1 - u / capU0) ** 2)
    else if (round > 0 && u > 1 - capU1) k = Math.sqrt(1 - (1 - (1 - u) / capU1) ** 2)
    ring.push({ p: at(u), u, k: Math.max(k, 0.02) })
  }

  const pos: number[] = []
  const rings: THREE.Vector3[][] = []
  let n1 = new THREE.Vector3()
  const t = new THREE.Vector3(), n2 = new THREE.Vector3()
  for (let i = 0; i < ring.length; i++) {
    const a = ring[Math.max(0, i - 1)].p, b = ring[Math.min(ring.length - 1, i + 1)].p
    t.subVectors(b, a).normalize()
    if (i === 0) {
      n1.set(ref[0], ref[1], ref[2])
      if (Math.abs(n1.dot(t)) > 0.95) n1.set(ref[1], ref[2], ref[0])
    }
    n1.addScaledVector(t, -n1.dot(t)).normalize()
    n2.crossVectors(t, n1)
    const [ra, rb] = radius(ring[i].u)
    const loop: THREE.Vector3[] = []
    for (let j = 0; j < sides; j++) {
      const th = (j / sides) * Math.PI * 2
      loop.push(ring[i].p.clone().addScaledVector(n1, Math.cos(th) * ra * ring[i].k).addScaledVector(n2, Math.sin(th) * rb * ring[i].k))
    }
    rings.push(loop)
    n1 = n1.clone()
  }
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = rings[i][j], b = rings[i][(j + 1) % sides], c = rings[i + 1][j], d = rings[i + 1][(j + 1) % sides]
      tri(a, b, d); tri(a, d, c)
    }
  }
  const first = ring[0].p, last = ring[ring.length - 1].p
  for (let j = 0; j < sides; j++) {
    tri(first, rings[0][(j + 1) % sides], rings[0][j])
    tri(last, rings[rings.length - 1][j], rings[rings.length - 1][(j + 1) % sides])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return finish(g, density)
}

/** Closed Catmull–Rom through 2-D points, for organic outlines. */
function closedSpline(points: [number, number][], perSegment: number): THREE.Vector2[] {
  const n = points.length, out: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const p0 = points[(i + n - 1) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n]
    for (let k = 0; k < perSegment; k++) {
      const t = k / perSegment, t2 = t * t, t3 = t2 * t
      const a = -0.5 * t3 + t2 - 0.5 * t, b = 1.5 * t3 - 2.5 * t2 + 1, c = -1.5 * t3 + 2 * t2 + 0.5 * t, d = 0.5 * t3 - 0.5 * t2
      out.push(new THREE.Vector2(a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    }
  }
  return out
}

/**
 * A bone drawn as its lateral silhouette. `outline` (and any `holes`) are
 * [z, y] points smoothed into a closed curve; `place(z, y)` says where that
 * part of the bone lies across the body: [x of its mid-plane, half-thickness].
 * This is how flat bones are best described — scapula, pelvis, jaw, skull.
 */
export function profile(
  outline: [number, number][],
  place: (z: number, y: number) => [number, number],
  opts: { density?: number; holes?: [number, number][][]; smooth?: number } = {},
): Geo {
  const { density = 1, holes = [], smooth = 4 } = opts
  const curve = (pts: [number, number][]) => (smooth > 0 ? closedSpline(pts, smooth) : pts.map(p => new THREE.Vector2(p[0], p[1])))
  const shape = new THREE.Shape(curve(outline))
  for (const h of holes) shape.holes.push(new THREE.Path(curve(h)))
  const g = new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false, steps: 1 })
  const out = finish(g, density)
  g.dispose()
  // extrusion space (sx, sy, sz) → bone space (x, y, z) = (across, sy, sx); that swap mirrors, so re-wind
  const a = out.attributes.position.array as Float32Array
  for (let i = 0; i < a.length; i += 3) {
    const z = a[i], y = a[i + 1], side = a[i + 2] - 1
    const [cx, hw] = place(z, y)
    a[i] = cx + side * hw; a[i + 1] = y; a[i + 2] = z
  }
  for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t }
  return out
}

/** Blend between epiphysis and shaft radii: flared at both ends, waisted in the middle. */
export function flare(distal: [number, number], shaft: [number, number], proximal: [number, number], endLen = 0.2) {
  const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
  return (u: number): [number, number] => {
    const kd = 1 - ss(0, endLen, u), kp = ss(1 - endLen, 1, u)
    return [
      shaft[0] + (distal[0] - shaft[0]) * kd + (proximal[0] - shaft[0]) * kp,
      shaft[1] + (distal[1] - shaft[1]) * kd + (proximal[1] - shaft[1]) * kp,
    ]
  }
}

/** A long bone along +Y (0 = distal joint, L = proximal joint) with a marrow cavity. */
export function longBone(o: {
  L: number; distal: [number, number]; shaft: [number, number]; proximal: [number, number]
  bow?: number; shiftZ?: number; cavity?: number; endLen?: number
}): Geo {
  const { L, bow = 0, shiftZ = 0, cavity = 0.5, endLen = 0.2 } = o
  const path = (a: number, b: number, n: number): V3[] =>
    Array.from({ length: n + 1 }, (_, i) => { const u = a + ((b - a) * i) / n; return [0, u * L, shiftZ + bow * Math.sin(Math.PI * u)] as V3 })
  const parts = [tube(path(0, 1, 14), flare(o.distal, o.shaft, o.proximal, endLen), { sides: 12 })]
  if (cavity > 0) {
    parts.push(tube(path(0.2, 0.8, 8), () => [o.shaft[0] * cavity, o.shaft[1] * cavity], { density: -0.8, sides: 8, round: 2.5 }))
  }
  return merge(parts)
}

export function merge(parts: Geo[]): Geo {
  const g = mergeGeometries(parts, false)
  if (!g) throw new Error('bone merge failed')
  for (const p of parts) p.dispose()
  return g
}

/** Mirror across the sagittal plane, re-winding triangles so they still face outward. */
export function mirrorX(g: Geo): Geo {
  const m = g.clone()
  const p = m.attributes.position as THREE.BufferAttribute
  const a = p.array as Float32Array
  for (let i = 0; i < a.length; i += 9) {
    a[i] = -a[i]; a[i + 3] = -a[i + 3]; a[i + 6] = -a[i + 6]
    for (let k = 0; k < 3; k++) { const tmp = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = tmp }
  }
  p.needsUpdate = true
  return m
}

export function transformed(g: Geo, m: THREE.Matrix4): Geo {
  g.applyMatrix4(m)
  return g
}
