// Assembles the bones into a skeleton and re-seats every bone each frame from
// the landmarks recovered from the skin. Nothing here is keyframed: joints that
// the skin does not reveal directly (shoulder, stifle, the whole spine) are
// solved from the ones it does.
import * as THREE from 'three'
import * as B from './bones'
import { merge, type Geo, type V3 } from './geom'
import clips from './clips.json'
import { Landmarks } from './landmarks'

const X = new THREE.Vector3(1, 0, 0)
const DEG = Math.PI / 180

// Segment proportions the mesh does not show directly.
// Fitted so every bone stays inside the horse's silhouette through the stride (tools/check-inside.mjs).
const SCAPULA = 40
const HUMERUS = 27
const TIBIA_FROM_HOCK = 44

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3()

/** Seat `o` so its +Y runs from `from` to `to` (stretched to fit if `rest` is given), +Z cranial. */
function seatY(o: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, rest = 0) {
  _y.subVectors(to, from)
  const len = _y.length()
  _y.divideScalar(len)
  _z.crossVectors(X, _y).normalize()
  _x.crossVectors(_y, _z)
  if (rest > 0) _y.multiplyScalar(len / rest)
  o.matrix.makeBasis(_x, _y, _z).setPosition(from)
  o.matrixWorldNeedsUpdate = true
}

/** Seat `o` so its +Z points along `dir` (stretched by `stretch`), +Y dorsal. */
function seatZ(o: THREE.Object3D, origin: THREE.Vector3, dir: THREE.Vector3, stretch = 1) {
  _z.copy(dir).normalize()
  _y.crossVectors(_z, X).normalize()
  _x.crossVectors(_y, _z)
  o.matrix.makeBasis(_x, _y, _z.multiplyScalar(stretch)).setPosition(origin)
  o.matrixWorldNeedsUpdate = true
}

type LegId = 'LF' | 'RF' | 'LH' | 'RH'

interface Leg {
  id: LegId
  hind: boolean
  l: number
  hoof: THREE.Mesh; p2: THREE.Mesh; p1: THREE.Mesh; cannon: THREE.Mesh; joint: THREE.Mesh
  lower: THREE.Mesh; upper: THREE.Mesh; scapula?: THREE.Mesh; calcaneus?: THREE.Mesh
  rest: { p2: number; p1: number; cannon: number; lower: number; upper: number; calcaneus: number }
  // solved joints, kept for the plate's region read-out
  foot: THREE.Vector3; fetlock: THREE.Vector3; mid: THREE.Vector3; high: THREE.Vector3; root: THREE.Vector3
}

// Vertebral formula of the horse: C7 T18 L6 S5, plus the bony part of the tail.
const COUNTS = { c: 7, t: 18, l: 6, s: 5, cd: 15 }
const TOTAL = COUNTS.c + COUNTS.t + COUNTS.l + COUNTS.s + COUNTS.cd
/** Control landmarks along the column and the vertebra index each one sits on. */
const SPINE_KNOTS: [string, number][] = [
  ['c1', 0], ['c2', 1], ['c3', 2], ['c4', 3], ['c5', 4], ['c6', 5], ['c7', 6],
  ['t1', 7], ['t3', 9], ['t6', 12], ['t10', 16], ['t14', 20], ['t18', 24],
  ['l3', 27], ['l6', 30], ['s3', 33], ['s5', 35],
  ['cd3', 38], ['cd6', 41], ['cd9', 44], ['cd12', 47], ['cd15', 50],
]

// Spinous process length and caudal lean (degrees from vertical, standing) for T1…T18:
// the long, swept-back processes of T3–T8 are what make the withers.
const T_SPINE = [7, 13, 18.5, 22.5, 23.5, 20.5, 17.5, 15, 12, 10, 8.5, 8, 7.8, 7.6, 7.5, 7.5, 7.5, 7.5]
const T_LEAN = [5, 15, 25, 32, 36, 38, 38, 36, 32, 27, 21, 15, 10, 5, 0, -4, -6, -8]
// Ribs 1…18: half-width of the hoop, height (in the standing horse) at which the bony rib ends,
// caudal sweep and how much of the hoop is bone before the costal cartilage takes over.
const RIB_WIDTH = [5.5, 8.5, 11.5, 14, 16, 17.5, 19, 20, 20.8, 21.3, 21.5, 21.5, 21.2, 20.6, 19.8, 18.8, 17.5, 16]
const RIB_END_Y = [95, 91, 88, 86, 85, 84.5, 84.5, 85, 87, 89.5, 92, 95, 98, 101, 104.5, 108, 111.5, 115]
const RIB_SWEEP = [-5, 0, 4, 8, 11, 14, 17, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40]
const RIB_ARC = [155, 155, 155, 155, 155, 155, 155, 152, 146, 140, 135, 130, 126, 122, 118, 115, 112, 110]

export interface Anchor { label: string; detail: string; position: THREE.Vector3 }

export class Skeleton {
  readonly root = new THREE.Group()
  readonly anchors: Anchor[] = []
  /** The head's frame (origin at the poll, +Z rostral, +Y dorsal, +X left), rigid with the skull. */
  get head(): THREE.Matrix4 { return this.skull.matrix }
  /** Centre of each hoof's bearing surface, for anything that needs to know where the feet land. */
  readonly soles = Array.from({ length: 4 }, () => new THREE.Vector3())

  private readonly legs: Leg[] = []
  private readonly vertebrae: THREE.Mesh[] = []
  private readonly spacing: number[] = []
  private readonly knots = SPINE_KNOTS.map(() => new THREE.Vector3())
  private readonly column = Array.from({ length: TOTAL }, () => new THREE.Vector3())
  private readonly skull: THREE.Mesh
  private readonly pelvis: THREE.Mesh
  private readonly sternum: THREE.Mesh
  private readonly sternumLen: number
  private readonly material: THREE.Material
  private readonly v = Array.from({ length: 24 }, () => new THREE.Vector3())
  private readonly axial: Record<'skull' | 'neck' | 'withers' | 'back' | 'loins' | 'pelvis', THREE.Vector3>
  private readonly lm = new Landmarks()

  constructor(material: THREE.Material) {
    this.material = material
    const anchor = (label: string, detail: string) => { const position = new THREE.Vector3(); this.anchors.push({ label, detail, position }); return position }
    this.axial = {
      skull: anchor('Skull', 'Cheek teeth · sinuses · TMJ'),
      neck: anchor('Cervical spine', 'C1 – C7'),
      withers: anchor('Withers', 'Dorsal spinous processes T3 – T8'),
      back: anchor('Thoracic spine', 'Spinous processes · ribs'),
      loins: anchor('Lumbar spine', 'L1 – L6'),
      pelvis: anchor('Pelvis', 'Sacroiliac · hip joint'),
    }

    this.skull = this.add(B.skull(), 'skull')
    this.pelvis = this.add(B.pelvis(), 'pelvis')
    this.sternumLen = this.lm.at('st_a', 0).distanceTo(this.lm.at('st_b', 0))
    this.sternum = this.add(B.sternum(this.sternumLen), 'sternum')
    this.buildColumn()
    this.poseAxial() // the hind limbs hang from the pelvis, so it has to be seated before they are measured
    for (const id of ['LF', 'RF', 'LH', 'RH'] as LegId[]) {
      const leg = this.buildLeg(id)
      const fore = !leg.hind
      this.legs.push(leg)
      this.anchors.push(
        { label: `${id} foot`, detail: 'Coffin bone · navicular · pastern', position: leg.foot },
        { label: `${id} fetlock`, detail: fore ? 'Metacarpophalangeal joint · sesamoids' : 'Metatarsophalangeal joint · sesamoids', position: leg.fetlock },
        { label: fore ? `${id} carpus` : `${id} hock`, detail: fore ? 'Carpal joints · accessory carpal' : 'Tarsal joints · calcaneus', position: leg.mid },
        { label: fore ? `${id} elbow` : `${id} stifle`, detail: fore ? 'Humeroradial joint · olecranon' : 'Femorotibial joint · patella', position: leg.high },
        { label: fore ? `${id} shoulder` : `${id} hip`, detail: fore ? 'Scapulohumeral joint' : 'Coxofemoral joint', position: leg.root },
      )
    }
    this.poseAxial()
    for (const leg of this.legs) this.updateLeg(leg)
  }

  private add(g: Geo, name: string): THREE.Mesh {
    const m = new THREE.Mesh(g, this.material)
    m.name = name
    m.matrixAutoUpdate = false
    m.frustumCulled = false
    this.root.add(m)
    return m
  }

  // ── axial skeleton ──────────────────────────────────────────────

  /** Catmull–Rom through the control landmarks, sampled at every vertebra. */
  private solveColumn() {
    const k = this.knots
    SPINE_KNOTS.forEach(([name], i) => this.lm.get('sp_' + name, k[i]))
    for (let seg = 0; seg < k.length - 1; seg++) {
      const p0 = k[Math.max(0, seg - 1)], p1 = k[seg], p2 = k[seg + 1], p3 = k[Math.min(k.length - 1, seg + 2)]
      const n0 = SPINE_KNOTS[seg][1], n1 = SPINE_KNOTS[seg + 1][1]
      for (let n = n0; n < n1 + (seg === k.length - 2 ? 1 : 0); n++) {
        const t = (n - n0) / (n1 - n0), t2 = t * t, t3 = t2 * t
        const a = -0.5 * t3 + t2 - 0.5 * t, b = 1.5 * t3 - 2.5 * t2 + 1, c = -1.5 * t3 + 2 * t2 + 0.5 * t, d = 0.5 * t3 - 0.5 * t2
        this.column[n].set(
          a * p0.x + b * p1.x + c * p2.x + d * p3.x,
          a * p0.y + b * p1.y + c * p2.y + d * p3.y,
          a * p0.z + b * p1.z + c * p2.z + d * p3.z,
        )
      }
    }
  }

  /** Room along the column for vertebra `n`: half the distance between its neighbours. */
  private pitchOf(n: number) {
    return this.column[Math.max(0, n - 1)].distanceTo(this.column[Math.min(TOTAL - 1, n + 1)]) / (n === 0 || n === TOTAL - 1 ? 1 : 2)
  }

  private cranial(n: number, target: THREE.Vector3) {
    return target.subVectors(this.column[Math.max(0, n - 1)], this.column[Math.min(TOTAL - 1, n + 1)]).normalize()
  }

  private buildColumn() {
    this.solveColumn()
    const dir = new THREE.Vector3()
    for (let n = 0; n < TOTAL; n++) {
      const spacing = this.pitchOf(n)
      const len = spacing * 0.86
      // how far this vertebra's own dorsal axis is pitched forward when the horse is in its rest pose
      this.cranial(n, dir)
      const pitch = Math.atan2(-dir.y, dir.z)
      const parts: Geo[] = []
      if (n < 7) {
        const c = n
        if (c === 0) parts.push(B.vertebra({ len: len * 0.62, r: 2.5, w: 3.8, arch: 2.6, wing: 3.6, wingLen: len * 0.6, wingDrop: 1.5 }))
        else parts.push(B.vertebra({
          len, r: 2.25, w: 3.0, arch: 2.3, facets: 1.25, wing: 2.2, wingLen: len * 0.55, wingDrop: 1.4,
          spine: [0, 3.2, 1.0, 1.0, 1.2, 2.0, 3.6][c], spineLen: c === 1 ? len * 0.9 : len * 0.4, lean: c === 1 ? 0.25 : 0,
        }))
      } else if (n < 25) {
        const t = n - 7
        parts.push(B.vertebra({ len, r: 1.9, w: 2.2, arch: 1.3, spine: T_SPINE[t], lean: T_LEAN[t] * DEG + pitch, spineLen: Math.min(len * 0.62, 2.4), wing: 1.0, wingLen: len * 0.4 }))
        const sweep = RIB_SWEEP[t] * DEG - pitch
        const down: V3 = [0, -Math.cos(sweep), -Math.sin(sweep)]
        // rib ends were measured with the back (T10) at its height in the model's own pose
        const drop = (this.column[n].y - (this.column[16].y - 125) - RIB_END_Y[t]) / Math.cos(RIB_SWEEP[t] * DEG)
        for (const l of [1, -1]) parts.push(B.rib(l, RIB_WIDTH[t] * clips.slim, drop, down, RIB_ARC[t] * DEG))
      } else if (n < 31) {
        parts.push(B.vertebra({ len, r: 2.1, w: 2.6, arch: 1.3, spine: 6.6, lean: -6 * DEG + pitch, spineLen: len * 0.66, wing: 8.5, wingLen: len * 0.5, wingDrop: 0.8, facets: 0.9 }))
      } else if (n < 36) {
        const s = n - 31
        parts.push(B.vertebra({ len: spacing * 1.02, r: 1.9 - 0.13 * s, w: 3.0 - 0.3 * s, arch: 1.2, spine: [5.4, 5.4, 5.2, 4.6, 3.4][s], lean: (14 + 4 * s) * DEG + pitch, spineLen: len * 0.6, wing: s === 0 ? 6.5 : 2.2 - 0.3 * s, wingLen: len * 0.8, wingDrop: s === 0 ? 2.5 : 0.4 }))
      } else {
        const cd = n - 36, k = 1 - cd / 15
        parts.push(B.vertebra({ len, r: 0.45 + 1.0 * k, w: 0.5 + 1.0 * k, arch: cd < 4 ? 0.7 : 0.01, spine: cd < 2 ? 1.4 - 0.5 * cd : 0, wing: cd < 2 ? 0.7 : 0, wingLen: len * 0.5 }))
      }
      this.spacing.push(this.pitchOf(n))
      this.vertebrae.push(this.add(merge(parts), n < 7 ? `C${n + 1}` : n < 25 ? `T${n - 6}` : n < 31 ? `L${n - 24}` : n < 36 ? `S${n - 30}` : `Cd${n - 35}`))
    }
  }

  // ── limbs ───────────────────────────────────────────────────────

  private buildLeg(id: LegId): Leg {
    const hind = id[1] === 'H', l = id[0] === 'L' ? 1 : -1
    const leg = {
      id, hind, l,
      rest: { p2: 1, p1: 1, cannon: 1, lower: 1, upper: 1, calcaneus: 1 },
      foot: new THREE.Vector3(), fetlock: new THREE.Vector3(), mid: new THREE.Vector3(), high: new THREE.Vector3(), root: new THREE.Vector3(),
    } as Leg
    // measure this limb's segment lengths in the rest keyframe, then model the bones to fit
    const j = this.solveLeg(leg)
    leg.rest = {
      p2: j.coffin.distanceTo(j.pastern), p1: j.pastern.distanceTo(j.fetlock), cannon: j.fetlock.distanceTo(j.cannonTop),
      lower: j.lowerEnd.distanceTo(j.high), upper: j.high.distanceTo(j.root), calcaneus: j.heel.distanceTo(j.hockPoint),
    }
    leg.hoof = this.add(B.coffinBone(hind), `${id} coffin bone`)
    leg.p2 = this.add(B.shortPastern(leg.rest.p2), `${id} short pastern`)
    leg.p1 = this.add(B.longPastern(leg.rest.p1), `${id} long pastern`)
    leg.cannon = this.add(B.cannon(leg.rest.cannon, hind), `${id} cannon`)
    leg.joint = this.add(hind ? B.tarsus() : B.carpus(l), hind ? `${id} tarsus` : `${id} carpus`)
    if (hind) leg.calcaneus = this.add(B.calcaneus(leg.rest.calcaneus), `${id} calcaneus`)
    leg.lower = this.add(hind ? B.tibia(leg.rest.lower, l) : B.radiusUlna(leg.rest.lower), hind ? `${id} tibia` : `${id} radius`)
    leg.upper = this.add(hind ? B.femur(leg.rest.upper, l) : B.humerus(leg.rest.upper), hind ? `${id} femur` : `${id} humerus`)
    if (!hind) leg.scapula = this.add(B.scapula(SCAPULA, l), `${id} scapula`)
    return leg
  }

  /** Recover every joint centre of one limb from its landmarks. Returns scratch vectors. */
  private solveLeg(leg: Leg) {
    const { lm, v } = this
    const id = leg.id
    const sole = lm.get(`${id}_bottom`, v[0]), toe = lm.get(`${id}_toe`, v[1])
    const fet = lm.get(`${id}_fetlock`, v[2]), lo = lm.get(`${id}_lo`, v[3]), hi = lm.get(`${id}_hi`, v[4]), top = lm.get(`${id}_top`, v[5])

    // hoof frame: +Z to the toe, +Y out of the sole
    const fwd = v[6].subVectors(toe, sole).normalize()
    const up = v[7].crossVectors(fwd, X).normalize()
    // coffin joint sits under the coronet, behind the extensor process of P3
    const coffin = v[8].copy(sole).addScaledVector(up, 6.5).addScaledVector(fwd, leg.hind ? -0.9 : -1.5)

    // fetlock joint: just above and dorsal to the centre of the fetlock ring
    const along = v[9].subVectors(lo, fet).normalize()
    const dorsal = v[10].crossVectors(X, along).normalize()
    const fetlock = v[11].copy(fet).addScaledVector(along, 1.5).addScaledVector(dorsal, 0.6)
    const pastern = v[12].lerpVectors(coffin, fetlock, 0.36)

    // carpus / tarsus block between the two rings
    const block = v[13].subVectors(hi, lo)
    const blockLen = block.length()
    block.divideScalar(blockLen)
    const blockDorsal = v[14].crossVectors(X, block).normalize()
    // the cannon bone keeps to its own axis however the joint above it is flexed
    const cannonTop = v[15].copy(lo).addScaledVector(along, leg.hind ? -2.0 : 0.3).addScaledVector(dorsal, leg.hind ? 0.3 : 0.5)
    const lowerEnd = v[16].copy(lo).addScaledVector(block, leg.hind ? 6.4 : 0.7 * blockLen).addScaledVector(blockDorsal, leg.hind ? 0.6 : 0.4)

    const high = v[17], root = v[18], pivot = v[19], heel = v[22], hockPoint = v[23]
    if (leg.hind) {
      // calcaneus: from the plantar side of the distal tarsus to the point of the hock, which the skin shows us
      heel.copy(lo).addScaledVector(block, 0.4).addScaledVector(blockDorsal, -2.3)
      lm.get(`${id}_cal`, hockPoint)
      hockPoint.lerp(v[20].lerpVectors(lo, hi, 0.75), 0.3)
      // stifle: follow the tibia up from the hock for its known length; hip: socket of the pelvis
      high.subVectors(top, hi).normalize().multiplyScalar(TIBIA_FROM_HOCK).add(hi)
      root.set(B.HIP_SOCKET[0] * leg.l, B.HIP_SOCKET[1], B.HIP_SOCKET[2]).applyMatrix4(this.pelvis.matrix)
    } else {
      // elbow is the top ring; the shoulder is the apex of a two-bone chain hung from the
      // scapula's dorsal border, which is how the forelimb really swings (it has no bony joint to the trunk)
      high.copy(top)
      lm.get(`${id}_piv`, pivot)
      const S = SCAPULA, H = HUMERUS
      const e1 = v[20].subVectors(high, pivot)
      const d = Math.min(e1.length(), (S + H) * 0.995)
      e1.normalize()
      const e2 = v[21].crossVectors(e1, X).normalize()
      const a = (S * S - H * H + d * d) / (2 * d)
      const h = Math.sqrt(Math.max(0, S * S - a * a))
      root.copy(pivot).addScaledVector(e1, a).addScaledVector(e2, h)
    }
    return { sole, fwd, coffin, pastern, fetlock, cannonTop, lo, hi, lowerEnd, high, root, pivot, heel, hockPoint }
  }

  private updateLeg(leg: Leg) {
    const j = this.solveLeg(leg)
    seatZ(leg.hoof, j.sole, j.fwd)
    seatY(leg.p2, j.coffin, j.pastern, leg.rest.p2)
    seatY(leg.p1, j.pastern, j.fetlock, leg.rest.p1)
    seatY(leg.cannon, j.fetlock, j.cannonTop, leg.rest.cannon)
    // the small tarsal bones and talus travel with the cannon; the carpal rows share the bend between them
    seatY(leg.joint, j.lo, leg.hind ? this.v[20].subVectors(j.lo, j.fetlock).add(j.lo) : j.hi)
    seatY(leg.lower, j.lowerEnd, j.high, leg.rest.lower)
    seatY(leg.upper, j.high, j.root, leg.rest.upper)
    if (leg.scapula) seatY(leg.scapula, j.root, j.pivot)
    if (leg.calcaneus) seatY(leg.calcaneus, j.heel, j.hockPoint, leg.rest.calcaneus)
    this.soles[this.legs.indexOf(leg)].copy(j.sole)
    leg.foot.copy(j.coffin)
    leg.fetlock.copy(j.fetlock)
    leg.mid.lerpVectors(j.lo, j.hi, 0.5)
    leg.high.copy(j.high)
    leg.root.copy(j.root)
  }

  // ── per-frame ───────────────────────────────────────────────────

  /** Height of the middle of the back, for anything that wants to follow the horse up and down. */
  get height(): number { return this.axial.back.y }
  /** Height of the poll: the top of the horse, when it rears into a fence. */
  get poll(): number { return this.skull.matrix.elements[13] }

  /** Pose the skeleton from keyframe weights (see performance.ts). */
  update(weights: ArrayLike<number>) {
    this.lm.sample(weights)
    this.poseAxial()
    for (const leg of this.legs) this.updateLeg(leg)
  }

  private poseAxial() {
    const { lm, v } = this

    // skull: rigid with the head
    const o = lm.get('sk_o', v[0])
    const rostral = lm.get('sk_m', v[1]).sub(o).normalize()
    const left = lm.get('sk_l', v[2]).sub(o).normalize()
    const dorsal = v[3].crossVectors(rostral, left).normalize()
    left.crossVectors(dorsal, rostral)
    this.skull.matrix.makeBasis(left, dorsal, rostral).setPosition(o)
    this.skull.matrixWorldNeedsUpdate = true
    this.axial.skull.set(0, -5, 24).applyMatrix4(this.skull.matrix)

    // pelvis: rigid with the croup
    const po = lm.get('pv_o', v[0])
    const pz = lm.get('pv_f', v[1]).sub(po).normalize()
    const px = lm.get('pv_l', v[2]).sub(po).normalize()
    const py = v[3].crossVectors(pz, px).normalize()
    px.crossVectors(py, pz)
    this.pelvis.matrix.makeBasis(px, py, pz).setPosition(po)
    this.pelvis.matrixWorldNeedsUpdate = true
    this.axial.pelvis.set(0, -6, -4).applyMatrix4(this.pelvis.matrix)

    seatY(this.sternum, lm.get('st_b', v[0]), lm.get('st_a', v[1]), this.sternumLen)

    this.solveColumn()
    // a vertebra fills the room the column gives it: when the neck is stretched out over a fence, no gaps open
    for (let n = 0; n < TOTAL; n++) seatZ(this.vertebrae[n], this.column[n], this.cranial(n, v[0]), this.pitchOf(n) / this.spacing[n])
    this.axial.neck.copy(this.column[3])
    this.axial.withers.copy(this.column[11]).y += 9
    this.axial.back.copy(this.column[19])
    this.axial.loins.copy(this.column[28])
  }

  dispose() {
    this.root.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
  }
}
