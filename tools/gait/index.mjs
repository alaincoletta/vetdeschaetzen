// Which gait the hero performs. `GAIT=gallop npm run landmarks` brings the original back.
import { frames as gallop } from '../landmarks/glb.mjs';

const name = process.env.GAIT || 'piaffe';
let gait;
if (name === 'gallop') {
  // the model's own 15 keyframes; ~395 units of ground covered per stride
  gait = { name, frames: gallop, period: 1.08, travel: 395 };
} else if (name === 'piaffe') {
  const { frames, PERIOD } = await import('./piaffe.mjs');
  gait = { name, frames, period: PERIOD, travel: 0 };
} else {
  throw new Error(`unknown gait "${name}" (piaffe | gallop)`);
}
export { gait };
