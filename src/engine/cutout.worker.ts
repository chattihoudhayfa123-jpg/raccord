/**
 * Vision hors du fil principal : détourage de personne et visages (MediaPipe Tasks, Apache 2.0), plus une horloge
 * qui ne ralentit pas quand l'onglet est caché (enregistreur). Un seul modèle en mémoire par fil.
 */
import type { FaceDetector, ImageSegmenter } from '@mediapipe/tasks-vision'

export interface Face { x: number; y: number; w: number; h: number; score: number }
export type Ask =
  | { id: number; cmd: 'init'; base: string; task: 'segment' | 'faces' }
  | { id: number; cmd: 'segment'; frame: VideoFrame | ImageBitmap; key: string; t: number; rot: number; fine: boolean }
  | { id: number; cmd: 'faces'; frame: ImageBitmap }
  | { cmd: 'forget'; key?: string }
  | { cmd: 'tick'; every: number }
export type Answer = { id: number; data?: Uint8Array<ArrayBuffer>; w?: number; h?: number; faces?: Face[]; error?: string } | { tick: true }

// --- Calculs purs (testés sans navigateur) ------------------------------------

/** Moyenne glissante (2r+1)² ; les bords sont moyennés sur ce qui existe. */
export function box(src: Float32Array, dst: Float32Array, tmp: Float32Array, w: number, h: number, r: number) {
  for (let y = 0; y < h; y++) {
    const o = y * w
    let s = 0, n = 0
    for (let x = 0; x < Math.min(r, w); x++) { s += src[o + x]; n++ }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { s += src[o + x + r]; n++ }
      if (x - r - 1 >= 0) { s -= src[o + x - r - 1]; n-- }
      tmp[o + x] = s / n
    }
  }
  const col = new Float64Array(w)
  let n = 0
  for (let y = 0; y < Math.min(r, h); y++) { const o = y * w; for (let x = 0; x < w; x++) col[x] += tmp[o + x]; n++ }
  for (let y = 0; y < h; y++) {
    if (y + r < h) { const o = (y + r) * w; for (let x = 0; x < w; x++) col[x] += tmp[o + x]; n++ }
    if (y - r - 1 >= 0) { const o = (y - r - 1) * w; for (let x = 0; x < w; x++) col[x] -= tmp[o + x]; n-- }
    const o = y * w, k = 1 / n
    for (let x = 0; x < w; x++) dst[o + x] = col[x] * k
  }
}
/** Pour chaque point d'arrivée : premier point de départ et part du suivant. */
function steps(from: number, to: number): [Int32Array, Float32Array] {
  const i0 = new Int32Array(to), f = new Float32Array(to), top = Math.max(0, from - 2)
  for (let i = 0; i < to; i++) { const u = Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / to - 0.5)); i0[i] = Math.min(top, Math.floor(u)); f[i] = u - i0[i] }
  return [i0, f]
}
/** Agrandit ou réduit une carte par interpolation bilinéaire. */
export function resize(src: Float32Array, sw: number, sh: number, w: number, h: number, dst = new Float32Array(w * h)) {
  const [x0, fx] = steps(sw, w), [y0, fy] = steps(sh, h), dx = sw > 1 ? 1 : 0
  for (let y = 0; y < h; y++) {
    const a = y0[y] * sw, b = sh > 1 ? a + sw : a, k = fy[y], o = y * w
    for (let x = 0; x < w; x++) {
      const i = x0[x], f = fx[x], p = src[a + i] + (src[a + i + dx] - src[a + i]) * f, q = src[b + i] + (src[b + i + dx] - src[b + i]) * f
      dst[o + x] = p + (q - p) * k
    }
  }
  return dst
}
const pool: Float32Array[] = []
/** Tampon de travail réutilisé d'une image à l'autre. */
const scratch = (slot: number, n: number) => (pool[slot]?.length === n ? pool[slot] : (pool[slot] = new Float32Array(n)))
export interface Tune { r: number; eps: number; lo: number; hi: number }
export const TUNE: Tune = { r: 5, eps: 4e-4, lo: 0.12, hi: 0.88 }
/**
 * Filtre guidé (He et al.) : recale le bord du masque sur le contour visible dans la luminance. Les coefficients sont
 * calculés en petit (w×h) puis appliqués à la luminance fine (gw×gh).
 */
export function refine(mask: Float32Array, small: Float32Array, w: number, h: number, luma: Float32Array, gw: number, gh: number, tune = TUNE): Uint8Array<ArrayBuffer> {
  const n = w * h, tmp = scratch(0, n), mi = scratch(1, n), mp = scratch(2, n), ii = scratch(3, n), ip = scratch(4, n)
  const a = ii, b = ip, k = 1 / (tune.hi - tune.lo), lo = tune.lo
  let src = mask
  // Deux passes : la première rapproche du contour un masque décalé, la seconde s'appuie sur ce bord déjà recalé.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) { const g = small[i]; ii[i] = g * g; ip[i] = g * src[i] }
    box(small, mi, tmp, w, h, tune.r); box(src, mp, tmp, w, h, tune.r); box(ii, ii, tmp, w, h, tune.r); box(ip, ip, tmp, w, h, tune.r)
    for (let i = 0; i < n; i++) { const k = (ip[i] - mi[i] * mp[i]) / (ii[i] - mi[i] * mi[i] + tune.eps); a[i] = k; b[i] = mp[i] - k * mi[i] }
    box(a, a, tmp, w, h, tune.r); box(b, b, tmp, w, h, tune.r)
    if (!pass) { const q = scratch(7, n); for (let i = 0; i < n; i++) { const v = Math.min(1, Math.max(0, (a[i] * small[i] + b[i] - lo) * k)); q[i] = v * v * (3 - 2 * v) } src = q }
  }
  const [x0, fx] = steps(w, gw), [y0, fy] = steps(h, gh), ra = scratch(5, w), rb = scratch(6, w), out = new Uint8Array(gw * gh)
  for (let y = 0, o = 0; y < gh; y++) {
    const r = y0[y] * w, f = fy[y]
    for (let x = 0; x < w; x++) { ra[x] = a[r + x] + (a[r + w + x] - a[r + x]) * f; rb[x] = b[r + x] + (b[r + w + x] - b[r + x]) * f }
    for (let x = 0; x < gw; x++, o++) {
      const i = x0[x], g = fx[x], v = ((ra[i] + (ra[i + 1] - ra[i]) * g) * luma[o] + rb[i] + (rb[i + 1] - rb[i]) * g - lo) * k
      out[o] = v <= 0 ? 0 : v >= 1 ? 255 : v * v * (3 - 2 * v) * 255 + 0.5
    }
  }
  return out
}
/** Au-delà de cet écart, deux images ne se suivent plus : le lissage repart de zéro. */
export const GAP = 0.25
/** Mémoire du lissage d'un clip. `before` permet de recalculer la même image sans changer le résultat. */
export interface Trail { t: number; w: number; h: number; mask: Float32Array; luma: Float32Array; before: { t: number; mask: Float32Array; luma: Float32Array } | null }
/**
 * Lissage dans le temps. Le passé pèse d'autant plus que l'image n'a pas bougé à cet endroit et que le modèle hésite ;
 * dès que l'image change, le masque du moment l'emporte, donc pas de traînée. Ne dépend que de la suite des images.
 */
export function smooth(prev: Trail | undefined, mask: Float32Array, luma: Float32Array, w: number, h: number, t: number): Trail {
  const same = prev && prev.w === w && prev.h === h, again = same && Math.abs(t - prev.t) < 1e-6
  const from = !same ? null : again ? prev.before : prev, dt = from ? t - from.t : 0
  if (!from || dt <= 0 || dt > GAP) return { t, w, h, mask, luma, before: null }
  const keep = Math.exp(-dt / 0.09), out = new Float32Array(mask.length)
  for (let i = 0; i < out.length; i++) {
    const m = mask[i], p = from.mask[i], d = Math.abs(luma[i] - from.luma[i]), still = d >= 0.06 ? 0 : 1 - d / 0.06, doubt = 1 - Math.abs(2 * m - 1)
    out[i] = m + (p - m) * keep * still * (0.55 + 0.45 * doubt)
  }
  return { t, w, h, mask: out, luma, before: { t: from.t, mask: from.mask, luma: from.luma } }
}
/** Pixels bruts : luminance et couleurs séparées (vidéo), ou RVBA quand cp vaut 0. */
export interface Picture { w: number; h: number; d: Uint8Array | Uint8ClampedArray; y: number; ys: number; u: number; v: number; cs: number; cp: number; full: boolean; hd: boolean }
/** Luminance de 0 à 1 à la taille voulue, chaque point étant la moyenne de quatre relevés. */
export function light(p: Picture, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h), { d } = p, xa = new Int32Array(w), xb = new Int32Array(w), px = p.cp ? 1 : 4
  for (let x = 0; x < w; x++) { xa[x] = Math.min(p.w - 1, (((x + 0.25) * p.w) / w) | 0) * px; xb[x] = Math.min(p.w - 1, (((x + 0.75) * p.w) / w) | 0) * px }
  const lo = p.full ? 0 : 16, k = 1 / (4 * (p.full ? 255 : 219))
  for (let y = 0, o = 0; y < h; y++) {
    const r = p.y + Math.min(p.h - 1, (((y + 0.25) * p.h) / h) | 0) * p.ys, s = p.y + Math.min(p.h - 1, (((y + 0.75) * p.h) / h) | 0) * p.ys
    if (p.cp) for (let x = 0; x < w; x++, o++) out[o] = (d[r + xa[x]] + d[r + xb[x]] + d[s + xa[x]] + d[s + xb[x]] - 4 * lo) * k
    else for (let x = 0; x < w; x++, o++) { const a = r + xa[x], b = r + xb[x], e = s + xa[x], f = s + xb[x]; out[o] = ((d[a] + d[b] + d[e] + d[f]) * 0.2126 + (d[a + 1] + d[b + 1] + d[e + 1] + d[f + 1]) * 0.7152 + (d[a + 2] + d[b + 2] + d[e + 2] + d[f + 2]) * 0.0722) * k }
  }
  return out
}
/** Réduit une carte d'un facteur entier, par moyenne. */
export function halve(src: Float32Array, w: number, h: number, q: number): Float32Array {
  const W = w / q, H = h / q, out = new Float32Array(W * H), k = 1 / (q * q)
  for (let y = 0; y < h; y++) { const o = ((y / q) | 0) * W, r = y * w; for (let x = 0; x < W; x++) { let s = 0; for (let i = 0; i < q; i++) s += src[r + x * q + i]; out[o + x] += s * k } }
  return out
}
/** Réduit une partie de l'image à la taille du modèle, en couleurs. */
export function shrink(p: Picture, z: Roi, out: { data: Uint8ClampedArray; width: number; height: number }) {
  const { width: W, height: H, data } = out, { d } = p, sx = (z.w * p.w) / W, sy = (z.h * p.h) / H, n = Math.min(4, Math.max(1, Math.round(Math.max(sx, sy) / 1.3))), k = 1 / (n * n)
  const xs = new Int32Array(W * n), cx = new Int32Array(W * n)
  for (let i = 0; i < xs.length; i++) { const x = Math.min(p.w - 1, (z.x * p.w + ((i + 0.5) * sx) / n) | 0); xs[i] = x * (p.cp ? 1 : 4); cx[i] = (x >> 1) * p.cp }
  const [rv, gu, gv, bu] = p.hd ? [1.5748, 0.1873, 0.4681, 1.8556] : [1.402, 0.3441, 0.7141, 1.772], ky = p.full ? 1 : 255 / 219, kc = p.full ? 1 : 255 / 224, lo = p.full ? 0 : 16
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    let a = 0, b = 0, c = 0
    for (let j = 0; j < n; j++) {
      const Y = Math.min(p.h - 1, (z.y * p.h + ((y + (j + 0.5) / n) * sy)) | 0), r = p.y + Y * p.ys, q = (Y >> 1) * p.cs
      for (let i = x * n; i < x * n + n; i++) {
        if (p.cp) { a += d[r + xs[i]]; b += d[p.u + q + cx[i]]; c += d[p.v + q + cx[i]] } else { const e = r + xs[i]; a += d[e]; b += d[e + 1]; c += d[e + 2] }
      }
    }
    if (p.cp) { const l = (a * k - lo) * ky, u = (b * k - 128) * kc, v = (c * k - 128) * kc; data[o] = l + rv * v; data[o + 1] = l - gu * u - gv * v; data[o + 2] = l + bu * u } else { data[o] = a * k; data[o + 1] = b * k; data[o + 2] = c * k }
    data[o + 3] = 255
  }
}
export interface Roi { x: number; y: number; w: number; h: number }
/** Zone (en fractions) à regarder de plus près : le sujet et une marge. null si elle couvre presque tout, ou s'il n'y a personne. */
export function focus(mask: Float32Array, w: number, h: number): Roi | null {
  const cols = new Float32Array(w), rows = new Float32Array(h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.4) { cols[x]++; rows[y]++ }
  // Une colonne ou une ligne compte à partir de quelques points : un grain isolé n'élargit pas la zone.
  const span = (a: Float32Array, min: number) => { let i = 0, j = a.length - 1; while (i < a.length && a[i] < min) i++; while (j > i && a[j] < min) j--; return i < a.length ? [i / a.length, (j + 1) / a.length] : null }
  const sx = span(cols, Math.max(2, h * 0.02)), sy = span(rows, Math.max(2, w * 0.01))
  if (!sx || !sy) return null
  const mx = Math.max(0.03, (sx[1] - sx[0]) * 0.18), my = Math.max(0.04, (sy[1] - sy[0]) * 0.12), q = 1 / 32
  // Calée sur une grille : la zone ne tremble pas d'une image à l'autre.
  const x0 = Math.max(0, Math.floor((sx[0] - mx) / q) * q), x1 = Math.min(1, Math.ceil((sx[1] + mx) / q) * q), y0 = Math.max(0, Math.floor((sy[0] - my) / q) * q), y1 = Math.min(1, Math.ceil((sy[1] + my) / q) * q)
  return (x1 - x0) * (y1 - y0) > 0.7 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
/** Remplace le masque d'ensemble par le masque fin dans la zone, en fondu près des bords de la zone qui ne touchent pas l'image. */
export function blendRoi(full: Float32Array, w: number, h: number, part: Float32Array, pw: number, ph: number, x0: number, y0: number) {
  let both = 0, any = 0
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const a = full[(y + y0) * w + x + x0] > 0.5, b = part[y * pw + x] > 0.5; if (a || b) any++; if (a && b) both++ }
  // Les deux passes doivent voir à peu près la même chose ; sinon on garde la vue d'ensemble.
  if (!any || both / any < 0.55) return false
  const f = Math.max(3, Math.min(pw, ph) * 0.06)
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const l = x0 === 0 ? f : x + 1, r = x0 + pw === w ? f : pw - x, u = y0 === 0 ? f : y + 1, d = y0 + ph === h ? f : ph - y, k = Math.min(1, Math.min(l, r, u, d) / f), i = (y + y0) * w + x + x0
    full[i] += (part[y * pw + x] - full[i]) * k
  }
  return true
}
/** Remet un masque « droit » dans l'orientation d'origine de l'image (rot = rotation horaire à appliquer à l'image pour la redresser). */
export function unturn(m: Uint8Array<ArrayBuffer>, w: number, h: number, rot: number): { data: Uint8Array<ArrayBuffer>; w: number; h: number } {
  if (!rot) return { data: m, w, h }
  const out = new Uint8Array(m.length), W = rot === 180 ? w : h, H = rot === 180 ? h : w
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [ux, uy] = rot === 90 ? [w - 1 - y, x] : rot === 180 ? [w - 1 - x, h - 1 - y] : [y, h - 1 - x]
    out[y * W + x] = m[uy * w + ux]
  }
  return { data: out, w: W, h: H }
}

// --- Fil de travail -------------------------------------------------------------

const inWorker = typeof document === 'undefined' && typeof self !== 'undefined' && typeof (self as { importScripts?: unknown }).importScripts === 'function'
if (inWorker) start()

function start() {
  const scope = self as unknown as { postMessage(m: Answer, t?: Transferable[]): void; onmessage: ((e: MessageEvent<Ask>) => void) | null; fetch: typeof fetch; location: Location }
  // MediaPipe envoie des statistiques d'usage à Google. Raccord ne laisse rien sortir : seules les adresses de l'appli répondent.
  const net = scope.fetch.bind(scope)
  scope.fetch = (input, init) => {
    const u = new URL(input instanceof Request ? input.url : String(input), scope.location.href)
    return u.origin === scope.location.origin || u.protocol === 'blob:' || u.protocol === 'data:' ? net(input, init) : Promise.reject(new TypeError('blocked'))
  }
  let segmenter: ImageSegmenter | null = null, detector: FaceDetector | null = null, timer = 0, store = new Uint8Array(0)
  const trails = new Map<string, Trail>(), flat = new OffscreenCanvas(2, 2), g = flat.getContext('2d', { willReadFrequently: true })!, input = new ImageData(256, 144)

  async function init(base: string, task: 'segment' | 'faces') {
    if (task === 'segment' ? segmenter : detector) return
    const V = await import('@mediapipe/tasks-vision')
    const files = { wasmLoaderPath: `${base}wasm/vision_wasm_module_internal.js`, wasmBinaryPath: `${base}wasm/vision_wasm_module_internal.wasm` }
    const load = async (name: string) => { const r = await scope.fetch(base + name); if (!r.ok) throw new Error(`${name} ${r.status}`); return new Uint8Array(await r.arrayBuffer()) }
    // Processeur plutôt que carte graphique : même résultat à chaque passage, et la carte reste libre pour le montage.
    if (task === 'segment') segmenter = await V.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetBuffer: await load('selfie_segmenter_landscape.tflite'), delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false })
    else detector = await V.FaceDetector.createFromOptions(files, { baseOptions: { modelAssetBuffer: await load('blaze_face_full_range.tflite'), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.4 })
  }
  /** Pixels d'une image, sans passer par un canevas quand le décodeur donne déjà luminance et couleurs séparées. */
  async function read(frame: VideoFrame | ImageBitmap, rot: number, side: number): Promise<Picture> {
    const fw = 'displayWidth' in frame ? frame.displayWidth : frame.width, fh = 'displayHeight' in frame ? frame.displayHeight : frame.height
    if (!rot && 'format' in frame && (frame.format === 'NV12' || frame.format === 'I420') && frame.visibleRect && frame.visibleRect.width === fw && frame.visibleRect.height === fh) {
      const n = frame.allocationSize()
      if (store.length < n) store = new Uint8Array(n)
      const l = await frame.copyTo(store), nv = frame.format === 'NV12', cs = frame.colorSpace
      return { w: fw, h: fh, d: store, y: l[0].offset, ys: l[0].stride, u: l[1].offset, v: nv ? l[1].offset + 1 : l[2].offset, cs: l[1].stride, cp: nv ? 2 : 1, full: !!cs?.fullRange, hd: cs?.matrix ? cs.matrix !== 'smpte170m' && cs.matrix !== 'bt470bg' : fh >= 720 }
    }
    const turn = rot % 180 !== 0, k = Math.min(1, (side * 1.5) / Math.max(fw, fh)), w = Math.max(2, Math.round((turn ? fh : fw) * k)), h = Math.max(2, Math.round((turn ? fw : fh) * k))
    if (flat.width !== w || flat.height !== h) { flat.width = w; flat.height = h }
    g.setTransform(1, 0, 0, 1, w / 2, h / 2); g.rotate((rot * Math.PI) / 180)
    // Fond blanc sous les images transparentes.
    g.fillStyle = '#fff'; g.fillRect(-w - h, -w - h, 2 * (w + h), 2 * (w + h))
    g.drawImage(frame, turn ? -h / 2 : -w / 2, turn ? -w / 2 : -h / 2, turn ? h : w, turn ? w : h)
    g.setTransform(1, 0, 0, 1, 0, 0)
    return { w, h, d: g.getImageData(0, 0, w, h).data, y: 0, ys: w * 4, u: 0, v: 0, cs: 0, cp: 0, full: true, hd: true }
  }
  /** Une passe du modèle sur une partie de l'image (en fractions). */
  function pass(p: Picture, z: Roi): Float32Array {
    shrink(p, z, input)
    const r = segmenter!.segment(input), out = r.confidenceMasks![0].getAsFloat32Array().slice()
    r.close()
    return out
  }
  async function matte(frame: VideoFrame | ImageBitmap, key: string, t: number, rot: number, fine: boolean) {
    const side = fine ? 960 : 640, p = await read(frame, rot, side), k = Math.min(1, side / Math.max(p.w, p.h)), q = fine ? 3 : 2
    // Grille de travail : 320 points de long, le masque rendu en fait deux ou trois fois plus.
    const w = Math.max(16, Math.round((p.w * k) / q)), h = Math.max(16, Math.round((p.h * k) / q)), gw = w * q, gh = h * q
    const luma = light(p, gw, gh), small = halve(luma, gw, gh, q), full = resize(pass(p, { x: 0, y: 0, w: 1, h: 1 }), 256, 144, w, h), z = focus(full, w, h)
    if (z) {
      const x0 = Math.round(z.x * w), y0 = Math.round(z.y * h), pw = Math.round((z.x + z.w) * w) - x0, ph = Math.round((z.y + z.h) * h) - y0
      blendRoi(full, w, h, resize(pass(p, { x: x0 / w, y: y0 / h, w: pw / w, h: ph / h }), 256, 144, pw, ph), pw, ph, x0, y0)
    }
    const trail = smooth(trails.get(key), full, small, w, h, t)
    trails.delete(key); trails.set(key, trail)
    while (trails.size > 12) trails.delete(trails.keys().next().value!)
    return unturn(refine(trail.mask, small, w, h, luma, gw, gh), gw, gh, rot)
  }
  function faces(frame: ImageBitmap): Face[] {
    const { width: W, height: H } = frame
    return detector!.detect(frame).detections.flatMap(d => d.boundingBox ? [{ x: d.boundingBox.originX / W, y: d.boundingBox.originY / H, w: d.boundingBox.width / W, h: d.boundingBox.height / H, score: d.categories[0]?.score ?? 0 }] : [])
  }

  // Une demande à la fois, dans l'ordre d'arrivée : le lissage dépend de cet ordre.
  let queue: Promise<void> = Promise.resolve()
  scope.onmessage = e => {
    const m = e.data
    if (m.cmd === 'tick') { clearInterval(timer); if (m.every > 0) timer = setInterval(() => scope.postMessage({ tick: true }), m.every) as unknown as number; return }
    queue = queue.then(async () => {
      if (m.cmd === 'forget') { if (m.key === undefined) trails.clear(); else trails.delete(m.key); return }
      try {
        if (m.cmd === 'init') { await init(m.base, m.task); scope.postMessage({ id: m.id }) }
        else if (m.cmd === 'segment') { const r = await matte(m.frame, m.key, m.t, m.rot, m.fine); scope.postMessage({ id: m.id, ...r }, [r.data.buffer]) }
        else scope.postMessage({ id: m.id, faces: faces(m.frame) })
      } catch (err) { scope.postMessage({ id: m.id, error: err instanceof Error ? err.message : String(err) }) } finally { if ('frame' in m) m.frame.close() }
    })
  }
}
