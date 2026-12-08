// Sand kicked up wherever a hoof is on the ground. The puffs belong to the
// ground, so once thrown they are left behind at the pace of the gallop.
import * as THREE from 'three'

const COUNT = 220
const LIFE = 1.15

export class Dust {
  readonly points: THREE.Points
  private readonly position = new Float32Array(COUNT * 3)
  private readonly velocity = new Float32Array(COUNT * 3)
  /** x: age (seconds, negative = unused), y: size, z: opacity seed */
  private readonly state = new Float32Array(COUNT * 3)
  private readonly vigour: number
  private next = 0
  private carry = 0
  private readonly airborne: boolean[] = []

  /** @param vigour  how hard the puffs are thrown, and how big they grow (1 for sand; more for water) */
  constructor(color: THREE.Color, vigour = 1) {
    this.vigour = vigour
    const geometry = new THREE.BufferGeometry()
    this.state.fill(-1)
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage))
    geometry.setAttribute('state', new THREE.BufferAttribute(this.state, 3).setUsage(THREE.DynamicDrawUsage))
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color }, uScale: { value: 1 }, uLife: { value: LIFE } },
      vertexShader: /* glsl */ `
        attribute vec3 state;
        uniform float uScale, uLife;
        varying float vAlpha;
        void main() {
          float t = clamp(state.x / uLife, 0.0, 1.0);
          vAlpha = state.x < 0.0 ? 0.0 : state.z * smoothstep(0.0, 0.08, t) * (1.0 - t) * (1.0 - t);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = state.y * (0.45 + 1.6 * sqrt(t)) * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = vAlpha * (1.0 - smoothstep(0.15, 1.0, d));
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    })
    this.points = new THREE.Points(geometry, material)
    this.points.frustumCulled = false
    this.points.renderOrder = 2
  }

  /** `pixelsPerUnit` at unit distance: viewport height / (2·tan(fov/2)), in device pixels. */
  setScale(pixelsPerUnit: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = pixelsPerUnit
  }

  /**
   * @param soles    hoof positions
   * @param groundY  height of the going
   * @param speed    ground speed in units/s (the dust is carried backwards at this pace)
   * @param puffs    one small puff as each hoof is set down (collected work) instead of a steady spray (galloping)
   */
  update(dt: number, soles: readonly THREE.Vector3[], groundY: number, speed: number, puffs: boolean) {
    const { position: p, velocity: v, state: s } = this
    for (let i = 0; i < COUNT; i++) {
      if (s[i * 3] < 0) continue
      s[i * 3] += dt
      if (s[i * 3] > LIFE) { s[i * 3] = -1; continue }
      v[i * 3 + 1] -= 14 * dt
      const drag = Math.exp(-dt * 2.2)
      v[i * 3] *= drag; v[i * 3 + 1] *= drag
      v[i * 3 + 2] += (-speed - v[i * 3 + 2]) * (1 - Math.exp(-dt * 5))
      p[i * 3] += v[i * 3] * dt
      p[i * 3 + 1] = Math.max(groundY + 1, p[i * 3 + 1] + v[i * 3 + 1] * dt)
      p[i * 3 + 2] += v[i * 3 + 2] * dt
    }
    this.carry += dt * 46
    const budget = Math.floor(this.carry)
    this.carry -= budget
    soles.forEach((sole, hoof) => {
      const height = sole.y - groundY
      let n: number
      if (!puffs) {
        // galloping: a hoof on the ground keeps throwing sand behind it
        n = Math.round(budget * (1 - THREE.MathUtils.smoothstep(height, 3.5, 9)))
      } else {
        // collected: one small puff as each hoof is set down
        const landed = this.airborne[hoof] && height < 4.5
        if (height > 7) this.airborne[hoof] = true
        if (landed) this.airborne[hoof] = false
        n = landed ? 7 : 0
      }
      const kick = (puffs ? 0.45 : 1) * this.vigour
      for (let k = 0; k < n; k++) {
        const i = this.next
        this.next = (this.next + 1) % COUNT
        p[i * 3] = sole.x + (Math.random() - 0.5) * 9
        p[i * 3 + 1] = groundY + 1 + Math.random() * 3
        p[i * 3 + 2] = sole.z - 2 - Math.random() * 8
        v[i * 3] = (Math.random() - 0.5) * 34 * kick
        v[i * 3 + 1] = (16 + Math.random() * 42) * kick
        v[i * 3 + 2] = puffs ? -speed + (Math.random() - 0.5) * 22 : -speed * (0.15 + Math.random() * 0.35)
        s[i * 3] = 0
        s[i * 3 + 1] = (16 + Math.random() * 22) * this.vigour
        s[i * 3 + 2] = 0.16 + Math.random() * 0.2
      }
    })
    const g = this.points.geometry
    g.attributes.position.needsUpdate = true
    g.attributes.state.needsUpdate = true
  }

  dispose() {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose()
  }
}
