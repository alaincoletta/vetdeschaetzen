// Per-keyframe skeletal landmarks recovered from the horse's skin
// (see tools/landmarks/build.mjs). Sampling interpolates linearly between
// keyframes — exactly what the morph targets do — so bones and skin stay locked.
import * as THREE from 'three'
import data from './landmarks.json'

const { frames, names, points } = data as { frames: number; names: string[]; points: number[][] }

export const FRAME_COUNT = frames

export class Landmarks {
  private readonly index = new Map(names.map((n, i) => [n, i]))
  private readonly current = new Float32Array(names.length * 3)

  constructor() {
    this.sample(0, 0)
  }

  /** Blend keyframe `frame` towards the next one by `alpha` (0..1). */
  sample(frame: number, alpha: number) {
    const a = ((frame % frames) + frames) % frames
    const b = (a + 1) % frames
    for (let i = 0; i < names.length; i++) {
      const p = points[i]
      for (let k = 0; k < 3; k++) {
        const u = p[a * 3 + k]
        this.current[i * 3 + k] = u + (p[b * 3 + k] - u) * alpha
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
