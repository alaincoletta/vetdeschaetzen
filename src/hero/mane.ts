// A mane for a model that came without one.
//
// The crest of the neck is read off the refined horse (its mid-line vertices between
// poll and withers), and a sheet of hair is laid from it down the near side of the neck,
// swept back as it would be at a gallop. The sheet is fitted to the neck once, by casting
// rays onto the skin in the rest pose, then carried through every keyframe in the crest's
// own moving frame, so it rides the neck exactly. Strands come from an alpha texture.
import * as THREE from 'three'
import { vertexNormals } from './horse'

const STATIONS = 30
const ROWS = 6

function strandTexture(warm: boolean): THREE.CanvasTexture {
  const w = 512, h = 128
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')!
  let seed = 11
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  // v = 0 (first canvas row, flipY off) is the root. Roots are solid; locks end at uneven lengths.
  ctx.fillStyle = '#110c0a'
  ctx.fillRect(0, 0, w, h * 0.45)
  ctx.lineCap = 'round'
  for (let i = 0; i < 150; i++) {
    const x = rand() * w, width = 5 + rand() * 12, length = h * (0.62 + rand() * 0.38)
    const tone = 12 + rand() * 22
    ctx.strokeStyle = warm ? `rgb(${tone + 6}, ${tone * 0.74 + 2}, ${tone * 0.6})` : `rgb(${tone * 0.8}, ${tone * 0.8}, ${tone * 0.84})`
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.quadraticCurveTo(x + (rand() - 0.5) * 8, length * 0.5, x + (rand() - 0.5) * 14, length - width / 2)
    ctx.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.flipY = false
  texture.anisotropy = 4
  return texture
}

export interface Mane {
  mesh: THREE.Mesh
  /** Stride phase (0..1): the hair lifts and settles twice per stride. */
  setPhase(phase: number): void
  dispose(): void
}

/**
 * @param flowing  true for a mane streaming at speed; false for the short, neat mane of a dressage horse
 * @param warm     brown lights in the hair (a bay) rather than neutral ones (a black)
 */
export function buildMane(horse: THREE.BufferGeometry, environment: THREE.Texture, flowing: boolean, warm: boolean): Mane {
  // how far the hair is blown back along the crest, relative to how far it hangs
  const SWEEP = flowing ? 0.6 : 0.12
  const scale = flowing ? 1 : 0.5
  const rest = horse.attributes.position.array as Float32Array // first keyframe of the gait
  const canon = horse.attributes.rest.array as Float32Array    // the pose anatomy is defined in
  const deltas = (horse.morphAttributes.position ?? []).map(a => a.array as Float32Array)
  const tris = horse.index!.array
  const normal = vertexNormals(canon, tris)
  const frameCount = deltas.length
  const vertex = (frame: number, v: number, out: THREE.Vector3) =>
    out.set(rest[v * 3] + deltas[frame][v * 3], rest[v * 3 + 1] + deltas[frame][v * 3 + 1], rest[v * 3 + 2] + deltas[frame][v * 3 + 2])

  // crest: mid-line vertices on top of the neck, poll → withers. The mesh's mid-line zig-zags
  // by a unit or two, so each crest point is the average of its neighbours, pulled onto x = 0.
  const ridge: number[] = []
  for (let v = 0; v < canon.length / 3; v++) {
    const x = canon[v * 3], y = canon[v * 3 + 1], z = canon[v * 3 + 2]
    if (Math.abs(x) < 2.6 && normal[v * 3 + 1] > 0.2 && y > 125 && z > 27 && z < 104) ridge.push(v)
  }
  ridge.sort((a, b) => canon[b * 3 + 2] - canon[a * 3 + 2])
  const CREST = 16
  const crest = Array.from({ length: CREST }, (_, i) => i)
  const scratch = new THREE.Vector3()
  const at = (frame: number, i: number, out: THREE.Vector3) => {
    const centre = (i / (CREST - 1)) * (ridge.length - 1)
    const from = Math.max(0, Math.round(centre) - 2), to = Math.min(ridge.length - 1, Math.round(centre) + 2)
    out.set(0, 0, 0)
    for (let k = from; k <= to; k++) out.add(vertex(frame, ridge[k], scratch))
    out.divideScalar(to - from + 1).setX(0)
    return out
  }

  // stations at equal arc length in the rest pose, remembered as (segment, fraction)
  const p = new THREE.Vector3(), q = new THREE.Vector3()
  const cumulative = [0]
  for (let i = 1; i < crest.length; i++) cumulative.push(cumulative[i - 1] + at(0, crest[i], p).distanceTo(at(0, crest[i - 1], q)))
  const total = cumulative[cumulative.length - 1]
  const stations = Array.from({ length: STATIONS }, (_, i) => {
    const d = (i / (STATIONS - 1)) * total
    let seg = 1
    while (seg < crest.length - 1 && cumulative[seg] < d) seg++
    return { seg, t: (d - cumulative[seg - 1]) / (cumulative[seg] - cumulative[seg - 1]) }
  })
  const lengthAt = (s: number) => scale * THREE.MathUtils.lerp(9, 24, THREE.MathUtils.smoothstep(s, 0, 0.3)) * (1 - 0.45 * THREE.MathUtils.smoothstep(s, 0.75, 1))

  // crest frame at a station: origin, tangent towards the withers, and the direction the hair lies in
  const origin = new THREE.Vector3(), tangent = new THREE.Vector3(), hair = new THREE.Vector3()
  const side = new THREE.Vector3(1, 0, 0)
  const frameAt = (frame: number, i: number) => {
    const { seg, t } = stations[i]
    at(frame, crest[seg - 1], p); at(frame, crest[seg], q)
    origin.lerpVectors(p, q, t)
    const a = stations[Math.max(0, i - 1)], b = stations[Math.min(STATIONS - 1, i + 1)]
    at(frame, crest[a.seg - 1], p).lerp(at(frame, crest[a.seg], q), a.t)
    tangent.copy(at(frame, crest[b.seg - 1], q).lerp(at(frame, crest[b.seg], hair), b.t)).sub(p).normalize()
    hair.crossVectors(tangent, side).normalize().addScaledVector(tangent, SWEEP).normalize()
  }

  // fit to the neck: how far out is the skin where each hair point will lie?
  const skinAt = (y: number, z: number) => {
    let best = -Infinity
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3
      const ay = rest[a + 1] - y, az = rest[a + 2] - z, by = rest[b + 1] - y, bz = rest[b + 2] - z, cy = rest[c + 1] - y, cz = rest[c + 2] - z
      const s1 = ay * bz - az * by, s2 = by * cz - bz * cy, s3 = cy * az - cz * ay
      if (!((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0))) continue
      const sum = s1 + s2 + s3
      if (sum !== 0) best = Math.max(best, (rest[a] * s2 + rest[b] * s3 + rest[c] * s1) / sum)
    }
    return best
  }
  const lateral = new Float32Array(STATIONS * (ROWS + 1))
  for (let i = 0; i < STATIONS; i++) {
    frameAt(0, i)
    const length = lengthAt(i / (STATIONS - 1))
    let previous = 0.4
    for (let k = 0; k <= ROWS; k++) {
      const u = k / ROWS
      p.copy(origin).addScaledVector(hair, u * length)
      const skin = k === 0 ? -0.6 : skinAt(p.y, p.z)
      previous = Number.isFinite(skin) ? Math.max(previous, skin + 1.0 + 1.3 * u) : previous
      lateral[i * (ROWS + 1) + k] = previous
    }
  }

  const count = STATIONS * (ROWS + 1)
  const frames = Array.from({ length: frameCount }, (_, f) => {
    const out = new Float32Array(count * 3)
    for (let i = 0; i < STATIONS; i++) {
      frameAt(f, i)
      const length = lengthAt(i / (STATIONS - 1))
      for (let k = 0; k <= ROWS; k++) {
        const v = i * (ROWS + 1) + k
        p.copy(origin).addScaledVector(hair, (k / ROWS) * length)
        out[v * 3] = p.x + lateral[v]; out[v * 3 + 1] = p.y; out[v * 3 + 2] = p.z
      }
    }
    return out
  })

  const geometry = new THREE.BufferGeometry()
  const uv = new Float32Array(count * 2), index: number[] = []
  for (let i = 0; i < STATIONS; i++) {
    for (let k = 0; k <= ROWS; k++) {
      const v = i * (ROWS + 1) + k
      uv[v * 2] = i / (STATIONS - 1); uv[v * 2 + 1] = k / ROWS
      if (i < STATIONS - 1 && k < ROWS) index.push(v, v + ROWS + 1, v + 1, v + 1, v + ROWS + 1, v + ROWS + 2)
    }
  }
  geometry.setIndex(index)
  geometry.setAttribute('position', new THREE.BufferAttribute(frames[0], 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  geometry.morphAttributes.position = frames.map(f => {
    const d = new Float32Array(f.length)
    for (let i = 0; i < d.length; i++) d[i] = f[i] - frames[0][i]
    return new THREE.BufferAttribute(d, 3)
  })
  geometry.morphTargetsRelative = true

  const map = strandTexture(warm)
  const phase = { value: 0 }
  const material = new THREE.MeshStandardMaterial({
    map, alphaTest: 0.5, side: THREE.DoubleSide,
    roughness: 0.5, metalness: 0, envMap: environment, envMapIntensity: 0.9,
  })
  material.onBeforeCompile = shader => {
    shader.uniforms.uPhase = phase
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPhase;')
      .replace('#include <morphtarget_vertex>', /* glsl */ `#include <morphtarget_vertex>
        float lift = uv.y * uv.y * (0.55 + 0.45 * sin(uv.x * 9.0));
        float wave = sin(6.2831853 * (2.0 * uPhase - uv.x * 0.9));
        transformed += vec3(1.5 + 1.1 * wave, 1.2 * wave, -0.8 * wave) * lift * ${flowing ? '1.0' : '0.3'};`)
  }

  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  return {
    mesh,
    setPhase: value => { phase.value = value },
    dispose: () => { geometry.dispose(); material.dispose(); map.dispose() },
  }
}
