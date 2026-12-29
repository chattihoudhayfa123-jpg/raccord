/** Filtres .cube importés : gardés dans le projet, réduits à 33 niveaux et 16 bits. */
export const LUT_N = 33
export function resample(d: Float32Array, n: number, m = LUT_N) {
  if (n === m) return d
  const o = new Float32Array(m * m * m * 3), at = (r: number, g: number, b: number, c: number) => d[(b * n * n + g * n + r) * 3 + c]
  let i = 0
  for (let b = 0; b < m; b++) for (let g = 0; g < m; g++) for (let r = 0; r < m; r++) {
    const q = [r, g, b].map(v => (v / (m - 1)) * (n - 1)), a = q.map(v => Math.min(n - 2, Math.floor(v))), f = q.map((v, k) => v - a[k])
    for (let c = 0; c < 3; c++) { let s = 0; for (let k = 0; k < 8; k++) { const x = k & 1, y = (k >> 1) & 1, z = k >> 2; s += at(a[0] + x, a[1] + y, a[2] + z, c) * (x ? f[0] : 1 - f[0]) * (y ? f[1] : 1 - f[1]) * (z ? f[2] : 1 - f[2]) } o[i++] = s }
  }
  return o
}
export function packLut(d: Float32Array, n: number) {
  const r = resample(d, n), u = new Uint16Array(r.length)
  for (let i = 0; i < r.length; i++) u[i] = Math.round(Math.min(1, Math.max(0, r[i])) * 65535)
  const b = new Uint8Array(u.buffer)
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
  return btoa(s)
}
export function unpackLut(s: string) {
  const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)), u = new Uint16Array(b.buffer)
  return Float32Array.from(u, v => v / 65535)
}
