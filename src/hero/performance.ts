// The loop the horse performs, cut from three clips (see tools/gait):
//
//   piaffe, piaffe, piaffe · strike off · three strides · a show-jumping oxer ·
//   three strides, the last of them into water · a cross-country fence standing in the
//   water · out of the water, back to the piaffe.
//
// A clip is a run of cage keyframes; the performance says, for any moment, which keyframes
// are showing and how strongly (the skin's morph targets and the skeleton's landmarks are
// both driven by those weights), and how fast the ground is passing.
import clips from './clips.json'

/** Seconds per stride: a show-jumping canter. */
const STRIDE = 0.74
/** Seconds from the last stride before a fence to the first stride after it. */
const JUMP = 1.14
const SPEED = clips.gallop.travel / STRIDE
const PIAFFES = 3
const STRIDES = 3

type ClipName = 'piaffe' | 'gallop' | 'jump'
interface Segment {
  clip: ClipName
  /** where in the clip this segment begins, in keyframes */
  from: number
  /** keyframes per second */
  rate: number
  duration: number
  /** ground speed, units per second */
  speed: number
  /** seconds over which it blends in from the segment before it */
  fade: number
  start: number
}

const gallopRate = clips.gallop.count / STRIDE
const jumpRate = (clips.jump.count - 1) / JUMP
// The jump leaves the gallop at keyframe 12 and hands it back at keyframe 6, so the strides
// between fences run from 6 round to 12: a landing stride, then the counted ones.
const TAKEOFF = 12, LANDING = 6
const toTakeoff = ((TAKEOFF - LANDING) / clips.gallop.count) * STRIDE

const plan: Omit<Segment, 'start'>[] = [
  { clip: 'piaffe', from: 0, rate: clips.piaffe.count / clips.piaffe.period, duration: PIAFFES * clips.piaffe.period, speed: 0, fade: 0.55 },
  { clip: 'gallop', from: TAKEOFF, rate: gallopRate, duration: STRIDES * STRIDE, speed: SPEED, fade: 0.45 },
  { clip: 'jump', from: 0, rate: jumpRate, duration: JUMP, speed: SPEED, fade: 0.05 },
  { clip: 'gallop', from: LANDING, rate: gallopRate, duration: toTakeoff + STRIDES * STRIDE, speed: SPEED, fade: 0.05 },
  { clip: 'jump', from: 0, rate: jumpRate, duration: JUMP, speed: SPEED, fade: 0.05 },
  { clip: 'gallop', from: LANDING, rate: gallopRate, duration: toTakeoff + STRIDE, speed: SPEED, fade: 0.05 },
]
const segments: Segment[] = plan.map(s => ({ ...s, start: 0 }))
let clock = 0
for (const s of segments) { s.start = clock; clock += s.duration }

export const DURATION = clock
export const KEYFRAMES = clips.frames

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }
const wrap = (t: number) => ((t % DURATION) + DURATION) % DURATION

function locate(t: number) {
  let i = segments.length - 1
  while (i > 0 && segments[i].start > t) i--
  const segment = segments[i], previous = segments[(i + segments.length - 1) % segments.length]
  const blend = segment.fade > 0 ? smooth((t - segment.start) / segment.fade) : 1
  return { segment, previous, local: t - segment.start, blend }
}

/** Catmull–Rom over the four keyframes around `local` seconds into a segment, added to `out` with weight `w`. */
function add(segment: Segment, local: number, w: number, out: Float32Array) {
  const clip = clips[segment.clip], cyclic = segment.clip !== 'jump'
  const at = segment.from + local * segment.rate
  const position = cyclic ? at : Math.min(clip.count - 1, Math.max(0, at))
  const k = Math.floor(position), t = position - k, t2 = t * t, t3 = t2 * t
  const weights = [-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1, -1.5 * t3 + 2 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2]
  for (let j = 0; j < 4; j++) {
    const key = k - 1 + j
    const index = cyclic ? ((key % clip.count) + clip.count) % clip.count : Math.min(clip.count - 1, Math.max(0, key))
    out[clip.start + index] += weights[j] * w
  }
}

/** Fill `out` (one weight per keyframe of every clip) with the pose at time `t`, in seconds. */
export function pose(t: number, out: Float32Array) {
  const { segment, previous, local, blend } = locate(wrap(t))
  out.fill(0)
  add(segment, local, blend, out)
  // while one segment fades in, the one before it plays on underneath
  if (blend < 1) add(previous, previous.duration + local, 1 - blend, out)
}

/** Ground speed at time `t`, in units per second. */
export function speed(t: number): number {
  const { segment, previous, blend } = locate(wrap(t))
  return previous.speed + (segment.speed - previous.speed) * blend
}

// distance covered since the start of the loop, tabulated once
const STEP = 1 / 240
const odometer = new Float32Array(Math.ceil(DURATION / STEP) + 2)
for (let i = 1; i < odometer.length; i++) odometer[i] = odometer[i - 1] + speed((i - 0.5) * STEP) * STEP

export function distance(t: number): number {
  const x = wrap(t) / STEP, i = Math.floor(x)
  return odometer[i] + (odometer[i + 1] - odometer[i]) * (x - i)
}

/** Ground covered by one whole loop. */
export const LAP = distance(DURATION - 1e-6)

const apex = (index: number) => distance(segments[index].start + JUMP * (clips.jump.takeoff + clips.jump.landing) / 2)
const second = apex(4)
/** Where things stand along the lap, as distance from the start of the loop. */
export const COURSE = {
  lap: LAP,
  /** the piaffe happens here */
  arena: 0,
  /** the show-jumping fence */
  oxer: apex(2),
  /** the cross-country fence, and the water it stands in */
  log: second,
  water: [second - 1.6 * clips.gallop.travel, second + 0.95 * clips.gallop.travel] as [number, number],
}
