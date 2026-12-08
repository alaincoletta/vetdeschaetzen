// Per-keyframe skeletal landmarks recovered from the horse's skin
// (see tools/landmarks/build.mjs). Sampling interpolates linearly between
// keyframes exactly as the skin does, so bones and skin stay locked.
import * as THREE from 'three'
import data from './landmarks.json'

const { frames, names, points } = data as { frames: number; names: string[]; points: number[][] }

export class Landmarks {
  private readonly index = new Map(names.map((n, i) => [n, i]))
  private readonly current = new Float32Array(names.length * 3)

  constructor() {
    const rest = new Float32Array(frames)
    rest[0] = 1
    this.sample(rest)
  }

  /** Blend the keyframes by `weights` (one per keyframe), exactly as the skin's morph targets are blended. */
  sample(weights: ArrayLike<number>) {
    this.current.fill(0)
    for (let k = 0; k < frames; k++) {
      const w = weights[k]
      if (w === 0) continue
      const o = k * 3
      for (let i = 0; i < names.length; i++) {
        const p = points[i]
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
