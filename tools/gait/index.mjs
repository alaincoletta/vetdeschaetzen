// Which movement the hero performs:  GAIT=piaffe|passage|gallop npm run landmarks
import { frames as gallop } from '../landmarks/glb.mjs';

const name = process.env.GAIT || 'passage';
let gait;
if (name === 'gallop') {
  // the model's own 15 keyframes; ~395 units of ground covered per stride
  gait = { name, style: 'gallop', frames: gallop, period: 1.08, travel: 395, slim: 1 };
} else {
  const { gaits, SLIM } = await import('./dressage.mjs');
  if (!gaits[name]) throw new Error(`unknown gait "${name}" (piaffe | passage | gallop)`);
  gait = { name, style: 'dressage', frames: gaits[name].frames(), period: gaits[name].period, travel: gaits[name].travel, slim: SLIM };
}
export { gait };
