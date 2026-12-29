/**
 * Bruitages et boucles fabriqués par calcul au moment où on les demande : aucun fichier, aucun droit à payer.
 * Tout est rendu à 48 kHz, crête à -3 dB, bords adoucis. Les boucles et ambiances s'enchaînent sans raccord audible.
 */
type F32 = Float32Array<ArrayBuffer>
export interface Sfx { id: string; fr: string; en: string; cat: string; dur: number; bpm?: number; /** Rend un canal, ou deux en stéréo. */ make(): F32[] }
const SR = 48000, TAU = Math.PI * 2, PEAK = 10 ** (-3 / 20)

// ---- Atelier : bruit, oscillateurs, filtres, espace.
type Curve = number | ((t: number) => number)
const val = (c: Curve, t: number) => (typeof c === 'number' ? c : c(t))
const buf = (sec: number): F32 => new Float32Array(Math.max(1, Math.round(sec * SR)))
/** Hasard reproductible : un même bruitage sonne toujours pareil. */
function dice(seed: number) { let a = seed * 0x9e3779b9 | 0; return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function hiss(sec: number, seed: number) { const x = buf(sec), r = dice(seed); for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1; return x }
/** Bruit rose : autant d'énergie par octave (filtre de Paul Kellet). */
function pink(sec: number, seed: number) {
  const x = hiss(sec, seed)
  let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0
  for (let i = 0; i < x.length; i++) { const w = x[i]; a = 0.99886 * a + w * 0.0555179; b = 0.99332 * b + w * 0.0750759; c = 0.969 * c + w * 0.153852; d = 0.8665 * d + w * 0.3104856; e = 0.55 * e + w * 0.5329522; f = -0.7616 * f - w * 0.016898; x[i] = (a + b + c + d + e + f + g + w * 0.5362) * 0.11; g = w * 0.115926 }
  return x
}
/** Filtre à variable d'état, stable même quand la fréquence glisse. Agit sur place. */
function filter(x: F32, kind: 'lp' | 'bp' | 'hp', fc: Curve, q = 0.707) {
  let s1 = 0, s2 = 0, a1 = 0, a2 = 0, a3 = 0
  const k = 1 / q
  for (let i = 0; i < x.length; i++) {
    if (!(i & 15) && (!i || typeof fc !== 'number')) { const g = Math.tan(Math.PI * Math.min(0.46, Math.max(5, val(fc, i / SR)) / SR)); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2 }
    const v0 = x[i], v3 = v0 - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2
    x[i] = kind === 'lp' ? v2 : kind === 'bp' ? k * v1 : v0 - k * v1 - v2
  }
  return x
}
function shape(x: F32, env: (t: number) => number) { for (let i = 0; i < x.length; i++) x[i] *= env(i / SR); return x }
/** Attaque brève puis décroissance exponentielle. */
const hit = (tau: number, attack = 0.001) => (t: number) => Math.min(1, t / attack) * Math.exp(-t / tau)
const drive = (x: F32, k: number) => { for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * k) / Math.tanh(k); return x }
/** Oscillateur qui glisse ; `wave` reçoit la phase en radians. */
function osc(sec: number, f: Curve, wave: (p: number) => number = Math.sin, start = 0) { const x = buf(sec); let p = start, d = 0; for (let i = 0; i < x.length; i++) { if (!(i & 7) && (!i || typeof f !== 'number')) d = TAU * val(f, i / SR) / SR; x[i] = wave(p); p += d } return x }
/** Dent de scie sans repliement (polyBLEP). */
function saw(sec: number, f: Curve, start = 0) {
  const x = buf(sec)
  let p = start % 1, d = val(f, 0) / SR
  for (let i = 0; i < x.length; i++) {
    if (typeof f !== 'number' && !(i & 7)) d = f(i / SR) / SR
    let v = 2 * p - 1
    if (p < d) { const t = p / d; v -= t + t - t * t - 1 } else if (p > 1 - d) { const t = (p - 1) / d; v -= t * t + t + t + 1 }
    x[i] = v; p += d; if (p >= 1) p -= 1
  }
  return x
}
/** Corps qui résonne : [fréquence, force, durée de décroissance]. C'est ce qui donne bois, métal, cloche ou piano. */
function modes(sec: number, parts: [number, number, number][], attack = 0.0006, seed = 1) {
  const x = buf(sec), r = dice(seed)
  for (const [f, a, tau] of parts) {
    if (f > SR * 0.45) continue
    const w = TAU * f / SR, k = Math.exp(-1 / (tau * SR)), c = 2 * k * Math.cos(w), kk = k * k, ph = r() * TAU, n = Math.min(x.length, Math.ceil(tau * 7.5 * SR))
    let y2 = Math.sin(ph - w) / k, y1 = Math.sin(ph)
    for (let i = 0; i < n; i++) { x[i] += a * y1; const y = c * y1 - kk * y2; y2 = y1; y1 = y }
  }
  for (let i = 0, n = Math.min(x.length, Math.round(attack * SR)); i < n; i++) x[i] *= i / n
  return x
}
/** Pose un son dans un mélange : instant, niveau, place (-1 gauche, 1 droite). `loop` renvoie la fin au début. */
function put(dst: F32[], src: F32, t = 0, g = 1, pan = 0, loop = false) {
  const a = (pan + 1) * Math.PI / 4, n = dst[0].length, o = Math.round(t * SR)
  dst.forEach((d, c) => {
    const v = dst.length === 1 ? g : g * Math.SQRT2 * (c ? Math.sin(a) : Math.cos(a))
    for (let i = 0; i < src.length; i++) { let k = o + i; if (k >= n || k < 0) { if (!loop) { if (k < 0) continue; break } k = ((k % n) + n) % n } d[k] += src[i] * v }
  })
  return dst
}
/** Réverbération : huit retards qui se renvoient le son (matrice de Householder), aigus amortis à chaque tour. Les graves restent secs, sinon ils s'empâtent. */
function room(x: F32[], time: number, wet: number, { damp = 5000, pre = 0.01 } = {}): F32[] {
  const L = x[0], R = x[1] ?? x[0], n = L.length, out: F32[] = [new Float32Array(n), new Float32Array(n)], [ol, or] = out
  const len = Int32Array.from([1009, 1277, 1433, 1693, 1931, 2203, 2503, 2851], v => Math.round(v * Math.min(1.6, 0.7 + time * 0.3))), base = new Int32Array(8), pos = new Int32Array(8), lp = new Float64Array(8), y = new Float64Array(8), gain = Float64Array.from(len, l => 10 ** (-3 * l / SR / time))
  let size = 0
  for (let j = 0; j < 8; j++) { base[j] = size; size += len[j] }
  const line = new Float32Array(size), k = 1 - Math.exp(-TAU * damp / SR), cut = 1 - Math.exp(-TAU * 130 / SR), d = Math.round(pre * SR)
  let bl = 0, br = 0
  for (let i = 0; i < n; i++) {
    let l = i >= d ? L[i - d] : 0, r = i >= d ? R[i - d] : 0, sum = 0, sl = 0, sr = 0
    bl += cut * (l - bl); br += cut * (r - br); l = (l - bl) * 0.5; r = (r - br) * 0.5
    for (let j = 0; j < 8; j++) { const v = lp[j] + k * (line[base[j] + pos[j]] - lp[j]); lp[j] = v; sum += y[j] = v * gain[j] }
    sum *= 0.25
    for (let j = 0; j < 8; j++) {
      const v = y[j] - sum
      line[base[j] + pos[j]] = j & 1 ? v + r : v + l
      if (++pos[j] === len[j]) pos[j] = 0
      if (j & 1) sr += j & 2 ? -v : v; else sl += j & 2 ? -v : v
    }
    ol[i] = L[i] + sl * wet; or[i] = R[i] + sr * wet
  }
  return out
}
/** Applique un traitement comme si la boucle tournait déjà : la fin déborde naturellement sur le début. */
function around(x: F32[], fx: (x: F32[]) => F32[]) { const n = x[0].length, m = Math.min(n, 2.5 * SR); return fx(x.map(d => { const t = new Float32Array(m + n); t.set(d.subarray(n - m)); t.set(d, m); return t })).map(d => d.slice(m)) }
/** Ambiance continue : les dernières secondes rendues en trop se fondent dans les premières. */
function seamless(x: F32[], sec: number): F32[] {
  const n = Math.round(sec * SR)
  return x.map(d => { const m = d.length - n, o = d.slice(0, n); for (let i = 0; i < m; i++) { const u = i / m * Math.PI / 2; o[i] = d[i] * Math.sin(u) + d[n + i] * Math.cos(u) } return o })
}
/** Durée exacte, composante continue retirée, bords adoucis, crête à -3 dB. */
function finish(x: F32[], sec: number, fadeIn = 0.002, fadeOut = 0.02): F32[] {
  const n = Math.round(sec * SR), a = Math.max(1, Math.round(fadeIn * SR)), b = Math.max(1, Math.round(fadeOut * SR))
  let top = 0
  const out = x.map(d => {
    const o = new Float32Array(n)
    let xp = 0, y = 0
    for (let i = 0; i < n; i++) { const v = d[i] ?? 0; y = v - xp + 0.9985 * y; xp = v; o[i] = y }
    for (let i = 0; i < a && i < n; i++) o[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / a)
    for (let i = 0; i < b && i < n; i++) o[n - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / b)
    for (const v of o) if (Math.abs(v) > top) top = Math.abs(v)
    return o
  })
  if (top) for (const o of out) for (let i = 0; i < n; i++) o[i] *= PEAK / top
  return out
}
const duo = (sec: number): F32[] => [buf(sec), buf(sec)]
const note = (m: number) => 440 * 2 ** ((m - 69) / 12)
/** Lente ondulation au hasard, entre 0 et 1, pour le vent, le feu et les vagues. */
function drift(seed: number, rate: number) { const r = dice(seed), v = Array.from({ length: 256 }, () => r()); return (t: number) => { const p = t * rate, i = Math.floor(p), u = p - i, s = u * u * (3 - 2 * u); return v[i & 255] * (1 - s) + v[(i + 1) & 255] * s } }

// ---- Passages.
/** Souffle qui traverse l'écran : bande de bruit dont la hauteur et la place suivent le mouvement. */
function whoosh(sec: number, lo: number, hi: number, at: number, o: { seed: number; from?: number; to?: number; q?: number; low?: number; space?: number }) {
  const bell = (t: number) => { const u = t / sec; return u < at ? (u / at) ** 2.4 : Math.max(0, 1 - (u - at) / (1 - at)) ** 2.1 }, sweep = (t: number) => lo * (hi / lo) ** (bell(t) ** 0.7), body = sec * 1.05, out = duo(body)
  const layers: [number, number, number][] = [[1, o.q ?? 0.9, 1], [2.3, 0.7, 0.45], [0.42, 0.8, o.low ?? 0.5]]
  layers.forEach(([k, q, g], j) => {
    const x = shape(filter(pink(sec, o.seed + j), 'bp', t => sweep(t) * k, q), t => bell(t) * g * 3), w = shape(filter(pink(sec, o.seed + 20 + j), 'bp', t => sweep(t) * k, q), t => bell(t) * g * 1.2)
    const a = o.from ?? -0.7, b = o.to ?? 0.7
    for (let i = 0; i < x.length; i++) { const p = (a + (b - a) * (i / x.length) + 1) * Math.PI / 4; out[0][i] += x[i] * Math.cos(p) + w[i]; out[1][i] += x[i] * Math.sin(p) - w[i] }
  })
  return o.space ? room(out, o.space, 0.35) : out
}
/** Montée ou descente : souffle filtré et accord de dents de scie qui glissent ensemble. */
function slope(sec: number, up: boolean, seed: number, tonal: number) {
  const x = duo(sec), u = (t: number) => (up ? t / sec : 1 - t / sec), lvl = (t: number) => (up ? 0.05 + 0.95 * (t / sec) ** 1.8 : Math.min(1, t / 0.03) * (1 - t / sec) ** 1.3)
  for (const s of [-1, 1]) {
    put(x, shape(filter(hiss(sec, seed + s), 'bp', t => 250 * 30 ** u(t), 1.4), t => lvl(t) * (1 - tonal * 0.5)), 0, 0.9, s * 0.7)
    ;[0, 7, 12, 19].forEach((n, i) => put(x, shape(filter(saw(sec, t => note(38 + n) * 2 ** (u(t) * 2) * (1 + s * 0.004 * (i + 1)), i * 0.23 + (s + 1) * 0.1), 'lp', t => 200 * 28 ** u(t), 0.9), t => lvl(t) * (0.8 + 0.2 * Math.sin(TAU * (3 * t + 5 * t * u(t))))), 0, 0.24 * tonal, s * (0.3 + i * 0.18)))
  }
  return x
}
const cymbal = (sec: number, seed: number) => { const x = shape(filter(hiss(sec, seed), 'hp', 3500), t => 0.6 * Math.exp(-t / (sec * 0.22))), r = dice(seed); put([x], modes(sec, Array.from({ length: 26 }, () => [900 * 13 ** r(), 0.05, sec * (0.08 + 0.2 * r())] as [number, number, number]), 0.001, seed)); return x }

// ---- Impacts.
const thud = (sec: number, hi: number, lo: number, tau: number, fall = 0.045) => shape(osc(sec, t => lo + (hi - lo) * Math.exp(-t / fall), p => Math.sin(p) + 0.18 * Math.sin(2 * p) + 0.07 * Math.sin(3 * p)), hit(tau, 0.0015))
const crack = (sec: number, seed: number, fc: number, tau: number, q = 0.7) => shape(filter(hiss(sec, seed), 'bp', fc, q), hit(tau, 0.0004))
function braam() {
  const x = duo(4), e = (t: number) => Math.min(1, t / 0.09) * (t < 1.5 ? 1 - 0.12 * t : 0.82 * Math.exp(-(t - 1.5) / 0.6))
  for (const [n, g] of [[26, 1], [38, 0.8], [45, 0.4], [50, 0.3]] as const) for (const s of [-1, 0, 1]) put(x, shape(filter(saw(3.8, t => note(n) * (1 + s * 0.0045) * (1 - 0.02 * Math.exp(-t / 0.05)), 0.31 * (s + 2)), 'lp', t => 130 + 1500 * Math.min(1, t / 0.14) * Math.exp(-t / 0.95), 1.1), e), 0, g * 0.4, s * 0.75)
  x.forEach(d => drive(d, 1.6))
  put(x, thud(1.6, 90, 36.7, 0.7), 0, 0.7)
  return room(x, 2.6, 0.3, { damp: 2600, pre: 0.02 })
}

// ---- Interface.
const chime = (f: number, sec: number, bright = 1) => modes(sec, [[f, 1, 0.42], [f * 2.003, 0.32 * bright, 0.24], [f * 3.98, 0.2 * bright, 0.1], [f * 9.2, 0.07 * bright, 0.03]], 0.002)
const press = (seed: number, f: number, g = 1) => { const x = modes(0.09, [[f, 0.7 * g, 0.006], [f * 1.83, 0.5 * g, 0.004], [f * 3.1, 0.35 * g, 0.0025]], 0.0002, seed); return put([x], crack(0.03, seed, f * 2.2, 0.0022), 0, 0.9 * g)[0] }
/** Petite pièce autour d'un son sec : sans elle, un signal d'interface paraît collé. */
const near = (x: F32[], sec: number, wet = 0.16) => { const o = x.map(d => { const t = buf(sec); t.set(d.subarray(0, t.length)); return t }); return room(o, 0.35, wet, { damp: 6500, pre: 0.004 }) }

// ---- Machines et pellicule.
const key = (seed: number) => { const r = dice(seed), x = modes(0.16, [[210 + 60 * r(), 0.6, 0.02], [1150 + 300 * r(), 0.45, 0.011], [2700 + 700 * r(), 0.4, 0.007], [5200 + 900 * r(), 0.25, 0.004]], 0.0002, seed); put([x], crack(0.05, seed + 9, 3800, 0.004), 0, 1.1); put([x], crack(0.05, seed + 5, 1900, 0.005), 0.052 + 0.012 * r(), 0.35); return x }
function typing() { const x = duo(2.4), r = dice(41); let t = 0.02; for (let i = 0; t < 2.2; i++) { put(x, key(100 + i), t, 0.6 + 0.4 * r(), -0.35 + 0.7 * r()); t += i % 6 === 5 ? 0.24 + 0.08 * r() : 0.095 + 0.07 * r() } return near(x, 2.4, 0.12) }
/** Projecteur 16 mm : griffe et obturateur 24 fois par seconde, moteur, film qui frotte. */
function projector(sec: number) {
  const x = duo(sec), r = dice(16)
  for (let i = 0; i < sec * 24; i++) {
    const t = i / 24 + 0.0008 * (r() - 0.5), g = 0.75 + 0.35 * r()
    put(x, modes(0.05, [[620 + 40 * r(), 0.5, 0.006], [1480 + 90 * r(), 0.45, 0.005], [3300 + 300 * r(), 0.25, 0.003]], 0.0004, i + 1), t, 0.6 * g, -0.15, true); put(x, crack(0.03, 300 + i, 2300, 0.0045), t, 0.7 * g, -0.1, true); put(x, crack(0.03, 700 + i, 4200, 0.003), t + 0.019, 0.4 * g, 0.2, true)
  }
  const hum = osc(sec, 100, p => 0.5 * Math.sin(p) + 0.3 * Math.sin(2 * p + 1) + 0.22 * Math.sin(3 * p) + 0.1 * Math.sin(6 * p))
  put(x, hum, 0, 0.1)
  for (const s of [-1, 1]) { const air = seamless([filter(filter(pink(sec + 0.5, 60 + s), 'bp', 1500, 0.5), 'lp', 6000)], sec)[0]; put(x, shape(air, t => 0.8 + 0.25 * Math.sin(TAU * 2 * t)), 0, 0.42, s * 0.7) }
  return around(x, y => room(y, 0.4, 0.14, { damp: 3500 }))
}
/** Bobine qu'on rembobine : moteur qui s'emballe, puis l'amorce qui fouette. */
function reel() {
  const x = duo(3), sp = (t: number) => Math.min(1, 0.15 + t / 1.4) * (t > 2.3 ? Math.exp(-(t - 2.3) / 0.25) : 1), r = dice(5)
  put(x, shape(filter(saw(2.9, t => 60 + 330 * sp(t)), 'lp', t => 400 + 1500 * sp(t), 1.5), t => 0.24 * sp(t)), 0, 1, -0.1)
  put(x, shape(filter(pink(2.9, 6), 'bp', t => 700 + 3200 * sp(t), 1.2), t => 1.1 * sp(t) * (0.75 + 0.25 * Math.sin(TAU * (6 * t + 9 * t * t)))), 0, 1, 0.15)
  for (let t = 1.7; t < 2.85; t += 0.045 + (t > 2.3 ? (t - 2.3) * 0.16 : 0)) put(x, crack(0.05, 40 + Math.round(t * 99), 1700 + 600 * r(), 0.008), t, 0.75 * (t > 2.3 ? 0.9 : 0.6), 0.25)
  return near(x, 3, 0.14)
}
function vinyl(sec: number) {
  const x = seamless([pink(sec + 1, 70), pink(sec + 1, 71)].map(d => shape(filter(filter(d, 'hp', 60), 'lp', 5200), () => 0.09)), sec), r = dice(33)
  for (let i = 0; i < sec * 26; i++) { const big = r() < 0.05, f = 1100 + 5200 * r(); put(x, crack(0.02, 900 + i, f, big ? 0.0016 : 0.0006, 1.2), r() * sec, (big ? 0.45 : 0.09 + 0.2 * r() ** 3), r() * 1.2 - 0.6, true) }
  // Le même défaut revient à chaque tour (33 tours : 1,8 s).
  for (let t = 0.4; t < sec; t += 1.8) { put(x, crack(0.03, 7, 1600, 0.002), t, 0.4, 0.1, true); put(x, thud(0.12, 60, 45, 0.03), t + 0.9, 0.12, 0, true) }
  return x
}
function glitch(sec: number, seed: number) {
  const x = duo(sec), r = dice(seed)
  for (let t = 0.005; t < sec - 0.05;) {
    const len = [0.018, 0.03, 0.045, 0.07][Math.floor(r() * 4)], kind = Math.floor(r() * 4), f = 90 * 30 ** r(), rep = r() < 0.4 ? 3 : 1, hold = 2 + Math.floor(r() * 14)
    const g = kind === 0 ? hiss(len, seed + t * 1e4) : kind === 1 ? osc(len, f, p => Math.sign(Math.sin(p)) * 0.6) : kind === 2 ? osc(len, u => f * (1 + 3 * Math.sin(u * 900)), p => Math.sin(p + 3 * Math.sin(p * 1.41))) : filter(hiss(len, seed + t * 1e4 + 3), 'bp', f * 2, 6)
    // Cadence et profondeur réduites : le grain numérique.
    for (let i = 0; i < g.length; i++) g[i] = Math.round(g[i - i % hold] * 10) / 10
    shape(g, u => Math.min(1, u / 0.0008, (len - u) / 0.0008))
    for (let k = 0; k < rep && t < sec - 0.05; k++) { put(x, g, t, 0.35 + 0.4 * r(), r() * 1.6 - 0.8); t += len }
    t += r() < 0.35 ? 0.03 * r() : 0
  }
  return x.map(d => filter(filter(d, 'lp', 11000), 'hp', 70))
}
/** Ruban de collage qu'on décolle : adhérence et rupture des centaines de fois par seconde. */
function tape() {
  const x = shape(filter(hiss(0.75, 88), 'bp', t => 2300 + 2600 * (t / 0.7), 0.8), t => 1.4 * Math.min(1, t / 0.03) * Math.max(0, 1 - t / 0.72) ** 0.3), r = dice(12)
  let p = 0, e = 0
  for (let i = 0; i < x.length; i++) { p += (170 + 420 * i / x.length) / SR; if (p >= 1) { p -= 1; e = 0.5 + 0.8 * r() } e *= 0.9985; x[i] *= 0.18 + e }
  const y = put(duo(0.95), x, 0, 1, -0.2)
  put(y, crack(0.08, 3, 2600, 0.009), 0.7, 1.1, 0.2)
  return near(y, 0.95, 0.12)
}

// ---- Nature et ambiances.
function rain(sec: number) {
  const x = seamless([80, 81].map(s => shape(filter(filter(pink(sec + 1.5, s), 'hp', 500), 'lp', 9500), () => 0.55)), sec), r = dice(82)
  for (let i = 0; i < sec * 170; i++) put(x, crack(0.016, 2000 + i, 1800 + 6500 * r(), 0.0012 + 0.002 * r(), 2), r() * sec, 0.05 + 0.3 * r() ** 4, r() * 1.8 - 0.9, true)
  for (let i = 0; i < sec * 9; i++) { const f = 700 + 1500 * r(); put(x, shape(osc(0.05, t => f * (1 + 9 * t), p => Math.sin(p)), hit(0.011, 0.002)), r() * sec, 0.05 + 0.08 * r(), r() * 1.8 - 0.9, true) }
  return x
}
function wind(sec: number) {
  return seamless([0, 1].map(s => {
    const o = buf(sec + 3), g = drift(90, 0.55), h = drift(91 + s, 0.9)
    put([o], shape(filter(pink(sec + 3, 92 + s), 'bp', t => 180 + 520 * g(t) + 90 * h(t), 1.3), t => (0.25 + 1.2 * g(t) ** 2) * 1.6))
    put([o], shape(filter(pink(sec + 3, 95 + s), 'bp', t => 520 + 900 * g(t + 0.15) + 160 * h(t), 7), t => 1.1 * g(t) ** 3))
    return put([o], filter(pink(sec + 3, 98 + s), 'lp', 150), 0, 0.5)[0]
  }), sec)
}
function waves(sec: number) {
  const x = duo(sec), n = Math.max(1, Math.round(sec / 7)), per = sec / n
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const len = per * 1.6, top = per * 0.45, e = (t: number) => (t < top ? (t / top) ** 2.6 : Math.exp(-(t - top) / (per * 0.26)) * Math.min(1, (len - t) / 1.2))
    put(x, shape(filter(filter(pink(len, 110 + i * 7 + s), 'lp', t => 350 + 6500 * e(t), 0.6), 'hp', t => 40 + (t > top ? 500 * (1 - Math.exp(-(t - top) / 1.5)) : 0)), t => e(t) * 1.7), i * per + 0.12 * s, 0.9 + 0.2 * (i % 2), s * 0.75, true)
  }
  for (const s of [0, 1]) { const y = seamless([filter(pink(sec + 1, 130 + s), 'lp', 420)], sec)[0]; put(x, y, 0, 0.22, s * 1.4 - 0.7) }
  return x
}
function fire(sec: number) {
  const g = drift(140, 7), x = seamless([141, 142].map(s => shape(filter(pink(sec + 1, s), 'lp', 420), t => 0.4 + 0.5 * g(t))), sec), r = dice(144)
  for (const s of [-1, 1]) put(x, seamless([filter(pink(sec + 1, 146 + s), 'bp', 2600, 0.6)], sec)[0], 0, 0.1, s * 0.8)
  for (let t = 0; t < sec; t += -Math.log(1 - r() * 0.999) * 0.085) { const burst = r() < 0.18 ? 5 : 1, p = r() * 1.2 - 0.6; for (let k = 0; k < burst; k++) put(x, crack(0.03, 3000 + t * 500 + k, 900 + 5200 * r(), 0.0009 + 0.004 * r() ** 3, 1.3), t + k * 0.012 * r(), 0.15 + 0.85 * r() ** 3, p, true) }
  return x
}
/** Ruisseau : chaque bulle est un court sifflement grave dont la hauteur monte. */
function stream(sec: number) {
  const x = seamless([150, 151].map(s => shape(filter(filter(pink(sec + 1, s), 'hp', 350), 'lp', 3800), () => 0.2)), sec), r = dice(152)
  for (let i = 0; i < sec * 95; i++) { const f = 320 * 6 ** r(), tau = 5.5 / f + 0.004, up = r() * 9; put(x, shape(osc(Math.min(0.2, tau * 7), t => f * (1 + up * t)), hit(tau, 0.0015)), r() * sec, 0.05 + 0.24 * r() ** 2, r() * 1.6 - 0.8, true) }
  return around(x, y => room(y, 0.5, 0.12))
}
function thunder() {
  const x = duo(7), r = dice(160)
  for (let i = 0; i < 7; i++) put(x, crack(0.25, 161 + i, 1500 + 1800 * r(), 0.03 + 0.03 * r(), 0.5), 0.02 + i * 0.045 * r() * 2, 0.9, r() * 1.4 - 0.7)
  for (let i = 0; i < 13; i++) { const at = 0.05 + i * 0.34 + 0.25 * r(), l = 1.2 + 1.4 * r(), a = 0.05 + 0.15 * r(); put(x, shape(filter(pink(l, 170 + i), 'lp', t => 90 + 700 * Math.exp(-(at + t) / 0.9), 0.8), t => Math.min(1, t / a) * Math.exp(-t / (l * 0.3)) * Math.min(1, (l - t) / 0.1)), at, 5 * Math.exp(-at / 2.4) * (0.5 + 0.7 * r()), r() * 1.4 - 0.7) }
  return room(x, 3.2, 0.3, { damp: 1100, pre: 0.03 })
}
function crickets(sec: number) {
  const x = seamless([190, 191].map(s => shape(filter(filter(pink(sec + 1, s), 'lp', 900), 'hp', 90), () => 0.12)), sec)
  // Chaque grillon a sa note, son rythme et sa distance ; les périodes tombent juste sur la durée de la boucle.
  ;[[4300, 14, -0.7, 0.5], [4750, 11, 0.6, 0.35], [4050, 17, 0.15, 0.18], [5200, 9, -0.25, 0.12]].forEach(([f, n, p, g], j) => {
    const chirp = shape(osc(0.17, f, q => Math.sin(q) + 0.12 * Math.sin(2 * q)), t => { const k = t / 0.034, u = k % 1; return k < 5 ? Math.sin(Math.PI * Math.min(1, u / 0.72)) ** 1.4 * (0.6 + 0.08 * Math.floor(k)) : 0 }), r = dice(195 + j)
    for (let i = 0; i < n; i++) put(x, chirp, (i + 0.12 * r()) * sec / n, g * (0.85 + 0.3 * r()), p, true)
  })
  return around(x, y => room(y, 0.9, 0.2, { damp: 7000, pre: 0.03 }))
}

// ---- Boucles : deux familles à superposer. 80 BPM (Fa, La mineur, Ré mineur, Do) et 120 BPM (La mineur, Fa, Do, Sol).
const kick = (tau = 0.16, top = 170) => { const x = thud(0.5, top, 47, tau, 0.028); return drive(put([x], crack(0.02, 2, 3000, 0.0015), 0, 0.25)[0], 1.3) }
const snare = (seed: number, tone = 185) => { const x = modes(0.3, [[tone, 0.6, 0.045], [tone * 1.62, 0.35, 0.03]], 0.0005, seed); return put([x], shape(filter(filter(hiss(0.3, seed), 'hp', 1100), 'lp', 8500), hit(0.065, 0.0008)), 0, 0.75)[0] }
const hat = (seed: number, tau: number) => shape(filter(hiss(tau * 7, seed), 'hp', 7200, 0.9), hit(tau, 0.0006))
const clap = (seed: number) => { const x = buf(0.3); for (const [t, g] of [[0, 0.6], [0.011, 0.7], [0.023, 1]] as const) put([x], crack(0.25, seed + t * 1e3, 1500, t > 0.02 ? 0.055 : 0.006, 0.9), t, g * 1.3); return x }
const shaker = (seed: number, len = 0.07) => shape(filter(hiss(len * 1.6, seed), 'bp', 6800, 1.1), t => Math.sin(Math.PI * Math.min(1, t / (len * 1.6))) ** 2)
/** Bord et bois d'une petite percussion à main. */
const drum = (f: number, tau: number, seed: number) => put([thud(tau * 6, f * 1.35, f, tau, 0.018)], crack(0.03, seed, f * 7, 0.004), 0, 0.35)[0]
function song(bpm: number, bars: number, fill: (x: F32[], beat: number) => void, fx: (x: F32[]) => F32[] = x => x) { const beat = 60 / bpm, x = duo(beat * 4 * bars); fill(x, beat); return around(x, fx) }
/** Corde de piano : partiels légèrement faux, d'autant plus brefs qu'ils sont aigus, joués par paires pour le battement. */
function piano(m: number, sec: number, force: number) {
  const f = note(m), parts: [number, number, number][] = []
  for (let k = 1; k * f < 7500 && k <= 16; k++) { const ff = k * f * Math.sqrt(1 + 0.00035 * k * k), a = Math.abs(Math.sin(k * Math.PI / 7.3)) * k ** -1.15 * Math.exp(-k * (1.05 - force) * 0.32), tau = 1.5 * 2 ** ((60 - m) / 24) / (1 + 0.32 * (k - 1)); parts.push([ff * 0.99985, a * 0.6, tau]); if (k < 7) parts.push([ff * 1.00025, a * 0.4, tau * 1.6]) }
  const x = modes(sec, parts, 0.003, m), end = 0.12
  put([x], shape(filter(hiss(0.05, m), 'lp', 900), hit(0.009, 0.001)), 0, 0.12 * force)
  return shape(x, t => force * Math.min(1, (sec - t) / end))
}
const CHORDS = [[53, 57, 60, 64], [52, 55, 60, 64], [53, 57, 60, 64], [52, 55, 59, 62]], ROOTS = [41, 45, 38, 36]
const CHORDS2 = [[57, 60, 64, 69], [57, 60, 65, 69], [55, 60, 64, 67], [55, 59, 62, 67]], ROOTS2 = [33, 29, 36, 31]

const lofi = () => song(80, 4, (x, b) => {
  const r = dice(210), sw = 0.09
  for (let k = 0; k < 4; k++) {
    const o = k * 4 * b
    for (const t of k % 2 ? [0, 1.75, 2.5] : [0, 2.5, 3.75]) put(x, kick(0.13, 130), o + t * b, 0.95, 0, true)
    for (const t of [1, 3]) put(x, snare(220 + k), o + t * b + 0.012, 0.62, 0.05, true)
    for (let i = 0; i < 8; i++) put(x, hat(230 + i + k * 8, i === 7 && k % 2 ? 0.05 : 0.017), o + i * b / 2 + (i & 1 ? sw : 0) + 0.004 * r(), (i & 1 ? 0.13 : 0.2) * (0.8 + 0.4 * r()), 0.3, true)
    if (k === 3) put(x, snare(228), o + 3.75 * b, 0.22, -0.1, true)
  }
}, x => { const y = room(x, 0.5, 0.1, { damp: 3000 }); return y.map(d => drive(filter(d, 'lp', 7200), 1.5)) })
const pad = () => song(80, 4, (x, b) => CHORDS.forEach((c, k) => {
  const len = 4 * b + 0.5, y = duo(len);
  [ROOTS[k] + 12, ...c].map(note).forEach((f, i) => { for (const s of [-1, 1]) put(y, saw(len, t => f * (1 + s * 0.0028) * (1 + 0.0012 * Math.sin(TAU * 0.7 * t + i + s)), 0.17 * i + 0.4 * (s + 1)), 0, 0.2, s * (0.35 + 0.12 * i)) })
  y.forEach((d, s) => put(x, shape(filter(d, 'lp', t => 420 + 700 * Math.sin(Math.PI * Math.min(1, t / len)), 0.7), t => Math.min(1, t / 0.35) * Math.min(1, (len - t) / 0.5)), k * 4 * b, 0.7, s * 2 - 1, true))
}), x => room(x, 2.4, 0.35, { damp: 3200, pre: 0.02 }))
const bassNote = (m: number, sec: number, open: number) => { const f = note(m), x = filter(put([saw(sec, f)], osc(sec, f), 0, 1.1)[0], 'lp', t => 110 + open * Math.exp(-t / 0.12), 1); return shape(x, t => Math.min(1, t / 0.004) * Math.exp(-t / 1.1) * Math.min(1, (sec - t) / 0.03)) }
const bass = () => song(80, 4, (x, b) => ROOTS.forEach((m, k) => { for (const [t, l, n] of [[0, 1.4, 0], [1.5, 0.45, 0], [2.5, 0.9, 7], [3.5, 0.45, k === 2 ? 10 : 12]] as const) put(x, bassNote(m + (n > 9 && m > 40 ? n - 12 : n), l * b, 700), (k * 4 + t) * b, 0.7, 0, true) }), x => x.map(d => drive(d, 1.2)))
const keys = () => song(80, 4, (x, b) => { const r = dice(250); CHORDS.forEach((c, k) => { put(x, piano(ROOTS[k] + 12, 4 * b + 0.4, 0.62), k * 4 * b, 0.6, -0.25, true); [0, 2, 1, 3, 2, 3, 1, 2].forEach((n, i) => put(x, piano(c[n] + 12, 1.9, 0.45 + 0.18 * (i === 0 ? 1 : r())), (k * 4 + i / 2) * b + 0.006 * r(), 0.55, -0.1 + 0.12 * n, true)) }) }, x => room(x, 1.7, 0.28, { damp: 4200, pre: 0.015 }))
const club = () => song(120, 4, (x, b) => {
  for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) {
    const t = (k * 4 + i) * b
    put(x, kick(0.17, 190), t, 1, 0, true)
    if (i & 1) put(x, clap(260 + k), t, 0.5, 0.05, true)
    put(x, hat(270 + i + k * 4, 0.045), t + b / 2, 0.3, 0.2, true); for (const q of [0.25, 0.75]) put(x, hat(290 + i + k * 4, 0.012), t + q * b, 0.13, -0.3, true)
  }
  put(x, clap(268), 15.75 * b, 0.25, -0.1, true)
}, x => room(x, 0.6, 0.08, { damp: 5000 }))
const pulse = () => song(120, 4, (x, b) => ROOTS2.forEach((m, k) => { for (let i = 0; i < 8; i++) if (i) put(x, bassNote(m + (i % 4 === 3 ? 12 : 0), 0.42 * b, i & 1 ? 1500 : 700), (k * 4 + i / 2) * b, i & 1 ? 0.8 : 0.5, 0, true); else put(x, bassNote(m, 0.3 * b, 500), k * 4 * b, 0.55, 0, true) }), x => x.map(d => drive(d, 1.5)))
const arp = () => song(120, 4, (x, b) => CHORDS2.forEach((c, k) => { for (let i = 0; i < 16; i++) { const m = c[[0, 2, 1, 3, 2, 1, 3, 2][i % 8]] + (i % 8 > 5 ? 12 : 0), g = [1, 0.55, 0.75, 0.5][i % 4]; for (const s of [-1, 1]) put(x, shape(filter(saw(0.42, note(m) * (1 + s * 0.003), 0.3 * (s + 1)), 'lp', t => 500 + 3600 * g * Math.exp(-t / 0.07), 1.6), t => Math.min(1, t / 0.002) * Math.exp(-t / 0.11)), (k * 4 + i / 4) * b, 0.4 * g, s * 0.45, true) } }), x => {
  // Écho à la croche pointée, qui passe d'un côté à l'autre.
  const d = Math.round(0.375 * SR), n = x[0].length, y = x.map(c => c.slice())
  for (let i = d; i < n; i++) { y[0][i] += y[1][i - d] * 0.36; y[1][i] += y[0][i - d] * 0.36 }
  return room(y, 1.3, 0.16, { damp: 5000 })
})
const percs = () => song(120, 4, (x, b) => {
  const r = dice(300)
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < 16; i++) put(x, shaker(310 + i), (k * 4 + i / 4) * b, [0.34, 0.14, 0.24, 0.17][i % 4] * (0.85 + 0.3 * r()), 0.4, true)
    for (const [t, f, g] of [[0, 196, 0.8], [0.75, 294, 0.5], [1.5, 294, 0.7], [2.25, 196, 0.55], [2.5, 233, 0.6], [3, 294, 0.75], [3.5, 233, 0.5], ...(k === 3 ? [[3.75, 294, 0.6]] : [])]) put(x, drum(f, 0.07, 330 + t * 8), (k * 4 + t) * b + 0.003 * r(), g * 0.75, f > 250 ? -0.45 : -0.15, true)
    for (const t of [1, 2.75]) put(x, modes(0.12, [[1720, 0.6, 0.014], [2480, 0.4, 0.009], [820, 0.3, 0.01]], 0.0003), (k * 4 + t) * b, 0.5, 0.1, true)
  }
}, x => room(x, 0.8, 0.14, { damp: 4500 }))

/** Cloche d'église : partiels d'une vraie cloche (bourdon, prime, tierce mineure, quinte, nominal). */
const bell = (f: number, sec: number) => modes(sec, ([[0.5, 0.5, 1], [1, 0.75, 0.72], [1.19, 0.7, 0.5], [1.5, 0.3, 0.38], [2, 1, 0.42], [2.51, 0.3, 0.2], [2.67, 0.32, 0.19], [3.01, 0.4, 0.17], [4.17, 0.28, 0.1], [5.43, 0.2, 0.07], [6.8, 0.14, 0.05]] as const).flatMap(([k, a, d]) => [[f * k * 0.9994, a, d * sec * 0.34], [f * k * 1.0008, a * 0.55, d * sec * 0.38]] as [number, number, number][]), 0.0015, 4)
function sparkle() { const x = duo(2.2), r = dice(350); for (let i = 0; i < 20; i++) { const t = 0.9 * (i / 20) ** 1.15 + 0.02 * r(), m = [84, 86, 88, 91, 93, 96, 98, 100, 103, 105][Math.min(9, Math.floor(i / 2.2 + 2 * r()))]; put(x, chime(note(m), 0.9, 0.7), t, 0.18 + 0.25 * r(), r() * 1.5 - 0.75) } return room(x, 1.8, 0.35, { damp: 8000 }) }

export const SFX_CATS = [
  { id: 'move', fr: 'Passages', en: 'Whooshes' }, { id: 'hit', fr: 'Impacts', en: 'Impacts' }, { id: 'ui', fr: 'Interface', en: 'Interface' }, { id: 'film', fr: 'Pellicule et machines', en: 'Film and machines' }, { id: 'nature', fr: 'Ambiances', en: 'Ambience' }, { id: 'loop', fr: 'Boucles', en: 'Loops' },
]
type Row = [id: string, fr: string, en: string, dur: number, render: () => F32[], fadeIn?: number, fadeOut?: number]
const family = (cat: string, rows: Row[]): Sfx[] => rows.map(([id, fr, en, dur, render, a, b]) => ({ id, fr, en, cat, dur, make: () => finish(render(), dur, a, b) }))
/** Bords des ambiances : juste de quoi éviter un clic, assez court pour rester inaudible en boucle. */
const EDGE = 0.002
const loop = (id: string, fr: string, en: string, bpm: number, make: () => F32[]): Sfx => ({ id, fr, en, cat: 'loop', dur: 960 / bpm, bpm, make: () => finish(make(), 960 / bpm, EDGE, EDGE) })

export const SFX: Sfx[] = [
  ...family('move', [
    ['whoosh', 'Souffle', 'Whoosh', 0.8, () => whoosh(0.75, 280, 2600, 0.5, { seed: 1 }), 0.01, 0.05],
    ['whoosh-short', 'Souffle bref', 'Short whoosh', 0.35, () => whoosh(0.33, 600, 5200, 0.42, { seed: 30, low: 0.25 }), 0.004, 0.03],
    ['whoosh-deep', 'Souffle grave', 'Deep whoosh', 1.4, () => whoosh(1.2, 90, 850, 0.55, { seed: 60, low: 1.1, space: 0.9 }), 0.02, 0.1],
    ['whoosh-air', 'Souffle aérien', 'Airy whoosh', 1.1, () => whoosh(1, 1200, 7800, 0.6, { seed: 90, q: 0.6, low: 0.15, from: 0.7, to: -0.7, space: 0.7 }), 0.02, 0.08],
    ['whoosh-double', 'Aller-retour', 'Back and forth', 1, () => put([0, 1].map(c => { const o = buf(1); o.set(whoosh(0.5, 350, 3000, 0.5, { seed: 120 })[c].subarray(0, 24000)); return o }), buf(0.01)).map((d, c) => put([d], whoosh(0.55, 300, 3900, 0.5, { seed: 150, from: 0.8, to: -0.8 })[c], 0.42)[0]), 0.008, 0.04],
    ['swish', 'Coup de fouet', 'Swish', 0.25, () => whoosh(0.24, 1800, 9000, 0.68, { seed: 180, q: 1.6, low: 0.1 }), 0.004, 0.015],
    ['riser', 'Montée', 'Riser', 3, () => slope(3, true, 200, 0.55), 0.05, 0.012],
    ['riser-noise', 'Montée de souffle', 'Noise riser', 2, () => slope(2, true, 210, 0.12), 0.04, 0.012],
    ['downer', 'Descente', 'Downer', 2.5, () => room(slope(2.5, false, 220, 0.7), 1.2, 0.2), 0.004, 0.15],
    ['reverse', 'Aspiration', 'Reverse cymbal', 1.8, () => room([cymbal(1.8, 230), cymbal(1.8, 231)], 1.2, 0.25, { damp: 9000 }).map(d => d.reverse()), 0.06, 0.006],
  ]),
  ...family('hit', [
    ['impact', 'Impact sourd', 'Soft impact', 1.2, () => { const x = put(put([buf(1.2)], drive(thud(0.9, 150, 44, 0.2), 1.6)), filter(crack(0.2, 5, 700, 0.03, 0.5), 'lp', 2200), 0, 0.9); return room([x[0], x[0].slice()], 0.7, 0.2, { damp: 2200 }) }, 0.0008, 0.1],
    ['impact-big', 'Impact de cinéma', 'Cinematic impact', 4, () => { const x = duo(4); put(x, drive(thud(3, 110, 31, 0.75, 0.09), 1.7), 0, 1); put(x, crack(0.5, 8, 420, 0.09, 0.5), 0, 1.3, -0.3); put(x, crack(0.5, 9, 900, 0.06, 0.5), 0.006, 0.9, 0.35); put(x, modes(2.5, [[83, 0.4, 0.8], [127, 0.3, 0.6], [211, 0.2, 0.45], [347, 0.14, 0.35], [589, 0.08, 0.22], [1013, 0.05, 0.12]], 0.001, 8), 0, 0.7, 0.1); return room(x, 3, 0.4, { damp: 1900, pre: 0.018 }) }, 0.0008, 0.4],
    ['sub', 'Chute grave', 'Sub drop', 2.6, () => { const x = drive(shape(osc(2.6, t => 30 + 72 * Math.exp(-t / 0.75), p => Math.sin(p) + 0.2 * Math.sin(2 * p) + 0.1 * Math.sin(3 * p)), t => Math.min(1, t / 0.012) * Math.exp(-((t / 1.5) ** 2))), 1.5); return put([x], crack(0.06, 4, 1200, 0.006), 0, 0.2) }, 0.002, 0.2],
    ['braam', 'Cuivre grave', 'Low brass', 4, braam, 0.003, 0.4],
    ['metal', 'Choc métallique', 'Metal hit', 1.8, () => { const x = duo(1.8), r = dice(17); for (const p of [-0.4, 0.4]) put(x, modes(1.7, Array.from({ length: 16 }, () => { const f = 310 * 16 ** r(); return [f, 0.5 * (310 / f) ** 0.35, 0.42 * (400 / f) ** 0.5 * (0.5 + r())] as [number, number, number] }), 0.0004, 18 + p), 0, 0.5, p); put(x, crack(0.05, 19, 3600, 0.004), 0, 1); return room(x, 1.3, 0.2) }, 0.0006, 0.15],
    ['wood', 'Coup sur bois', 'Wood knock', 0.5, () => near([put([modes(0.3, [[290, 1, 0.028], [610, 0.6, 0.017], [1130, 0.35, 0.01], [2050, 0.2, 0.006]], 0.0004, 3)], crack(0.03, 21, 1800, 0.003), 0, 0.5)[0]], 0.5, 0.22), 0.0006, 0.05],
    ['heart', 'Battement de cœur', 'Heartbeat', 3.6, () => { const x = [buf(3.6)]; for (let i = 0; i < 4; i++) { put(x, filter(thud(0.35, 78, 44, 0.06, 0.03), 'lp', 260), 0.04 + i * 0.9, 1); put(x, filter(thud(0.3, 92, 54, 0.04, 0.025), 'lp', 320), 0.33 + i * 0.9, 0.68); put(x, filter(crack(0.2, 24 + i, 130, 0.04), 'lp', 260), 0.04 + i * 0.9, 0.8) } return x }, 0.002, 0.03],
  ]),
  ...family('ui', [
    ['pop', 'Pop', 'Pop', 0.25, () => near([put([shape(osc(0.12, t => 330 + 900 * (1 - Math.exp(-t / 0.022)), p => Math.sin(p) + 0.16 * Math.sin(2 * p)), hit(0.022, 0.0015))], crack(0.02, 2, 2600, 0.0012), 0, 0.25)[0]], 0.25), 0.0005, 0.04],
    ['click', 'Clic', 'Click', 0.2, () => near([put([press(4, 1900)], press(5, 2500, 0.6), 0.062, 0.7)[0]], 0.2, 0.1), 0.0003, 0.03],
    ['tap', 'Clic doux', 'Soft tap', 0.18, () => near([filter(press(6, 780), 'lp', 3200)], 0.18, 0.14), 0.0004, 0.03],
    ['switch', 'Interrupteur', 'Switch', 0.3, () => near([put([press(8, 620)], press(9, 1350), 0.021, 0.85)[0]], 0.3, 0.16), 0.0003, 0.04],
    ['beep', 'Bip', 'Beep', 0.35, () => near([shape(filter(osc(0.16, 1046.5, p => Math.sin(p) + 0.3 * Math.sin(3 * p) / 3 + 0.2 * Math.sin(2 * p)), 'lp', 5200), t => Math.min(1, t / 0.004, (0.16 - t) / 0.03))], 0.35, 0.14), 0.002, 0.05],
    ['censor', 'Bip de censure', 'Censor bleep', 1, () => [osc(1, 1000, p => Math.sin(p) + 0.03 * Math.sin(3 * p))], 0.004, 0.004],
    ['countdown', 'Compte à rebours', 'Countdown', 4, () => { const x = [buf(4)]; [0, 1, 2, 3].forEach(i => { const l = i === 3 ? 0.7 : 0.14; put(x, shape(osc(l, i === 3 ? 1318.5 : 659.3, p => Math.sin(p) + 0.25 * Math.sin(2 * p) + 0.12 * Math.sin(3 * p)), t => Math.min(1, t / 0.004) * (0.35 + 0.65 * Math.exp(-t / 0.12)) * Math.min(1, (l - t) / 0.04)), 0.02 + i, 0.8) }); return near(x, 4, 0.18) }, 0.002, 0.1],
    ['success', 'Succès', 'Success', 1.4, () => { const x = duo(1.4); [72, 76, 79, 84].forEach((m, i) => put(x, chime(note(m), 1.1), 0.01 + i * 0.085, i === 3 ? 0.9 : 0.6, -0.3 + i * 0.2)); return room(x, 1, 0.2, { damp: 7000 }) }, 0.001, 0.15],
    ['error', 'Erreur', 'Error', 0.6, () => { const x = [buf(0.6)]; [[0.005, 51], [0.17, 46]].forEach(([t, m]) => put(x, shape(filter(put([saw(0.2, note(m))], saw(0.2, note(m) * 1.007, 0.4))[0], 'lp', u => 900 + 900 * Math.exp(-u / 0.03), 0.9), u => Math.min(1, u / 0.004) * Math.min(1, (0.2 - u) / 0.05)), t, 0.6)); return near(x, 0.6, 0.12) }, 0.002, 0.06],
    ['notify', 'Notification', 'Notification', 1, () => { const x = duo(1); put(x, chime(note(81), 0.8, 0.6), 0.005, 0.8, -0.15); put(x, chime(note(88), 0.8, 0.6), 0.12, 0.75, 0.15); return room(x, 0.8, 0.18, { damp: 7000 }) }, 0.001, 0.12],
    ['send', 'Envoi', 'Send', 0.5, () => { const x = whoosh(0.32, 700, 5200, 0.7, { seed: 240, low: 0.1, from: -0.4, to: 0.6 }).map(d => { const o = buf(0.5); o.set(d); return o }); put(x, chime(note(91), 0.35, 0.5), 0.2, 0.28, 0.3); return x }, 0.004, 0.06],
    ['sparkle', 'Scintillement', 'Sparkle', 2.2, sparkle, 0.001, 0.25],
  ]),
  ...family('film', [
    ['shutter', 'Déclencheur photo', 'Camera shutter', 0.4, () => near([put(put(put([press(12, 540)], press(13, 2100), 0.012, 0.8), crack(0.09, 14, 3000, 0.018), 0.018, 0.35).map(d => { const o = buf(0.2); o.set(d); return o }), press(15, 900), 0.088, 0.95)[0]], 0.4, 0.14), 0.0003, 0.05],
    ['typing', 'Machine à écrire', 'Typewriter', 2.4, typing, 0.001, 0.05],
    ['carriage', 'Retour de chariot', 'Carriage return', 1.5, () => { const x = duo(1.5); put(x, modes(0.9, [[2350, 1, 0.22], [4710, 0.4, 0.1], [6320, 0.25, 0.06]], 0.0005, 6), 0.01, 0.5, 0.4); for (let i = 0; i < 26; i++) put(x, crack(0.02, 380 + i, 2700, 0.0025, 1.5), 0.3 + 0.55 * (i / 26) ** 0.85, 0.5, 0.5 - i / 26); put(x, key(399), 0.9, 1, -0.5); put(x, thud(0.2, 120, 80, 0.03), 0.9, 0.6, -0.5); return near(x, 1.5, 0.16) }, 0.0005, 0.15],
    ['clap', 'Clap de cinéma', 'Film slate', 0.7, () => { const x = put([modes(0.4, [[940, 1, 0.012], [1610, 0.7, 0.009], [2750, 0.6, 0.006], [4300, 0.35, 0.004]], 0.0002, 9)], crack(0.05, 25, 2600, 0.004), 0, 1.4); put(x, crack(0.05, 26, 1900, 0.005), 0.009, 0.35); return near(x, 0.7, 0.3) }, 0.0003, 0.1],
    ['projector', 'Projecteur 16 mm', '16 mm projector', 4, () => projector(4), EDGE, EDGE],
    ['reel', 'Bobine qu’on rembobine', 'Film rewind', 3, reel, 0.01, 0.1],
    ['tape', 'Ruban de collage', 'Splicing tape', 0.95, tape, 0.003, 0.08],
    ['tapestop', 'Arrêt de bande', 'Tape stop', 1.6, () => { const v = (t: number) => Math.max(0, 1 - t / 1.5) ** 1.6 + 0.02, x = duo(1.6); for (const [m, p] of [[45, 0], [57, -0.4], [60, 0.4], [64, -0.15], [69, 0.2]]) put(x, shape(filter(saw(1.55, t => note(m) * v(t), m * 0.13), 'lp', t => 200 + 3600 * v(t), 0.8), t => Math.min(1, t / 0.005) * Math.max(0, Math.min(1, (1.5 - t) / 0.55)) ** 2), 0, 0.25, p); return x }, 0.003, 0.05],
    ['vinyl', 'Craquements de vinyle', 'Vinyl crackle', 9, () => vinyl(9), EDGE, EDGE],
    ['glitch', 'Glitch', 'Glitch', 0.6, () => glitch(0.6, 401), 0.001, 0.006],
    ['glitch-long', 'Signal brouillé', 'Broken signal', 1.4, () => glitch(1.4, 433), 0.001, 0.006],
    ['static', 'Neige de télévision', 'TV static', 1.5, () => { const g = drift(440, 14); return [441, 442].map(s => { const x = shape(filter(filter(hiss(1.5, s), 'hp', 500), 'lp', t => 4500 + 6500 * g(t), 0.8), t => 0.6 + 0.4 * g(t + 3)); return put([x], osc(1.5, t => 15625 / 4 + 500 * g(t)), 0, 0.02)[0] }) }, 0.004, 0.006],
    ['bell', 'Cloche', 'Bell', 6, () => { const x = put(duo(6), bell(311, 6), 0, 1, 0); put(x, crack(0.04, 27, 2400, 0.004), 0, 0.5); return room(x, 2.2, 0.18, { damp: 3800, pre: 0.025 }) }, 0.0006, 0.8],
  ]),
  ...family('nature', [
    ['rain', 'Pluie', 'Rain', 10, () => rain(10), EDGE, EDGE], ['wind', 'Vent', 'Wind', 12, () => wind(12), EDGE, EDGE], ['waves', 'Vagues', 'Waves', 14, () => waves(14), EDGE, EDGE], ['stream', 'Ruisseau', 'Stream', 8, () => stream(8), EDGE, EDGE], ['fire', 'Feu de cheminée', 'Fireplace', 10, () => fire(10), EDGE, EDGE],
    ['thunder', 'Tonnerre', 'Thunder', 7, thunder, 0.001, 1], ['crickets', 'Nuit d’été', 'Summer night', 8, () => crickets(8), EDGE, EDGE],
    ['pink', 'Bruit rose', 'Pink noise', 10, () => seamless([pink(11, 500), pink(11, 501)], 10), EDGE, EDGE],
  ]),
  loop('loop-lofi', 'Batterie lo-fi', 'Lo-fi drums', 80, lofi), loop('loop-pad', 'Nappe', 'Pad', 80, pad), loop('loop-bass', 'Basse ronde', 'Round bass', 80, bass), loop('loop-piano', 'Piano doux', 'Soft piano', 80, keys),
  loop('loop-club', 'Batterie électro', 'Electro drums', 120, club), loop('loop-pulse', 'Basse électro', 'Electro bass', 120, pulse), loop('loop-arp', 'Arpège', 'Arpeggio', 120, arp), loop('loop-perc', 'Percussions', 'Percussion', 120, percs),
]

/** Fichier WAV 16 bits, 48 kHz. */
export function toWav(channels: Float32Array[]): Blob {
  const ch = channels.length, n = channels[0].length, v = new DataView(new ArrayBuffer(44 + n * ch * 2)), tag = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  tag(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); tag(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, SR, true); v.setUint32(28, SR * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, n * ch * 2, true)
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32767))), true)
  return new Blob([v.buffer as ArrayBuffer], { type: 'audio/wav' })
}
