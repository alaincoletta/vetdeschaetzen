// Minimal reader for public/models/Horse.glb: one mesh, 15 morph targets, no rig.
// Exposes every keyframe as absolute vertex positions on the *welded* mesh (the file
// splits vertices along colour seams; welding them back gives the closed surface).
import fs from 'node:fs';

const buf = fs.readFileSync(new URL('../../public/models/Horse.glb', import.meta.url));
const jsonLength = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString());
const bin = buf.subarray(20 + jsonLength + 8);

function accessor(i) {
  const a = json.accessors[i], view = json.bufferViews[a.bufferView];
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const Type = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
  const read = { 5126: 'getFloat32', 5123: 'getUint16', 5125: 'getUint32' }[a.componentType];
  const stride = view.byteStride || size * Type.BYTES_PER_ELEMENT;
  const dv = new DataView(bin.buffer, bin.byteOffset + (view.byteOffset || 0) + (a.byteOffset || 0));
  const out = new Type(a.count * size);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < size; c++) out[k * size + c] = dv[read](k * stride + c * Type.BYTES_PER_ELEMENT, true);
  return out;
}

const prim = json.meshes[0].primitives[0];
const base = accessor(prim.attributes.POSITION);
const targets = prim.targets.map(t => accessor(t.POSITION));
const index = accessor(prim.indices);
const count = base.length / 3;

// weld coincident vertices
const seen = new Map(), weld = new Int32Array(count), rep = [];
for (let i = 0; i < count; i++) {
  const key = [0, 1, 2].map(c => base[i * 3 + c].toFixed(2)).join(',');
  if (!seen.has(key)) { seen.set(key, rep.length); rep.push(i); }
  weld[i] = seen.get(key);
}

/** Number of welded vertices. */
export const N = rep.length;
/** Keyframe k = base + target k (target 0 is the rest pose). One Float32Array of xyz per keyframe. */
export const frames = targets.map(t => {
  const out = new Float32Array(N * 3);
  for (let w = 0; w < N; w++) for (let c = 0; c < 3; c++) out[w * 3 + c] = base[rep[w] * 3 + c] + t[rep[w] * 3 + c];
  return out;
});
/** Triangles over welded vertices. */
export const triangles = Int32Array.from(index, i => weld[i]);
