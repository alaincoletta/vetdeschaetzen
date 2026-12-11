// Runs the hero: the galloping horse, the world sliding under it, and the
// hand-held detector plate that follows the pointer and shows the skeleton.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { coatMaterial, refineHorse } from './horse'
import { buildMane, type Mane } from './mane'
import { Skeleton, type Anchor } from './skeleton'
import { Radiograph } from './xray'
import { Dust } from './dust'
import { WATER_DEPTH } from './course'
import { COURSE, DURATION, KEYFRAMES, distance, pose, speed } from './performance'
import { PALETTE, World } from './world'

const COAT = 'black' as const
const GROUND_Y = -2.5
const HOLD_TIME = 2.4
/** What stands above the plate's image: bezel, handle and a little air (CSS px). */
const PLATE_HEADROOM = 44
/** The back may rise this far (a gallop's own bounce) before the camera starts to follow it. */
const LIFT_SLACK = 30
const FOV = 26
/** Eye position in the head's frame (see Skeleton.head), read off the model's eye sockets. */
const EYE = [9.5, 0, 20.6] as const

export interface PlateView {
  x: number; y: number; width: number; height: number; rotation: number
  /** true while the pointer is carrying the plate, false while it rests in its dock */
  carried: boolean
  /** 0 when live, otherwise the fraction of the held exposure still remaining */
  hold: number
  label: string
  detail: string
}

export interface HeroOptions {
  /** Element the canvas is mounted into. */
  stage: HTMLElement
  /** Element that receives pointer input and defines the hero's size. */
  container: HTMLElement
  onPlate(view: PlateView): void
  onReady?(): void
}

export class HeroEngine {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 50, 20000)
  private readonly world: World
  private readonly environment: THREE.Texture
  private readonly radiograph = new Radiograph()
  private readonly skeleton: Skeleton
  private readonly dust = new Dust(PALETTE.sand.clone().lerp(new THREE.Color('#fff6e6'), 0.45))
  private readonly canvas = document.createElement('canvas')
  private horse?: THREE.Mesh
  private mane?: Mane
  private readonly eyes = new THREE.Group()
  private readonly opts: HeroOptions
  private readonly abort = new AbortController()
  private readonly resizeObserver: ResizeObserver
  private readonly visibility: IntersectionObserver
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private readonly stacked = window.matchMedia('(max-width: 900px)')

  private width = 1
  private height = 1
  private navBottom = 0
  private raf = 0
  private last = 0
  private time = 0 // seconds into the loop (see performance.ts)
  private laps = 0
  private readonly weights = new Float32Array(KEYFRAMES)
  private readonly splash = new Dust(new THREE.Color('#f3f8fb'), 1.5)
  private readonly dry = Array.from({ length: 4 }, () => new THREE.Vector3())
  private readonly wet = Array.from({ length: 4 }, () => new THREE.Vector3())
  private readonly view = { distance: 1000, yaw: 0.2, target: new THREE.Vector3(), follow: 0.85 }
  private restHeight = 0
  private restPoll = 0
  private lift = 0
  private onScreen = true
  private disposed = false

  // plate
  private readonly plate = { x: 0, y: 0, vx: 0, vy: 0, rotation: 0, width: 300, height: 240, opacity: 0, flash: 0 }
  private readonly pointer = { x: 0, y: 0, inside: false, touch: false }
  private readonly dock = new THREE.Vector3(0, 44, 36)
  private readonly dockAt = new THREE.Vector3()
  private releaseTimer = 0
  private holdLeft = 0
  private exposeFull = false
  private placed = false
  private region: Anchor | null = null
  private regionAge = 0
  private readonly v = new THREE.Vector3()

  /** Test hook: pin the moment (`phase`: 0..1 of the loop, or `time` in seconds) and/or the plate; `distance` scales how far back the camera stands. */
  debug: { phase?: number; time?: number; distance?: number; plate?: { x: number; y: number; width?: number; height?: number } } = {}

  constructor(opts: HeroOptions) {
    this.opts = opts
    // the engine owns its canvas (and so its GL context) outright; nothing outlives dispose()
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' })
    opts.stage.append(this.canvas)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.0

    this.world = new World(this.scene, GROUND_Y)
    this.environment = this.world.bake(this.renderer)
    this.world.lay(COURSE, this.environment)
    this.skeleton = new Skeleton(this.radiograph.bone)
    this.radiograph.scene.add(this.skeleton.root)
    this.scene.add(this.dust.points, this.splash.points)
    pose(0, this.weights)
    this.skeleton.update(this.weights)
    this.restHeight = this.skeleton.height
    this.restPoll = this.skeleton.poll

    // eyes: dark, wet, and the one place on a horse that takes a sharp highlight
    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(1.55, 20, 14),
      new THREE.MeshPhysicalMaterial({ color: '#0b0706', roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMap: this.environment, envMapIntensity: 1.6 }),
    )
    for (const side of [1, -1]) {
      const e = side > 0 ? eye : eye.clone()
      e.position.set(EYE[0] * side, EYE[1], EYE[2])
      this.eyes.add(e)
    }
    this.eyes.matrixAutoUpdate = false

    const models = `${import.meta.env.BASE_URL}models/`
    Promise.all([
      new GLTFLoader().loadAsync(`${models}Horse.glb`),
      fetch(`${models}poses.bin`).then(response => response.arrayBuffer()),
    ]).then(([gltf, poses]) => {
      if (this.disposed) return
      const source = (gltf.scene.children[0] as THREE.Mesh).geometry
      const geometry = refineHorse(source, new Float32Array(poses), KEYFRAMES, COAT)
      source.dispose()
      const horse = new THREE.Mesh(geometry, coatMaterial(this.environment, COAT))
      horse.castShadow = true
      horse.receiveShadow = true
      horse.frustumCulled = false
      this.scene.add(horse)
      // the same skin, seen by the plate as soft tissue; it shares the visible horse's morph weights
      const tissue = new THREE.Mesh(geometry, this.radiograph.tissue)
      tissue.morphTargetInfluences = horse.morphTargetInfluences
      tissue.frustumCulled = false
      this.radiograph.scene.add(tissue)
      this.mane = buildMane(geometry, this.environment, false, COAT !== 'black')
      this.mane.mesh.morphTargetInfluences = horse.morphTargetInfluences
      this.scene.add(this.mane.mesh, this.eyes)
      this.horse = horse
      opts.onReady?.()
    })

    const { signal } = this.abort
    const el = opts.container
    el.addEventListener('pointermove', this.onPointer, { signal })
    el.addEventListener('pointerdown', this.onPointer, { signal })
    el.addEventListener('pointerup', this.onPointerEnd, { signal })
    el.addEventListener('pointerleave', this.onPointerEnd, { signal })
    el.addEventListener('pointercancel', this.onPointerEnd, { signal })
    el.addEventListener('click', this.onClick, { signal })
    document.addEventListener('visibilitychange', () => this.schedule(), { signal })
    this.stacked.addEventListener('change', () => this.resize(), { signal })

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(el)
    this.resizeObserver.observe(opts.stage)
    this.visibility = new IntersectionObserver(([entry]) => { this.onScreen = entry.isIntersecting; this.schedule() })
    this.visibility.observe(el)
    this.resize()
    this.schedule()
  }

  // ── input ───────────────────────────────────────────────────────

  private isPlateArea(e: Event) {
    return !(e.target instanceof Element && e.target.closest('[data-plate-ignore]'))
  }

  private readonly onPointer = (e: PointerEvent) => {
    const rect = this.opts.stage.getBoundingClientRect()
    const p = this.pointer
    p.touch = e.pointerType !== 'mouse'
    p.x = e.clientX - rect.left
    p.y = e.clientY - rect.top
    if (p.touch && e.type === 'pointermove' && e.pressure === 0) return
    // the plate lets go before any part of it, handle included, would reach the navigation bar
    const nav = this.opts.container.querySelector('header')
    const navBottom = nav ? nav.getBoundingClientRect().bottom - rect.top : 0
    this.navBottom = navBottom
    const inStage = p.x >= 0 && p.x <= this.width && p.y >= 0 && p.y <= this.height
    const top = p.y - this.plate.height / 2 - PLATE_HEADROOM
    const clearsNav = p.touch ? p.y > navBottom : top > navBottom
    p.inside = inStage && this.isPlateArea(e) && clearsNav
    window.clearTimeout(this.releaseTimer)
    this.opts.container.classList.toggle('is-carrying', p.inside)
  }

  private readonly onPointerEnd = (e: PointerEvent) => {
    const release = () => { this.pointer.inside = false; this.opts.container.classList.remove('is-carrying') }
    window.clearTimeout(this.releaseTimer)
    if (e.pointerType === 'mouse') {
      if (e.type !== 'pointerup') release()
    } else if (e.type !== 'pointerleave') {
      // a finger lifts all the time; let the plate linger where it was left
      this.releaseTimer = window.setTimeout(release, 2600)
    }
  }

  private readonly onClick = (e: MouseEvent) => {
    const rect = this.opts.stage.getBoundingClientRect()
    const y = e.clientY - rect.top
    if (!this.isPlateArea(e) || y < 0 || y > this.height || this.holdLeft > 0) return
    this.holdLeft = HOLD_TIME
    this.exposeFull = true
    this.plate.flash = 1
  }

  // ── layout ──────────────────────────────────────────────────────

  private resize() {
    const el = this.opts.stage
    const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight)
    if (this.pointer.touch && this.pointer.inside && Math.abs(w - this.width) > 8) {
      this.pointer.inside = false
      this.opts.container.classList.remove('is-carrying')
    }
    this.width = w
    this.height = h
    const nav = this.opts.container.querySelector('header')
    this.navBottom = nav ? nav.getBoundingClientRect().bottom - el.getBoundingClientRect().top : 0
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(w, h, false)
    this.radiograph.setSize(w, h, this.renderer.getPixelRatio())

    // Frame the horse: half the width on a wide banner, centred in its own stage on mobile.
    const aspect = w / h
    const isStacked = this.stacked.matches
    const wide = isStacked ? 0 : THREE.MathUtils.smoothstep(aspect, 0.75, 1.6)
    const tan = Math.tan((FOV * Math.PI) / 360)
    const span = isStacked ? 0.88 : THREE.MathUtils.lerp(0.98, 0.5, wide)
    const minVert = isStacked ? 235 : 215
    this.view.distance = Math.max(330 / (span * 2 * tan * aspect), minVert / (0.56 * 2 * tan)) * (this.debug.distance ?? 1)
    this.view.target.set(0, 86, -8)
    this.view.follow = isStacked ? 1 : THREE.MathUtils.lerp(1, 0.85, wide)
    this.camera.aspect = aspect
    // slide the picture rather than turn the camera: text sits left on desktop, below the stage on mobile
    const shiftX = isStacked ? 0 : THREE.MathUtils.lerp(0, 0.17, wide) * w
    const shiftY = (isStacked ? 0.02 : THREE.MathUtils.lerp(0.15, 0.04, wide)) * h
    this.camera.setViewOffset(w, h, -shiftX, -shiftY, w, h)
    this.camera.updateProjectionMatrix()
    // the plate's dock is a place on the page: fixed where the forelimbs stand, wherever the camera goes later
    const lift = this.lift
    this.lift = 0
    this.aim()
    this.toScreen(this.v.set(this.dock.x, isStacked ? 36 : this.dock.y, this.dock.z), this.dockAt)
    this.lift = lift
    this.aim()
    this.radiograph.reference.value = -this.v.set(0, 90, -20).applyMatrix4(this.camera.matrixWorldInverse).z
    this.dust.setScale((h * this.renderer.getPixelRatio()) / (2 * tan))
    this.splash.setScale((h * this.renderer.getPixelRatio()) / (2 * tan))

    const pw = isStacked
      ? THREE.MathUtils.clamp(Math.min(w * 0.36, h * 0.38), 134, 200)
      : THREE.MathUtils.clamp(w * 0.23, 190, 340)
    this.plate.width = Math.round(Math.min(pw, w * 0.56))
    this.plate.height = Math.round(this.plate.width * 0.8)
    if (!this.pointer.inside) { this.plate.x = this.dockAt.x; this.plate.y = this.dockAt.y }
    if (!this.raf) this.frame(performance.now())
  }

  /** Point the camera at the horse, following it up when it leaves the ground. */
  private aim() {
    const { distance: d, yaw, target, follow } = this.view, up = this.lift * follow
    this.camera.position.set(target.x + Math.cos(yaw) * d, 58 + up, target.z + Math.sin(yaw) * d)
    this.camera.lookAt(target.x, target.y + up, target.z)
    this.camera.updateMatrixWorld()
  }

  private toScreen(world: THREE.Vector3, out: THREE.Vector3) {
    out.copy(world).project(this.camera)
    out.x = (out.x + 1) * 0.5 * this.width
    out.y = (1 - out.y) * 0.5 * this.height
    return out
  }

  // ── loop ────────────────────────────────────────────────────────

  private schedule() {
    const run = this.onScreen && document.visibilityState === 'visible' && !this.disposed
    if (run && !this.raf) { this.last = 0; this.raf = requestAnimationFrame(this.tick) }
    if (!run && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0 }
  }

  private readonly tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick)
    this.frame(now)
  }

  private frame(now: number) {
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0
    this.last = now
    const still = this.reducedMotion.matches

    // where in the loop
    if (!still) {
      this.time += dt
      if (this.time >= DURATION) { this.time -= DURATION; this.laps++ }
    }
    if (this.debug.time !== undefined) this.time = this.debug.time % DURATION
    if (this.debug.phase !== undefined) this.time = (((this.debug.phase % 1) + 1) % 1) * DURATION
    const pinned = this.debug.time !== undefined || this.debug.phase !== undefined

    pose(this.time, this.weights)
    const influences = this.horse?.morphTargetInfluences
    if (influences) for (let k = 0; k < KEYFRAMES; k++) influences[k] = this.weights[k]
    this.skeleton.update(this.weights)
    this.eyes.matrix.copy(this.skeleton.head)
    this.eyes.matrixWorldNeedsUpdate = true
    this.mane?.setPhase(this.time / 1.12)

    // the ground, and whatever stands on it, comes to the horse
    const here = distance(this.time)
    this.world.travel(this.laps * COURSE.lap + here)
    if (!still) {
      // each hoof throws sand, or water where the track is flooded
      const pace = speed(this.time), surface = GROUND_Y + WATER_DEPTH
      this.skeleton.soles.forEach((sole, i) => {
        const at = here + sole.z, flooded = at > COURSE.water[0] && at < COURSE.water[1]
        this.dry[i].copy(sole); this.wet[i].copy(sole)
        ;(flooded ? this.dry[i] : this.wet[i]).y = 1e4
      })
      this.dust.update(dt, this.dry, GROUND_Y, pace, pace < 250)
      this.splash.update(dt, this.wet, surface, pace, false)
    }

    // follow the horse over its fences
    // by its back, or by its head when it rears at take-off: whichever is further from where it started
    const rise = Math.max(0, Math.max(this.skeleton.height - this.restHeight, this.skeleton.poll - this.restPoll) - LIFT_SLACK)
    this.lift = pinned ? rise : this.lift + (rise - this.lift) * (1 - Math.exp(-dt * 7))
    this.aim()

    this.movePlate(dt, still)
    this.renderer.render(this.scene, this.camera)
    if (this.horse) {
      const p = this.plate
      const mode = this.exposeFull ? 'full' : this.holdLeft > 0 ? 'hold' : 'window'
      this.exposeFull = false
      this.radiograph.render(
        this.renderer, this.camera,
        { x: p.x, y: p.y, halfW: p.width / 2, halfH: p.height / 2, radius: 7, rotation: p.rotation, opacity: p.opacity, flash: p.flash * p.flash * 0.6 },
        now / 1000, mode,
      )
    }
  }

  private movePlate(dt: number, still: boolean) {
    const p = this.plate, ptr = this.pointer
    const carried = ptr.inside
    // rest in the dock, over the forelimbs, until someone picks the plate up
    let tx = this.dockAt.x, ty = this.dockAt.y
    if (carried) {
      tx = ptr.x
      if (ptr.touch) {
        const minY = this.navBottom + p.height / 2 + 26
        const maxY = Math.max(minY, this.height - p.height / 2 - 10)
        ty = THREE.MathUtils.clamp(ptr.y - p.height * 0.62, minY, maxY)
      } else {
        ty = ptr.y // mouse cursor is the plate itself
      }
    }
    if (this.debug.plate) {
      tx = this.debug.plate.x; ty = this.debug.plate.y
      if (this.debug.plate.width) { p.width = this.debug.plate.width; p.height = this.debug.plate.height ?? p.width * 0.8 }
    }
    if (!this.placed || this.debug.plate) { p.x = tx; p.y = ty; p.vx = p.vy = 0; this.placed = true }

    // a little weight: the plate trails the hand and banks into its turns
    const k = 1 - Math.exp(-dt * (carried ? 22 : 5.5))
    const nx = p.x + (tx - p.x) * k, ny = p.y + (ty - p.y) * k
    if (dt > 0) {
      const s = 1 - Math.exp(-dt * 12)
      p.vx += ((nx - p.x) / dt - p.vx) * s
      p.vy += ((ny - p.y) / dt - p.vy) * s
    }
    p.x = nx; p.y = ny
    const bank = still || this.debug.plate ? 0 : THREE.MathUtils.clamp(p.vx * 0.00011, -0.16, 0.16) + (carried ? 0 : -0.035)
    p.rotation += (bank - p.rotation) * (1 - Math.exp(-dt * 9))
    if (this.debug.plate) p.rotation = 0
    p.opacity = this.horse ? Math.min(1, p.opacity + dt * 2.5) : 0
    p.flash = Math.max(0, p.flash - dt * 3.2)
    this.holdLeft = Math.max(0, this.holdLeft - dt)

    this.readRegion(dt)
    this.opts.onPlate({
      x: p.x, y: p.y, width: p.width, height: p.height, rotation: p.rotation, carried,
      hold: this.holdLeft / HOLD_TIME,
      label: this.region?.label ?? '',
      detail: this.region?.detail ?? '',
    })
  }

  /** Name whatever the plate is centred on, with enough stickiness that crossing limbs do not flicker. */
  private readRegion(dt: number) {
    if (this.holdLeft > 0) return
    this.regionAge += dt
    if (this.regionAge < 0.12) return
    const p = this.plate
    let best: Anchor | null = null, bestD = Infinity, currentD = Infinity
    for (const a of this.skeleton.anchors) {
      const s = this.toScreen(a.position, this.v)
      const dx = (s.x - p.x) / (p.width * 0.5), dy = (s.y - p.y) / (p.height * 0.5)
      if (Math.abs(dx) > 0.92 || Math.abs(dy) > 0.92) continue
      const d = dx * dx + dy * dy
      if (a === this.region) currentD = d
      if (d < bestD) { bestD = d; best = a }
    }
    if (best !== this.region && !(currentD < bestD * 2.2 + 0.05)) {
      this.region = best
      this.regionAge = 0
    }
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    window.clearTimeout(this.releaseTimer)
    this.abort.abort()
    this.resizeObserver.disconnect()
    this.visibility.disconnect()
    this.world.dispose()
    this.skeleton.dispose()
    this.radiograph.dispose()
    this.dust.dispose()
    this.splash.dispose()
    this.mane?.dispose()
    this.eyes.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    if (this.horse) { this.horse.geometry.dispose(); (this.horse.material as THREE.Material).dispose() }
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
