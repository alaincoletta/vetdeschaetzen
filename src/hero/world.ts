// Everything around the horse: a low morning sun, a sand gallop sliding past,
// a rail and a far treeline for parallax. The horse itself never travels —
// the world does.
import * as THREE from 'three'

export const PALETTE = {
  zenith: new THREE.Color('#5f9bcb'),
  haze: new THREE.Color('#c9dde8'),
  horizon: new THREE.Color('#f8e7d2'),
  sand: new THREE.Color('#dccdb1'),
  sun: new THREE.Color('#fff0d8'),
}

/** Direction the light travels *from* (towards the sun). */
export const SUN_DIRECTION = new THREE.Vector3(0.55, 0.62, 0.56).normalize()

const GROUND_TILE = 640
const POSTS = 44
const POST_GAP = 300
const TREELINE_LENGTH = 26000
const TREELINE_REPEAT = 5

function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Tileable sand: soft tonal drifts, grit, and the scuffs and hoofprints of earlier gallops. */
function sandTexture(): THREE.CanvasTexture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const rand = mulberry(7)

  // periodic value noise
  const lattice = (n: number) => { const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rand(); return g }
  const octaves = [8, 16, 64, 256].map(n => ({ n, g: lattice(n) }))
  const noise = (o: { n: number; g: Float32Array }, u: number, v: number) => {
    const x = u * o.n, y = v * o.n, x0 = Math.floor(x), y0 = Math.floor(y)
    const fx = x - x0, fy = y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy)
    const at = (i: number, j: number) => o.g[(((j % o.n) + o.n) % o.n) * o.n + (((i % o.n) + o.n) % o.n)]
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy
  }
  const img = ctx.createImageData(size, size)
  const base = PALETTE.sand.clone().convertLinearToSRGB()
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size
      const drift = noise(octaves[0], u, v) * 0.5 + noise(octaves[1], u, v) * 0.3 + noise(octaves[2], u, v) * 0.2
      const grit = noise(octaves[3], u, v) + (rand() - 0.5) * 0.35
      const k = 0.86 + drift * 0.18 + (grit - 0.5) * 0.11
      const i = (y * size + x) * 4
      img.data[i] = Math.min(255, base.r * 255 * k * 1.01)
      img.data[i + 1] = Math.min(255, base.g * 255 * k)
      img.data[i + 2] = Math.min(255, base.b * 255 * k * 0.97)
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  // hoofprints and scuffs, drawn wrapped so the tile stays seamless
  const stamp = (draw: (x: number, y: number) => void, x: number, y: number) => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy)
  }
  for (let i = 0; i < 150; i++) {
    const x = rand() * size, y = rand() * size, r = 5 + rand() * 6, a = rand() * 0.5 - 0.25
    stamp((px, py) => {
      ctx.save(); ctx.translate(px, py); ctx.rotate(a)
      ctx.fillStyle = 'rgba(92, 70, 44, 0.22)'
      ctx.beginPath(); ctx.ellipse(0, 0, r, r * 1.15, 0, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = 'rgba(255, 244, 222, 0.20)'
      ctx.beginPath(); ctx.ellipse(r * 0.25, -r * 0.5, r * 0.9, r * 0.5, 0, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    }, x, y)
  }
  for (let i = 0; i < 2600; i++) {
    const x = rand() * size, y = rand() * size, r = 0.6 + rand() * 1.6
    ctx.fillStyle = rand() > 0.5 ? 'rgba(80, 60, 38, 0.28)' : 'rgba(255, 248, 232, 0.30)'
    stamp((px, py) => { ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill() }, x, y)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  return tex
}

/** A band of woodland on the horizon: overlapping crowns in three receding, hazier layers. */
function treelineTexture(): THREE.CanvasTexture {
  const w = 2048, h = 128
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')!
  const rand = mulberry(23)
  const layer = (top: string, bottom: string, baseline: number, height: number, crowns: number) => {
    const fill = ctx.createLinearGradient(0, baseline - height, 0, h)
    fill.addColorStop(0, top); fill.addColorStop(1, bottom)
    ctx.fillStyle = fill
    ctx.fillRect(0, baseline, w, h - baseline)
    // a slow swell so the wood is not one level hedge, then individual crowns of uneven size
    const phase = rand() * 6.28, phase2 = rand() * 6.28
    for (let i = 0; i < crowns; i++) {
      const x = rand() * w, u = (x / w) * Math.PI * 2
      const swell = 0.55 + 0.25 * Math.sin(u * 2 + phase) + 0.2 * Math.sin(u * 5 + phase2)
      const r = (0.18 + 0.3 * rand() * rand()) * height
      const y = baseline - (rand() ** 0.7) * height * swell
      for (const dx of [-w, 0, w]) {
        ctx.beginPath(); ctx.ellipse(x + dx, y, r * (1 + 0.5 * rand()), r, 0, 0, Math.PI * 2); ctx.fill()
        ctx.fillRect(x + dx - r, y, r * 2, baseline - y)
      }
    }
  }
  ctx.filter = 'blur(1.2px)'
  layer('rgba(176, 194, 200, 0.55)', 'rgba(170, 188, 190, 0.55)', 74, 34, 260)
  ctx.filter = 'blur(0.8px)'
  layer('rgba(140, 163, 164, 0.8)', 'rgba(132, 154, 150, 0.8)', 90, 30, 300)
  ctx.filter = 'blur(0.5px)'
  layer('rgba(108, 133, 126, 0.92)', 'rgba(98, 121, 110, 0.92)', 106, 24, 340)
  ctx.filter = 'none'
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  return tex
}

export class World {
  readonly group = new THREE.Group()
  readonly sun: THREE.DirectionalLight
  private readonly sky: THREE.Mesh
  private environment?: THREE.WebGLRenderTarget

  private readonly sand: THREE.CanvasTexture
  private readonly trees: THREE.CanvasTexture
  private readonly posts: THREE.InstancedMesh
  private readonly disposables: { dispose(): void }[] = []
  private travelled = 0
  private readonly m = new THREE.Matrix4()

  /** @param arena  true for a dressage arena (low white boards close by) rather than a gallop with a far rail */
  constructor(scene: THREE.Scene, groundY: number, arena: boolean) {
    scene.fog = new THREE.Fog(PALETTE.horizon, 1100, 5200)

    // sky
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(9000, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: { uZenith: { value: PALETTE.zenith }, uHaze: { value: PALETTE.haze }, uHorizon: { value: PALETTE.horizon }, uSun: { value: SUN_DIRECTION }, uSunColor: { value: PALETTE.sun } },
        vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uZenith, uHaze, uHorizon, uSun, uSunColor;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            // the banner only ever sees the lowest slice of sky, so the whole gradient is spent there
            float h = clamp(d.y / 0.36, 0.0, 1.0);
            vec3 col = mix(uHorizon, uHaze, smoothstep(0.0, 0.30, h));
            col = mix(col, uZenith, smoothstep(0.18, 1.0, h));
            float glow = pow(max(dot(d, uSun), 0.0), 6.0);
            col += uSunColor * glow * 0.18;
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        side: THREE.BackSide, depthWrite: false, fog: false,
      }),
    )
    sky.renderOrder = -10
    this.sky = sky
    sky.frustumCulled = false
    this.group.add(sky)
    this.disposables.push(sky.geometry, sky.material)

    // light
    // the sky itself lights the scene (see `bake`); the hemisphere only lifts the deepest shadows
    const hemi = new THREE.HemisphereLight('#dcecf7', '#b79e7a', 0.35)
    this.sun = new THREE.DirectionalLight(PALETTE.sun, 3.6)
    this.sun.position.copy(SUN_DIRECTION).multiplyScalar(900).add(new THREE.Vector3(0, 80, 0))
    this.sun.target.position.set(0, 80, 0)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    const cam = this.sun.shadow.camera
    cam.left = -330; cam.right = 330; cam.top = 300; cam.bottom = -300; cam.near = 300; cam.far = 1600
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.6
    this.sun.shadow.radius = 5
    this.group.add(hemi, this.sun, this.sun.target)

    // ground
    this.sand = sandTexture()
    const extent = 16000
    this.sand.repeat.set(extent / GROUND_TILE, extent / GROUND_TILE)
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(extent, extent),
      // with only a faint hemisphere light in the scene, the sand supplies its own skylight
      new THREE.MeshStandardMaterial({ map: this.sand, roughness: 1, metalness: 0, emissive: '#ffffff', emissiveMap: this.sand, emissiveIntensity: 0.42 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = groundY
    ground.receiveShadow = true
    this.group.add(ground)
    this.disposables.push(ground.geometry, ground.material, this.sand)

    const white = new THREE.MeshStandardMaterial({ color: '#f6f1e7', roughness: 0.8, emissive: '#f6f1e7', emissiveIntensity: 0.4 })
    let postGeo: THREE.BufferGeometry, railGeo: THREE.BufferGeometry
    if (arena) {
      // the long side of a dressage arena: low white boards, each a few metres long
      postGeo = new THREE.BoxGeometry(5, 30, POST_GAP - 14)
      railGeo = new THREE.BoxGeometry(9, 3, POSTS * POST_GAP)
      this.posts = new THREE.InstancedMesh(postGeo, white, POSTS)
      this.posts.position.set(-470, groundY + 17, 0)
      const feet = new THREE.Mesh(railGeo, white)
      feet.position.set(-470, groundY + 1.5, 0)
      this.group.add(feet)
    } else {
      // rail on the far side of the gallop
      const railX = -1150
      postGeo = new THREE.BoxGeometry(5, 104, 5)
      this.posts = new THREE.InstancedMesh(postGeo, white, POSTS)
      this.posts.position.set(railX, groundY + 52, 0)
      railGeo = new THREE.BoxGeometry(4, 7, POSTS * POST_GAP)
      for (const y of [98, 58]) {
        const rail = new THREE.Mesh(railGeo, white)
        rail.position.set(railX + 5, groundY + y, 0)
        this.group.add(rail)
      }
    }
    this.posts.frustumCulled = false
    this.group.add(this.posts)
    this.disposables.push(postGeo, railGeo, white)

    // treeline
    this.trees = treelineTexture()
    this.trees.repeat.set(TREELINE_REPEAT, 1)
    const treeMat = new THREE.MeshBasicMaterial({ map: this.trees, transparent: true, fog: false, depthWrite: false, opacity: 0.55 })
    const treeGeo = new THREE.PlaneGeometry(TREELINE_LENGTH, 300)
    const treeline = new THREE.Mesh(treeGeo, treeMat)
    treeline.rotation.y = Math.PI / 2
    treeline.position.set(-6200, groundY + 150, 0)
    treeline.renderOrder = -5
    this.group.add(treeline)
    this.disposables.push(treeGeo, treeMat, this.trees)

    scene.add(this.group)
    this.advance(0)
  }

  /**
   * Image-based lighting from this very sky and sand, for the horse alone: it picks up the
   * cool light from above and the warm bounce from the ground, as it would outdoors.
   * (The sand keeps its simpler lighting: applied to a flat plane, the probe only greys it.)
   */
  bake(renderer: THREE.WebGLRenderer): THREE.Texture {
    const probe = new THREE.Scene()
    const sky = new THREE.Mesh(this.sky.geometry, this.sky.material)
    const sand = new THREE.Mesh(new THREE.CircleGeometry(8000, 24), new THREE.MeshBasicMaterial({ color: PALETTE.sand.clone().multiplyScalar(0.9) }))
    sand.rotation.x = -Math.PI / 2
    sand.position.y = -90
    probe.add(sky, sand)
    const pmrem = new THREE.PMREMGenerator(renderer)
    this.environment = pmrem.fromScene(probe, 0, 10, 20000)
    pmrem.dispose()
    sand.geometry.dispose()
    sand.material.dispose()
    return this.environment.texture
  }

  /** Slide the world backwards by `distance` (model units) under the horse. */
  advance(distance: number) {
    this.travelled += distance
    this.sand.offset.y = -((this.travelled / GROUND_TILE) % 1)
    this.trees.offset.x = -((this.travelled / (TREELINE_LENGTH / TREELINE_REPEAT)) % 1)
    const span = POSTS * POST_GAP
    for (let i = 0; i < POSTS; i++) {
      const z = ((((i * POST_GAP - this.travelled) % span) + span) % span) - span / 2
      this.posts.setMatrixAt(i, this.m.makeTranslation(0, 0, z))
    }
    this.posts.instanceMatrix.needsUpdate = true
  }

  dispose() {
    for (const d of this.disposables) d.dispose()
    this.environment?.dispose()
    this.group.removeFromParent()
  }
}
