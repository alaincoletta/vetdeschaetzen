// Per-keyframe skeletal landmarks recovered from the horse's skin
// (see tools/landmarks/build.mjs). Sampling interpolates linearly between
// keyframes exactly as the skin does, so bones and skin stay locked.
import * as THREE from 'three'
import data from './landmarks.json'

const { frames, names, points } = data as { frames: number; names: string[]; points: number[][] }

export const FRAME_COUNT = frames

const blend = { keys: [0, 0, 0, 0], weights: [0, 0, 0, 0] }

/**
 * Catmull–Rom weights over the four keyframes around `phase` (0..1 of a stride).
 * The keyframes are only 15 poses; blending them linearly makes every limb change
 * speed abruptly at each one. A cubic through the neighbours keeps velocities
 * continuous, and since it is still a weighted sum of poses it drives the morph
 * targets and the skeleton landmarks identically.
 */
export function strideBlend(phase: number): { keys: number[]; weights: number[] } {
  const f = (((phase % 1) + 1) % 1) * frames
  const k = Math.floor(f) % frames, t = f - Math.floor(f), t2 = t * t, t3 = t2 * t
  for (let j = 0; j < 4; j++) blend.keys[j] = (k - 1 + j + frames) % frames
  blend.weights[0] = -0.5 * t3 + t2 - 0.5 * t
  blend.weights[1] = 1.5 * t3 - 2.5 * t2 + 1
  blend.weights[2] = -1.5 * t3 + 2 * t2 + 0.5 * t
  blend.weights[3] = 0.5 * t3 - 0.5 * t2
  return blend
}

export class Landmarks {
  private readonly index = new Map(names.map((n, i) => [n, i]))
  private readonly current = new Float32Array(names.length * 3)

  constructor() {
    this.sample(0)
  }

  /** Pose for a position in the stride, `phase` in 0..1, using the same blend as the skin. */
  sample(phase: number) {
    const { keys, weights } = strideBlend(phase)
    this.current.fill(0)
    for (let i = 0; i < names.length; i++) {
      const p = points[i]
      for (let j = 0; j < 4; j++) {
        const w = weights[j], o = keys[j] * 3
        this.current[i * 3] += p[o] * w
        this.current[i * 3 + 1] += p[o + 1] * w
        this.current[i * 3 + 2] += p[o + 2] * w
      }
    }
  }

  get(name: string, target: THREE.Vector3): THREE.Vector3 {
    const i = this.index.get(name)
    if (i === undefined) throw new Error(`unknown landmark ${name}`)
    return target.fromArray(this.current, i * 3)
  }

  /** Raw keyframe value, used for one-off rest-pose measurements. */
  at(name: string, frame: number, target = new THREE.Vector3()): THREE.Vector3 {
    const i = this.index.get(name)
    if (i === undefined) throw new Error(`unknown landmark ${name}`)
    return target.fromArray(points[i], frame * 3)
  }
}
