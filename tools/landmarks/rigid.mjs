// 3x3 helpers + rigid (Kabsch via polar decomposition) fit
export const inv3 = m => { const [a, b, c, d, e, f, g, h, i] = m; const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g; const det = a * A + b * B + c * C; return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det]; };
export const T3 = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const mulv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export function polar(H) { let R = H.slice(); for (let it = 0; it < 60; it++) { const Rit = T3(inv3(R)); let diff = 0; const N = R.map((v, k) => { const n = 0.5 * (v + Rit[k]); diff += Math.abs(n - v); return n; }); R = N; if (diff < 1e-10) break; } return R; }
// returns fn p -> p' mapping points rigidly from set A (array of [x,y,z]) to set B
export function rigidFit(A, B) {
  const n = A.length; const ca = [0, 0, 0], cb = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { ca[c] += A[i][c] / n; cb[c] += B[i][c] / n; }
  const H = new Array(9).fill(0); // sum b * a^T  (R maps a->b)
  for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) H[r * 3 + c] += (B[i][r] - cb[r]) * (A[i][c] - ca[c]);
  for (const k of [0, 4, 8]) H[k] += 1e-6;
  const R = polar(H);
  let err = 0; for (let i = 0; i < n; i++) { const q = mulv(R, [A[i][0] - ca[0], A[i][1] - ca[1], A[i][2] - ca[2]]); err += (q[0] + cb[0] - B[i][0]) ** 2 + (q[1] + cb[1] - B[i][1]) ** 2 + (q[2] + cb[2] - B[i][2]) ** 2; }
  const f = p => { const q = mulv(R, [p[0] - ca[0], p[1] - ca[1], p[2] - ca[2]]); return [q[0] + cb[0], q[1] + cb[1], q[2] + cb[2]]; };
  f.rms = Math.sqrt(err / n); f.R = R; return f;
}
