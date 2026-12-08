// What the horse meets along its lap: the dressage boards it piaffes beside, a show-jumping
// oxer, and a cross-country fence standing in water. Everything is placed by distance along
// the lap and slid past the horse, which itself never leaves the origin.
import * as THREE from 'three'

export interface Course {
  lap: number
  arena: number
  oxer: number
  log: number
  water: [number, number]
}

// The scene is lit mostly by the sun, with only a faint sky light (see world.ts), so
// everything here carries a little of its own colour as emission, as the sand does.
const paint = (color: string, roughness = 0.85, glow = 0.32) =>
  new THREE.MeshStandardMaterial({ color, roughness, emissive: color, emissiveIntensity: glow })

function box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
  mesh.position.set(x, y + h / 2, z)
  mesh.castShadow = true
  return mesh
}

/** A pole lying across the track. */
function pole(length: number, radius: number, material: THREE.Material, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 14), material)
  mesh.rotation.z = Math.PI / 2
  mesh.position.set(0, y, z)
  mesh.castShadow = true
  return mesh
}

function spiral(dark: string, light: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64; canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = dark
  ctx.fillRect(0, 0, 64, 64)
  ctx.strokeStyle = light
  ctx.lineWidth = 9
  for (let i = -64; i < 128; i += 32) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 64, 64); ctx.stroke() }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(1, 14)
  return texture
}

/**
 * The oxer from the Rolex Grand Prix in Geneva: four grey stone pillars on stepped plinths, a
 * gilded figure on each, dark rails wound with a lighter band, and conifers at the foot.
 * (Built lower than a Grand Prix fence, to the height this horse's jump clears.)
 */
function oxer(environment: THREE.Texture): THREE.Group {
  const group = new THREE.Group()
  const stone = paint('#8d9299', 0.95), stoneDark = paint('#787d85', 0.95)
  const gold = new THREE.MeshStandardMaterial({ color: '#e2b23a', roughness: 0.3, metalness: 1, envMap: environment, envMapIntensity: 1.4, emissive: '#6b4a08', emissiveIntensity: 0.5 })
  const rail = new THREE.MeshStandardMaterial({ map: spiral('#2a1d17', '#6d5540'), roughness: 0.6, emissive: '#2a1d17', emissiveIntensity: 0.4 })
  const green = paint('#3f6b3a', 1, 0.28), greenDark = paint('#2f5631', 1, 0.28)
  const HALF = 178, SPREAD = 36, TOP = 118
  for (const x of [HALF, -HALF]) {
    for (const z of [-SPREAD, SPREAD]) {
      group.add(
        box(48, 20, 48, stoneDark, x, 0, z), box(38, 14, 38, stone, x, 20, z),
        box(26, 96, 26, stone, x, 34, z), box(34, 8, 34, stoneDark, x, 130, z),
      )
      // a gilded lion, seated, facing the approach: haunches, forelegs, chest, mane, head, muzzle, ears
      const figure = new THREE.Group()
      const ball = (r: number, sx: number, sy: number, sz: number, y: number, dz: number) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), gold); m.scale.set(sx, sy, sz); m.position.set(0, y, dz); m.castShadow = true; return m }
      const chest = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.4, 17, 10), gold)
      chest.position.set(0, 11, -2); chest.rotation.x = 0.16; chest.castShadow = true
      const legs = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 12, 8), gold)
      legs.position.set(0, 6, -6)
      figure.add(ball(6.5, 1.1, 0.95, 1.25, 6, 4), legs, chest, ball(5.6, 1.05, 1.1, 0.9, 20, -1), ball(4.2, 1, 1, 1, 22.5, -4.5), ball(2.3, 1, 0.85, 1.2, 21, -8.5))
      for (const ex of [2.8, -2.8]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(1.4, 3, 6), gold); ear.position.set(ex, 27, -3.5); figure.add(ear) }
      figure.position.set(x, 138, z)
      group.add(figure)
    }
    // conifers standing outside the wings, and low planting around the plinths
    for (const [dx, dz, r, h] of [[44, -SPREAD - 6, 24, 104], [52, SPREAD + 18, 17, 68]] as const) {
      const tree = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), dz < 0 ? green : greenDark)
      tree.position.set(x + Math.sign(x) * dx, h / 2, dz)
      tree.castShadow = true
      group.add(tree)
    }
    for (const dz of [-SPREAD - 34, 0, SPREAD + 40]) {
      const shrub = new THREE.Mesh(new THREE.SphereGeometry(15, 9, 7), greenDark)
      shrub.scale.y = 0.7
      shrub.position.set(x + Math.sign(x) * 22, 8, dz)
      group.add(shrub)
    }
  }
  const length = HALF * 2 - 20
  group.add(pole(length, 5, rail, TOP, -SPREAD), pole(length, 5, rail, TOP - 36, -SPREAD), pole(length, 5, rail, TOP - 72, -SPREAD), pole(length, 5, rail, TOP, SPREAD))
  return group
}

/**
 * A cross-country fence standing in the water: a big log on two stumps with brush along the
 * top, flagged as every cross-country fence is — red on the horse's right, white on its left.
 */
function logFence(): THREE.Group {
  const group = new THREE.Group()
  const bark = paint('#5b4432', 1, 0.3), cut = paint('#b08c5c', 0.9), brush = paint('#3d5f36', 1, 0.28)
  const flagPole = paint('#e9e4d8', 0.7)
  for (const x of [118, -118]) {
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(19, 23, 64, 12), bark)
    stump.position.set(x, 32, 0)
    stump.castShadow = true
    group.add(stump)
  }
  const log = pole(310, 17, bark, 78, 0)
  group.add(log)
  for (const x of [155.2, -155.2]) {
    const end = new THREE.Mesh(new THREE.CircleGeometry(16.5, 14), cut)
    end.rotation.y = Math.sign(x) * Math.PI / 2
    end.position.set(x, 78, 0)
    group.add(end)
  }
  for (let i = 0; i < 15; i++) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(11 + (i % 3) * 2, 26 + (i % 4) * 5, 6), brush)
    tuft.position.set(-140 + i * 20, 94 + ((i * 7) % 5) + tuft.geometry.parameters.height / 2 - 14, ((i % 3) - 1) * 4)
    group.add(tuft)
  }
  // the horse travels towards +z with its left towards +x
  for (const [x, color] of [[172, '#f4f1ea'], [-172, '#c8242b']] as const) {
    group.add(box(3, 150, 3, flagPole, x, 0, 0))
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(26, 20), new THREE.MeshStandardMaterial({ color, roughness: 0.8, emissive: color, emissiveIntensity: 0.35, side: THREE.DoubleSide }))
    flag.rotation.y = Math.PI / 2
    flag.position.set(x, 138, -14)
    group.add(flag)
  }
  return group
}

/** The water: a shallow pond with a soft outline, lying just over the sand. */
function pond(length: number, environment: THREE.Texture): THREE.Group {
  const group = new THREE.Group()
  const outline = (grow: number) => {
    const near = 330 + grow, far = -560 - grow, half = length / 2 + grow, r = 150
    const shape = new THREE.Shape()
    shape.moveTo(far + r, -half)
    shape.lineTo(near - r, -half); shape.quadraticCurveTo(near, -half, near, -half + r)
    shape.lineTo(near, half - r); shape.quadraticCurveTo(near, half, near - r, half)
    shape.lineTo(far + r, half); shape.quadraticCurveTo(far, half, far, half - r)
    shape.lineTo(far, -half + r); shape.quadraticCurveTo(far, -half, far + r, -half)
    const geometry = new THREE.ShapeGeometry(shape, 10)
    geometry.rotateX(-Math.PI / 2) // shape (x, y) → ground (x, -z)
    return geometry
  }
  const wet = new THREE.Mesh(outline(26), new THREE.MeshStandardMaterial({ color: '#8e7a57', roughness: 0.6, transparent: true, opacity: 0.6, depthWrite: false }))
  wet.position.y = 0.6
  wet.receiveShadow = true
  const water = new THREE.Mesh(outline(0), new THREE.MeshStandardMaterial({
    color: '#2f5560', roughness: 0.12, metalness: 0, envMap: environment, envMapIntensity: 0.55,
    transparent: true, opacity: 0.8, depthWrite: false, emissive: '#1d3a42', emissiveIntensity: 0.3,
  }))
  water.position.y = WATER_DEPTH
  water.receiveShadow = true
  water.renderOrder = 1
  group.add(wet, water)
  return group
}
/** How deep the water stands over the sand: fetlock-deep. */
export const WATER_DEPTH = 11

/** The long side of a dressage arena: low white boards and a letter. */
function arena(): THREE.Group {
  const group = new THREE.Group()
  const white = paint('#f6f1e7', 0.8, 0.4)
  for (let i = -1; i <= 4; i++) group.add(box(5, 30, 286, white, -470, 2, i * 300))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f6f1e7'; ctx.fillRect(0, 0, 128, 128)
  ctx.fillStyle = '#17232b'; ctx.font = '700 92px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText('E', 64, 70)
  const face = new THREE.CanvasTexture(canvas)
  face.colorSpace = THREE.SRGBColorSpace
  const letter = new THREE.Mesh(new THREE.BoxGeometry(34, 52, 34), [white, white, white, white, white, white].map((m, i) => (i === 0 ? new THREE.MeshStandardMaterial({ map: face, roughness: 0.8, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.4 }) : m)))
  letter.position.set(-520, 26, 150)
  letter.castShadow = true
  group.add(letter)
  return group
}

export class Track {
  readonly group = new THREE.Group()
  private readonly items: { object: THREE.Object3D; at: number }[] = []
  private readonly lap: number

  constructor(course: Course, groundY: number, environment: THREE.Texture) {
    this.lap = course.lap
    this.group.position.y = groundY
    const place = (object: THREE.Object3D, at: number) => { this.items.push({ object, at }); this.group.add(object) }
    place(arena(), course.arena)
    place(oxer(environment), course.oxer)
    place(pond(course.water[1] - course.water[0], environment), (course.water[0] + course.water[1]) / 2)
    place(logFence(), course.log)
    this.travel(0)
  }

  /** Slide everything to where it stands once the horse has covered `distance`. */
  travel(distance: number) {
    const here = ((distance % this.lap) + this.lap) % this.lap
    for (const { object, at } of this.items) {
      let z = at - here
      if (z < -this.lap / 2) z += this.lap
      if (z > this.lap / 2) z -= this.lap
      object.position.z = z
    }
  }

  dispose() {
    this.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      o.geometry.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.map?.dispose(); m.dispose() }
    })
    this.group.removeFromParent()
  }
}
