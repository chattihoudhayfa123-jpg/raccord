/** Mesures sur le son : tempo, blancs, volume perçu. Fonctions pures ; `measure` (dsp.ts) les lance dans un worker. */

/** Un canal, ou plusieurs de même longueur. */
export type Pcm = Float32Array | Float32Array[]
type F32 = Float32Array<ArrayBuffer>
const list = (p: Pcm) => (Array.isArray(p) ? p : [p])
export function toMono(p: Pcm): Float32Array {
  const c = list(p)
  if (c.length === 1) return c[0]
  const o = new Float32Array(c[0].length)
  for (const d of c) for (let i = 0; i < o.length; i++) o[i] += d[i] / c.length
  return o
}
/** Transformée de Fourier rapide sur place (taille puissance de 2). */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1
    for (; j & b; b >>= 1) j ^= b
    j ^= b
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, tw = twiddle(len)
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const wr = tw[2 * k], wi = tw[2 * k + 1], a = i + k, b = a + h, xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
    }
  }
}
const twiddles = new Map<number, Float64Array>()
function twiddle(len: number) {
  let t = twiddles.get(len)
  if (!t) { t = new Float64Array(len); for (let k = 0; k < len >> 1; k++) { t[2 * k] = Math.cos(2 * Math.PI * k / len); t[2 * k + 1] = -Math.sin(2 * Math.PI * k / len) } twiddles.set(len, t) }
  return t
}
/** Réduit la cadence d'un facteur entier après avoir coupé les aigus qui se replieraient. */
export function decimate(d: Float32Array, k: number, taps = 24 * k): F32 {
  const h = new Float64Array(taps + 1), m = taps / 2, fc = 0.46 / k, n = Math.floor(d.length / k), out = new Float32Array(n)
  let sum = 0
  for (let i = 0; i <= taps; i++) { const x = i - m; h[i] = (x ? Math.sin(2 * Math.PI * fc * x) / (Math.PI * x) : 2 * fc) * (0.42 + 0.5 * Math.cos(Math.PI * x / m) + 0.08 * Math.cos(2 * Math.PI * x / m)); sum += h[i] }
  for (let i = 0; i < n; i++) {
    const c = i * k
    let s = h[m] * d[c]
    for (let j = 1; j <= m; j++) s += h[m + j] * ((d[c - j] ?? 0) + (d[c + j] ?? 0))
    out[i] = s / sum
  }
  return out
}
/** Son stéréo 48 kHz → mono 16 kHz, pour la reconnaissance de la parole. */
export const to16k = (p: Pcm) => decimate(toMono(p), 3)

// ---- Rythme.
export interface Beats { bpm: number; /** Instants des temps, en secondes. */ beats: number[]; /** Premiers temps de chaque mesure à 4 temps (estimés). */ strong: number[]; /** De 0 (aucun rythme net) à 1. */ sure: number }
export function detectBeats(pcm: Pcm, rate = 48000): Beats {
  const none: Beats = { bpm: 0, beats: [], strong: [], sure: 0 }
  const k = Math.max(1, Math.round(rate / 24000)), d = k > 1 ? decimate(toMono(pcm), k, 16 * k) : toMono(pcm), sr = rate / k
  const N = 1024, hop = Math.round(sr / 100), fps = sr / hop, frames = Math.floor((d.length + N / 2) / hop)
  if (frames < 3 * fps) return none
  // 1. Flux spectral : ce qui apparaît d'une image à l'autre, bande par bande.
  const B = 36, edges = Array.from({ length: B + 1 }, (_, b) => Math.max(b + 1, Math.round(40 * (10000 / 40) ** (b / B) * N / sr)))
  for (let b = 1; b <= B; b++) edges[b] = Math.max(edges[b], edges[b - 1] + 1)
  const re = new Float64Array(N), im = new Float64Array(N), win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), hist: Float64Array[] = [], flux = new Float64Array(frames), low = new Float64Array(frames)
  for (let f = 0; f < frames; f++) {
    const a = f * hop - N / 2
    for (let i = 0; i < N; i++) { re[i] = (d[a + i] ?? 0) * win[i]; im[i] = 0 }
    fft(re, im)
    const s = new Float64Array(B)
    for (let b = 0; b < B; b++) { let e = 0; for (let q = edges[b]; q < edges[b + 1] && q < N / 2; q++) e += Math.hypot(re[q], im[q]); s[b] = Math.log1p(e / (edges[b + 1] - edges[b]) * 4) }
    const p = hist[f - 2]
    if (p) for (let b = 0; b < B; b++) { const x = s[b] - Math.max(p[b], p[b - 1] ?? 0, p[b + 1] ?? 0); if (x > 0) { flux[f] += x; if (edges[b + 1] * sr / N < 170) low[f] += x } }
    hist.push(s)
    if (f > 2) hist[f - 3] = undefined as unknown as Float64Array
  }
  // 2. Relief : on retire la moyenne locale, puis on ramène à un écart type de 1.
  const env = new Float64Array(frames), W = Math.round(fps * 0.4)
  let acc = 0
  for (let i = -W; i < frames; i++) { acc += flux[i + W] ?? 0; acc -= flux[i - W - 1] ?? 0; if (i >= 0) env[i] = Math.max(0, flux[i] - acc / (2 * W + 1)) }
  let v = 0
  for (const x of env) v += x * x
  const sd = Math.sqrt(v / frames)
  if (!(sd > 1e-3)) return none
  for (let i = 0; i < frames; i++) env[i] = Math.min(8, env[i] / sd)
  // 3. Tempo : autocorrélation, écoutée sur plusieurs multiples de la période, avec une préférence douce autour de 120.
  const maxLag = Math.min(frames - 1, Math.round(fps * 60 / 55 * 8)), ac = new Float64Array(maxLag + 2)
  let mean = 0
  for (const x of env) mean += x / frames
  for (let l = 0; l <= maxLag; l++) { let s = 0; for (let i = l; i < frames; i++) s += (env[i] - mean) * (env[i - l] - mean); ac[l] = s / (frames - l) }
  const at = (l: number) => { const i = Math.floor(l); return i < maxLag ? ac[i] + (ac[i + 1] - ac[i]) * (l - i) : 0 }
  let bpm = 0, top = -Infinity, power = 0
  for (let t = 55; t <= 210; t += 0.1) {
    const lag = fps * 60 / t
    let s = 0, w = 0
    for (let m = 1; m <= 8 && m * lag < maxLag; m++) { s += Math.max(at(m * lag), at(m * lag - 0.5), at(m * lag + 0.5)) / Math.sqrt(m); w += 1 / Math.sqrt(m) }
    // Les demi-périodes sans rien trahissent un tempo deux fois trop rapide ou trop lent.
    const score = (s / w) * Math.exp(-0.5 * (Math.log2(t / 120) / 0.8) ** 2)
    if (score > top) { top = score; bpm = t; power = s / w }
  }
  // 4. Suite de temps la plus plausible (programmation dynamique).
  const P = fps * 60 / bpm, best = new Float64Array(frames), from = new Int32Array(frames).fill(-1), lo = Math.round(P / 2), hi = Math.round(P * 2)
  for (let i = 0; i < frames; i++) {
    let m = 0
    for (let l = lo; l <= hi && l <= i; l++) { const x = best[i - l] - 60 * Math.log(l / P) ** 2; if (x > m) { m = x; from[i] = i - l } }
    best[i] = env[i] + m
  }
  let e = frames - 1
  for (let i = Math.max(0, frames - Math.round(P * 1.2)); i < frames; i++) if (best[i] > best[e]) e = i
  const idx: number[] = []
  for (let i = e; i >= 0; i = from[i]) idx.push(i)
  idx.reverse()
  // Le flux compare à deux images plus tôt : l'attaque précède son maximum d'environ une image.
  let beats = idx.map(i => { let j = i; for (let q = Math.max(1, i - 3); q <= Math.min(frames - 2, i + 3); q++) if (flux[q] > flux[j]) j = q; const a = flux[j - 1] ?? 0, b = flux[j], c = flux[j + 1] ?? 0, r = a - 2 * b + c; return (j + (r < 0 ? 0.5 * (a - c) / r : 0)) * hop / sr + SHIFT })
  if (beats.length < 4) return none
  // 5. Tempo régulier : on cale tout sur une grille, bien plus stable qu'une détection temps par temps.
  const grid = fitGrid(beats, idx.map(i => flux[i]))
  if (grid && grid.err < 0.02) {
    bpm = 60 / grid.step
    beats = []
    for (let n = Math.ceil((-0.02 - grid.start) / grid.step); grid.start + n * grid.step < d.length / sr - 0.02; n++) beats.push(Math.max(0, grid.start + n * grid.step))
  } else { const gaps = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b); bpm = 60 / gaps[gaps.length >> 1] }
  // 6. Premier temps : celui des quatre où le grave frappe le plus.
  const hit = [0, 0, 0, 0]
  beats.forEach((t, i) => { const c = Math.round(t * fps); let m = 0, g = 0; for (let q = c - 3; q <= c + 3; q++) { m = Math.max(m, low[q] ?? 0); g = Math.max(g, flux[q] ?? 0) } hit[i % 4] += m * 3 + g })
  const count = beats.map((_, i) => i).reduce((a, i) => { a[i % 4]++; return a }, [0, 0, 0, 0]), avg = hit.map((h, i) => h / (count[i] || 1)), first = avg.indexOf(Math.max(...avg))
  return { bpm: Math.round(bpm * 100) / 100, beats, strong: beats.filter((_, i) => i % 4 === first), sure: Math.max(0, Math.min(1, power / (ac[0] || 1) * 1.6)) }
}
/** Décalage constant entre l'attaque réelle et le maximum du flux (mesuré sur des clics). */
const SHIFT = 0.002
/** Droite passant au mieux par les temps détectés, en écartant les aberrants. */
function fitGrid(t: number[], w: number[]) {
  const gaps = t.slice(1).map((b, i) => b - t[i]).sort((a, b) => a - b)
  let step = gaps[gaps.length >> 1], start = t[0], err = 1
  for (let pass = 0; pass < 6; pass++) {
    // Rang de chaque temps, compté de proche en proche pour tolérer les oublis.
    let n = Math.round((t[0] - start) / step), sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, se = 0, used = 0
    const pts: [number, number, number][] = []
    t.forEach((x, i) => { if (i) n += Math.max(1, Math.round((x - t[i - 1]) / step)); pts.push([n, x, w[i]]) })
    for (const [k, x, g] of pts) { if (pass > 1 && Math.abs(x - start - k * step) > Math.max(0.02, 0.12 * step)) continue; sw += g; sx += g * k; sy += g * x; sxx += g * k * k; sxy += g * k * x; used++ }
    const den = sw * sxx - sx * sx
    if (used < 4 || used < t.length * 0.6 || !(den > 0)) return null
    step = (sw * sxy - sx * sy) / den; start = (sy - step * sx) / sw
    for (const [k, x, g] of pts) { const r = x - start - k * step; if (Math.abs(r) <= Math.max(0.02, 0.12 * step)) se += g * r * r }
    err = Math.sqrt(se / sw)
  }
  return { start, step, err }
}

// ---- Blancs.
export interface SilenceOpts {
  /** Seuil en dB sous le niveau moyen de la parole (négatif). */ threshold?: number
  /** Durée minimale d'un blanc, en secondes. */ min?: number
  /** Marge laissée de chaque côté de la parole. */ pad?: number
}
/** Passages à couper, marges déjà retirées. */
export function detectSilences(pcm: Pcm, { threshold = -28, min = 0.5, pad = 0.1 }: SilenceOpts = {}, rate = 48000): { a: number; b: number }[] {
  const src = list(pcm), n = src[0].length, hop = Math.round(rate / 100), frames = Math.ceil(n / hop), e = new Float64Array(frames)
  // Énergie toutes les 10 ms, sans les grondements sous 90 Hz.
  for (const d of src) { const f = biquad(highpass(90, 0.7, rate)); for (let i = 0; i < n; i++) { const x = f(d[i]); e[(i / hop) | 0] += x * x / hop / src.length } }
  const db = Float64Array.from(e, (_, i) => 10 * Math.log10(((e[i - 1] ?? e[i]) + 2 * e[i] + (e[i + 1] ?? e[i])) / 4 + 1e-12)), sorted = db.slice().sort(), q = (x: number) => sorted[Math.min(frames - 1, Math.floor(x * frames))]
  const total = n / rate
  if (q(0.995) < -65) return total >= min ? [{ a: 0, b: total }] : []
  // Niveau de la parole : moyenne des moments forts, à moins de 25 dB des plus forts.
  let s = 0, c = 0
  for (const x of db) if (x > q(0.99) - 25) { s += 10 ** (x / 10); c++ }
  const level = 10 * Math.log10(s / c), floor = q(0.05)
  // Prise bruyante : le seuil passe au-dessus du bruit de fond, tant qu'il reste nettement sous la voix.
  let thr = level + threshold
  if (floor + 5 > thr) thr = Math.min(floor + 5, level - 9)
  const on = Array.from(db, x => x > thr), runs: { a: number; b: number; on: boolean }[] = []
  on.forEach((x, i) => { const l = runs[runs.length - 1]; if (l?.on === x) l.b = i + 1; else runs.push({ a: i, b: i + 1, on: x }) })
  // Un clic isolé de moins de 50 ms ne compte pas comme de la parole.
  const joined: typeof runs = []
  runs.forEach((r, i) => {
    const prev = runs[i - 1], next = runs[i + 1], tick = r.on && r.b - r.a < 5 && (!prev || prev.b - prev.a > 15) && (!next || next.b - next.a > 15), l = joined[joined.length - 1], state = r.on && !tick
    if (l?.on === state) l.b = r.b; else joined.push({ a: r.a, b: r.b, on: state })
  })
  return joined.filter(r => !r.on && (r.b - r.a) / 100 >= min).map(r => ({ a: r.a ? r.a / 100 + pad : 0, b: r.b === frames ? total : r.b / 100 - pad })).filter(r => r.b - r.a > 0.04)
}

// ---- Volume perçu, selon ITU-R BS.1770-4 (LUFS).
type Coef = [b0: number, b1: number, b2: number, a1: number, a2: number]
function biquad([b0, b1, b2, a1, a2]: Coef) { let z1 = 0, z2 = 0; return (x: number) => { const y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y } }
function highpass(f: number, q: number, rate: number): Coef { const k = Math.tan(Math.PI * f / rate), a0 = 1 + k / q + k * k; return [1 / a0, -2 / a0, 1 / a0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0] }
/** Filtre K : tête (aigus relevés de 4 dB) puis coupe-bas. */
function weighting(rate: number) {
  const k = Math.tan(Math.PI * 1681.974450955533 / rate), q = 0.7071752369554196, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, a0 = 1 + k / q + k * k
  const shelf: Coef = [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
  const h = highpass(38.13547087602444, 0.5003270373238773, rate)
  // La norme garde un numérateur 1, -2, 1 sans normalisation.
  const f = biquad(shelf), p = biquad([1, -2, 1, h[3], h[4]])
  return (x: number) => p(f(x))
}
/** Volume intégré en LUFS ; -Infinity si tout est silencieux. */
export function loudness(pcm: Pcm, rate = 48000): number {
  const src = list(pcm), n = src[0].length, hop = Math.round(rate / 10), steps = Math.floor(n / hop), e = new Float64Array(steps)
  for (const d of src) { const k = weighting(rate); for (let i = 0; i < steps * hop; i++) { const y = k(d[i]); e[(i / hop) | 0] += y * y / hop } }
  // Blocs de 400 ms qui se recouvrent aux trois quarts. Un son plus court forme un seul bloc.
  const blocks: number[] = []
  if (steps < 4) { if (steps) blocks.push(e.reduce((a, x) => a + x, 0) / steps) } else for (let i = 0; i + 4 <= steps; i++) blocks.push((e[i] + e[i + 1] + e[i + 2] + e[i + 3]) / 4)
  const lufs = (x: number) => -0.691 + 10 * Math.log10(x), avg = (b: number[]) => b.reduce((a, x) => a + x, 0) / b.length
  const loud = blocks.filter(x => lufs(x) > -70)
  if (!loud.length) return -Infinity
  const gate = lufs(avg(loud)) - 10
  return lufs(avg(loud.filter(x => lufs(x) > gate)))
}
export function peak(pcm: Pcm) { let m = 0; for (const d of list(pcm)) for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > m) m = a } return m }
/** Gain (à multiplier au volume du clip) pour atteindre `target` LUFS, sans que la crête dépasse -1 dB si elle est connue. */
export function gainFor(target: number, lufs: number, crest = 0) {
  if (!Number.isFinite(lufs)) return 1
  const g = 10 ** ((target - lufs) / 20)
  return Math.min(8, crest > 0 ? Math.min(g, Math.max(1, 10 ** (-1 / 20) / crest)) : g)
}
