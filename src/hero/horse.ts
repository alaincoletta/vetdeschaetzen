// Turns the faceted source model into a smooth, continuous animal.
//
// The source mesh is a faceted 494-vertex cage. Here it is welded and refined with
// Loop subdivision; because subdivision is linear, one sparse operator built from
// the topology is applied to every keyframe of the gait (cage poses authored in
// tools/gait), so the refined horse moves exactly as the cage does. The operator is made
// *interpolating*: the cage is pre-inflated until the smooth surface passes back
// through the original vertices, which keeps the horse's volume and silhouette
// (plain subdivision would starve the limbs) and keeps the skeleton fitted inside.
import * as THREE from 'three'
import coatMasks from './coat.json'

const COATS = {
  bay: { body: '#5c2f17', points: '#17100d', hoof: '#2b2622', sheen: '#b98a5e', sheenAmount: 0.45, roughness: 0.6 },
  // a black coat has almost no colour of its own: it is drawn by what it reflects
  black: { body: '#0b0a09', points: '#080706', hoof: '#191614', sheen: '#6f7c8a', sheenAmount: 0.55, roughness: 0.44 },
}
export type Coat = keyof typeof COATS

interface Operator {
  /** CSR rows: refined vertex → weighted cage vertices */
  start: Uint32Array
  index: Uint16Array
  weight: Float32Array
  triangles: Uint32Array
  count: number
}

type Row = Map<number, number>

function addScaled(into: Row, from: Row, k: number) {
  for (const [i, w] of from) into.set(i, (into.get(i) ?? 0) + w * k)
}

/** One Loop step over rows expressed in cage coordinates. Existing vertices keep their indices. */
function loopStep(rows: Row[], tris: number[]): { rows: Row[]; tris: number[] } {
  const n = rows.length
  const neighbours: Set<number>[] = Array.from({ length: n }, () => new Set())
  const edges = new Map<number, { a: number; b: number; opposite: number[]; id: number }>()
  const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a)
  for (let t = 0; t < tris.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + ((e + 1) % 3)], c = tris[t + ((e + 2) % 3)]
      neighbours[a].add(b); neighbours[b].add(a)
      const k = key(a, b)
      let edge = edges.get(k)
      if (!edge) { edge = { a, b, opposite: [], id: n + edges.size }; edges.set(k, edge) }
      edge.opposite.push(c)
    }
  }
  const out: Row[] = []
  for (let i = 0; i < n; i++) {
    const ring = neighbours[i], m = ring.size
    const beta = m === 3 ? 3 / 16 : 3 / (8 * m)
    const row: Row = new Map()
    addScaled(row, rows[i], 1 - m * beta)
    for (const j of ring) addScaled(row, rows[j], beta)
    out.push(row)
  }
  for (const edge of edges.values()) {
    const row: Row = new Map()
    if (edge.opposite.length === 2) {
      addScaled(row, rows[edge.a], 3 / 8); addScaled(row, rows[edge.b], 3 / 8)
      addScaled(row, rows[edge.opposite[0]], 1 / 8); addScaled(row, rows[edge.opposite[1]], 1 / 8)
    } else {
      addScaled(row, rows[edge.a], 1 / 2); addScaled(row, rows[edge.b], 1 / 2)
    }
    out[edge.id] = row
  }
  const next: number[] = []
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2]
    const ab = edges.get(key(a, b))!.id, bc = edges.get(key(b, c))!.id, ca = edges.get(key(c, a))!.id
    next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
  }
  return { rows: out, tris: next }
}

function buildOperator(cageCount: number, cageTris: number[], levels: number): Operator {
  let rows: Row[] = Array.from({ length: cageCount }, (_, i) => new Map([[i, 1]]))
  let tris = cageTris
  for (let l = 0; l < levels; l++) ({ rows, tris } = loopStep(rows, tris))
  const start = new Uint32Array(rows.length + 1)
  let total = 0
  rows.forEach((r, i) => { start[i] = total; total += r.size })
  start[rows.length] = total
  const index = new Uint16Array(total), weight = new Float32Array(total)
  let k = 0
  for (const r of rows) for (const [i, w] of r) { index[k] = i; weight[k++] = w }
  return { start, index, weight, triangles: Uint32Array.from(tris), count: rows.length }
}

/** Refine `size`-component cage data; `rows` limits the work to the first N refined vertices. */
function apply(op: Operator, cage: Float32Array, size: number, rows = op.count): Float32Array {
  const out = new Float32Array(rows * size)
  for (let v = 0; v < rows; v++) {
    for (let k = op.start[v]; k < op.start[v + 1]; k++) {
      const i = op.index[k] * size, w = op.weight[k]
      for (let c = 0; c < size; c++) out[v * size + c] += cage[i + c] * w
    }
  }
  return out
}

/** Inflate the cage until the refined surface passes (almost) through the original vertices. */
function interpolating(op: Operator, target: Float32Array, strength: number): Float32Array {
  const cage = Float32Array.from(target)
  const n = target.length / 3
  for (let pass = 0; pass < 8; pass++) {
    const hit = apply(op, cage, 3, n)
    for (let i = 0; i < cage.length; i++) cage[i] += (target[i] - hit[i]) * strength
  }
  return cage
}

export function vertexNormals(position: Float32Array, tris: ArrayLike<number>): Float32Array {
  const normal = new Float32Array(position.length)
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2]
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx // area-weighted
    for (const i of [a, b, c]) { normal[i] += nx; normal[i + 1] += ny; normal[i + 2] += nz }
  }
  for (let i = 0; i < normal.length; i += 3) {
    const l = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1
    normal[i] /= l; normal[i + 1] /= l; normal[i + 2] /= l
  }
  return normal
}

/**
 * @param source  geometry of Horse.glb (topology and vertex colours; its own gallop is not used)
 * @param poses   the gait: `count` keyframes of welded cage positions, back to back
 * @param coat    which colours to paint
 * @param levels  subdivision levels: each multiplies the triangle count by four
 */
export function refineHorse(source: THREE.BufferGeometry, poses: Float32Array, count: number, coat: Coat, levels = 2): THREE.BufferGeometry {
  const COAT = { body: new THREE.Color(COATS[coat].body), points: new THREE.Color(COATS[coat].points), hoof: new THREE.Color(COATS[coat].hoof) }
  const base = source.attributes.position.array as Float32Array
  const sourceColour = source.attributes.color
  const sourceIndex = source.index!.array

  // weld: the file splits vertices along colour seams
  const seen = new Map<string, number>()
  const weld = new Int32Array(base.length / 3)
  const first: number[] = []
  for (let i = 0; i < weld.length; i++) {
    const k = `${base[i * 3].toFixed(2)},${base[i * 3 + 1].toFixed(2)},${base[i * 3 + 2].toFixed(2)}`
    let w = seen.get(k)
    if (w === undefined) { w = first.length; seen.set(k, w); first.push(i) }
    weld[i] = w
  }
  const n = first.length
  const cageTris = Array.from(sourceIndex, i => weld[i])
  const cageColour = new Float32Array(n * 3), share = new Float32Array(n)
  const darkest = new Float32Array(n).fill(1) // a seam vertex belongs to the mane if any face meeting there does
  for (let i = 0; i < weld.length; i++) {
    const w = weld[i]
    cageColour[w * 3] += sourceColour.getX(i); cageColour[w * 3 + 1] += sourceColour.getY(i); cageColour[w * 3 + 2] += sourceColour.getZ(i)
    share[w]++
    darkest[w] = Math.min(darkest[w], 0.2126 * sourceColour.getX(i) + 0.7152 * sourceColour.getY(i) + 0.0722 * sourceColour.getZ(i))
  }
  for (let w = 0; w < n; w++) for (let c = 0; c < 3; c++) cageColour[w * 3 + c] /= share[w]

  const op = buildOperator(n, cageTris, levels)
  if (poses.length !== count * n * 3) throw new Error(`gait has ${poses.length / 3 / count} vertices per keyframe, the model has ${n}`)
  const frames = Array.from({ length: count }, (_, k) => {
    const pose = poses.subarray(k * n * 3, (k + 1) * n * 3)
    const position = apply(op, interpolating(op, pose, 0.9), 3)
    return { position, normal: vertexNormals(position, op.triangles) }
  })

  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(new THREE.BufferAttribute(op.triangles, 1))
  geometry.setAttribute('position', new THREE.BufferAttribute(frames[0].position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(frames[0].normal, 3))
  // The model's own first keyframe, refined: one pose that is the same whatever the gait. It is the
  // domain of the coat's procedural detail, and where anatomy is looked up (see mane.ts).
  const canonical = new Float32Array(n * 3)
  for (let w = 0; w < n; w++) for (let c = 0; c < 3; c++) canonical[w * 3 + c] = base[first[w] * 3 + c]
  geometry.setAttribute('rest', new THREE.BufferAttribute(apply(op, interpolating(op, canonical, 0.9), 3), 3))

  // Paint a bay: the source colours say where mane, tail and muzzle are; coat.json says how far
  // up each limb a vertex sits and which ones are hoof. Masks are refined like any other attribute.
  const masks = new Float32Array(n * 3) // dark hair, limb height, hoof
  for (let w = 0; w < n; w++) {
    masks[w * 3] = 1 - THREE.MathUtils.smoothstep(darkest[w], 0.04, 0.11)
    masks[w * 3 + 1] = coatMasks.limb[w]
    masks[w * 3 + 2] = coatMasks.hoof[w]
  }
  const refinedMasks = apply(op, masks, 3)
  const colour = new Float32Array(op.count * 3), gloss = new Float32Array(op.count)
  const body = new THREE.Color(), tmp = new THREE.Color()
  for (let v = 0; v < op.count; v++) {
    const dark = THREE.MathUtils.clamp(refinedMasks[v * 3], 0, 1)
    const limb = THREE.MathUtils.clamp(refinedMasks[v * 3 + 1], 0, 1)
    const hoof = THREE.MathUtils.smoothstep(refinedMasks[v * 3 + 2], 0.45, 0.75)
    body.copy(COAT.body)
    body.lerp(COAT.points, 1 - THREE.MathUtils.smoothstep(limb, 0.05, 0.9)) // black stockings fading into the forearm and gaskin
    body.lerp(COAT.points, dark)
    body.lerp(tmp.copy(COAT.hoof), hoof)
    colour[v * 3] = body.r; colour[v * 3 + 1] = body.g; colour[v * 3 + 2] = body.b
    gloss[v] = hoof
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3))
  geometry.setAttribute('gloss', new THREE.BufferAttribute(gloss, 1))
  const delta = (frame: Float32Array, rest: Float32Array) => { const d = new Float32Array(frame.length); for (let i = 0; i < d.length; i++) d[i] = frame[i] - rest[i]; return d }
  geometry.morphAttributes.position = frames.map(f => new THREE.BufferAttribute(delta(f.position, frames[0].position), 3))
  geometry.morphAttributes.normal = frames.map(f => new THREE.BufferAttribute(delta(f.normal, frames[0].normal), 3))
  geometry.morphTargetsRelative = true
  geometry.computeBoundingSphere()
  return geometry
}

/**
 * Short hair over muscle: a soft sheen at grazing angles instead of a hard highlight,
 * broken up by fine procedural grain so the coat never reads as a single flat paint.
 * Hooves (the `gloss` attribute) are harder and shinier.
 */
export function coatMaterial(environment: THREE.Texture, coat: Coat): THREE.MeshPhysicalMaterial {
  const look = COATS[coat]
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    envMap: environment,
    envMapIntensity: coat === 'black' ? 0.9 : 1.2,
    roughness: look.roughness,
    metalness: 0,
    sheen: look.sheenAmount,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(look.sheen),
  })
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nattribute float gloss;\nvarying vec3 vRest;\nvarying float vGloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest;\nvGloss = gloss;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vRest;
        varying float vGloss;
        float coatHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float coatNoise(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(coatHash(i), coatHash(i + vec3(1, 0, 0)), f.x), mix(coatHash(i + vec3(0, 1, 0)), coatHash(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(coatHash(i + vec3(0, 0, 1)), coatHash(i + vec3(1, 0, 1)), f.x), mix(coatHash(i + vec3(0, 1, 1)), coatHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float coatBroad = coatNoise(vRest * 0.045) * 0.6 + coatNoise(vRest * 0.11) * 0.4;
        float coatFine = coatNoise(vRest * vec3(1.7, 1.7, 0.6)) * 0.6 + coatNoise(vRest * vec3(3.1, 3.3, 1.1)) * 0.4;
        diffuseColor.rgb *= (0.84 + 0.32 * coatBroad) * (0.96 + 0.08 * coatFine);`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor + (coatBroad - 0.5) * 0.16, 0.34, vGloss);`)
      .replace('#include <lights_physical_fragment>', /* glsl */ `#include <lights_physical_fragment>
        float coatUp = inverseTransformDirection( normal, viewMatrix ).y;
        #ifdef USE_SHEEN
          material.sheenColor *= (1.0 - vGloss) * mix(0.18, 1.0, smoothstep(-0.3, 0.25, coatUp));
        #endif`)
      .replace('#include <lights_fragment_maps>', /* glsl */ `#include <lights_fragment_maps>
        // The ground directly beneath the horse lies in its own shadow: occlude downward environment bounce
        // so the lower barrel rolls smoothly into dark shadow instead of reflecting a bright sand band.
        float bellyAO = mix(0.18, 1.0, smoothstep(-0.45, 0.22, coatUp));
        radiance *= bellyAO;
        iblIrradiance *= mix(0.4, 1.0, bellyAO);`)
  }
  return material
}
