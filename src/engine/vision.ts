/**
 * Analyses d'image : changements de plan, recadrage automatique, suivi d'un point, stabilisation.
 * Tout se fait sur une version réduite de la vidéo, image par image, en rendant la main à l'interface entre deux images.
 * Les instants sont ceux de la source ; les images clés rendues sont en temps du clip et se posent telles quelles.
 */
import { type VideoSample, VideoSampleSink } from 'mediabunny'
import { type Anim, type Asset, type Clip, type Key, clamp, lerp, sourceTime, val } from '../model.ts'
import { L } from '../i18n.ts'
import { VisionLink } from './cutout.ts'
import { MediaError, mediaOf } from './media.ts'

export interface Job { signal?: AbortSignal; onProgress?: (done: number) => void }
const round = (v: number) => Math.round(v * 1e5) / 1e5

// --- Images réduites -----------------------------------------------------------------
export interface Gray { d: Float32Array; w: number; h: number }
/** Rend la main au navigateur, sans le ralentissement des minuteries d'un onglet caché. */
const breathe = () => new Promise<void>(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r() }; c.port2.postMessage(0) })

/** Parcourt les images de la source entre deux instants, redressées et ramenées à `side` pixels de long. */
async function walk(a: Asset, from: number, to: number, side: number, job: Job, fn: (px: Uint8ClampedArray, w: number, h: number, t: number, c: OffscreenCanvas) => void | Promise<void>) {
  const v = mediaOf(a.id)?.video
  if (!v) throw new MediaError(L('Cette analyse demande une vidéo.', 'This analysis needs a video.'), 'video')
  const k = Math.min(1, side / Math.max(a.width, a.height)), w = Math.max(16, Math.round((a.width * k) / 2) * 2), h = Math.max(16, Math.round((a.height * k) / 2) * 2)
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true, alpha: false })!, span = Math.max(1e-3, to - from)
  let last = performance.now()
  job.signal?.throwIfAborted()
  for await (const s of new VideoSampleSink(v).samples(Math.max(0, from), to + 1e-3) as AsyncIterable<VideoSample>) {
    const t = s.timestamp
    try { s.drawWithFit(g, { fit: 'fill' }) } finally { s.close() }
    job.signal?.throwIfAborted()
    const p = fn(g.getImageData(0, 0, w, h).data, w, h, t, c)
    if (p) await p
    job.onProgress?.(clamp((t - from) / span, 0, 1))
    if (performance.now() - last > 10) { await breathe(); last = performance.now() }
    job.signal?.throwIfAborted()
  }
  job.onProgress?.(1)
}
export function toGray(px: ArrayLike<number>, w: number, h: number): Gray {
  const d = new Float32Array(w * h)
  for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = px[j] * 0.2126 + px[j + 1] * 0.7152 + px[j + 2] * 0.0722
  return { d, w, h }
}
/** Pyramide : chaque niveau fait la moitié du précédent. */
export function pyramid(g: Gray, levels: number): Gray[] {
  const out = [g]
  while (out.length < levels) {
    const p = out[out.length - 1], w = p.w >> 1, h = p.h >> 1
    if (w < 12 || h < 12) break
    const d = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * p.w + x * 2; d[y * w + x] = (p.d[i] + p.d[i + 1] + p.d[i + p.w] + p.d[i + p.w + 1]) / 4 }
    out.push({ d, w, h })
  }
  return out
}
function at(g: Gray, x: number, y: number) {
  x = x < 0 ? 0 : x > g.w - 1.001 ? g.w - 1.001 : x; y = y < 0 ? 0 : y > g.h - 1.001 ? g.h - 1.001 : y
  const i = x | 0, j = y | 0, u = x - i, v = y - j, o = j * g.w + i, d = g.d
  return (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[o + g.w] * (1 - u) + d[o + g.w + 1] * u) * v
}

// --- Changements de plan ---------------------------------------------------------------
interface Look { t: number; hist: Float32Array; tile: Float32Array }
const GRID_X = 16, GRID_Y = 9
/** Résumé d'une image : répartition des couleurs et luminance moyenne d'une grille de 16×9 cases. */
export function look(px: ArrayLike<number>, w: number, h: number, t: number): Look {
  const hist = new Float32Array(16 * 6 * 6), tile = new Float32Array(GRID_X * GRID_Y), cnt = new Float32Array(GRID_X * GRID_Y), k = 1 / (w * h)
  for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j += 4) {
    const r = px[j], g = px[j + 1], b = px[j + 2], l = r * 0.299 + g * 0.587 + b * 0.114
    // Teintes en écart à la luminance : un simple changement d'exposition les bouge peu. Chaque point est partagé entre
    // cases voisines, sinon un rien suffirait à le faire changer de case.
    const u = clamp((b - l) / 40 + 2.5, 0, 4.999), v = clamp((r - l) / 40 + 2.5, 0, 4.999), i = u | 0, n = v | 0, fu = u - i, fv = v - n, o = (Math.min(15, l / 16) | 0) * 36 + i * 6 + n
    hist[o] += k * (1 - fu) * (1 - fv); hist[o + 1] += k * (1 - fu) * fv; hist[o + 6] += k * fu * (1 - fv); hist[o + 7] += k * fu * fv
    const c = ((y * GRID_Y / h) | 0) * GRID_X + ((x * GRID_X / w) | 0)
    tile[c] += l; cnt[c]++
  }
  for (let i = 0; i < tile.length; i++) tile[i] /= cnt[i] || 1
  return { t, hist, tile }
}
/** Écart entre deux images, de 0 (même plan) à 1. La grille tolère un déplacement d'une case, l'histogramme n'a pas de position. */
export function apart(a: Look, b: Look) {
  let dh = 0, dt = 0
  // Histogrammes cumulés en luminance : glisser d'une case à la voisine coûte peu.
  for (let c = 0; c < 36; c++) { let s = 0; for (let l = 0; l < 16; l++) { s += a.hist[l * 36 + c] - b.hist[l * 36 + c]; dh += Math.abs(s) } }
  for (let y = 0; y < GRID_Y; y++) for (let x = 0; x < GRID_X; x++) {
    const v = a.tile[y * GRID_X + x]
    let best = 1e9
    for (let j = Math.max(0, y - 1); j <= Math.min(GRID_Y - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(GRID_X - 1, x + 1); i++) best = Math.min(best, Math.abs(v - b.tile[j * GRID_X + i]))
    dt += best
  }
  return Math.min(1, dh / 2.5) * 0.5 + Math.min(1, dt / tileMax) * 0.5
}
const tileMax = GRID_X * GRID_Y * 45
/** Repère les coupes au fil des images. `limit` : écart minimal, plus bas = plus sensible. */
export class Cuts {
  readonly found: number[] = []
  private seen: Look[] = []
  private steps: number[] = []
  constructor(private limit = 0.16, private min = 0.3) {}
  push(l: Look) { this.steps.push(this.seen.length ? apart(this.seen[this.seen.length - 1], l) : 0); this.seen.push(l); if (this.seen.length > 17) { this.seen.shift(); this.steps.shift() } if (this.seen.length === 17) this.judge(8) }
  /** Juge les dernières images, qui n'ont pas de suite complète. */
  end() { for (let i = this.seen.length < 17 ? 1 : 9; i < this.seen.length; i++) this.judge(i); return this.found }
  private judge(i: number) {
    const s = this.steps[i], n = this.seen
    if (s < this.limit) return
    const around = this.steps.filter((_, j) => j !== i && j > 0 && Math.abs(j - i) <= 8)
    // Une coupe est un saut isolé : plus fort que le mouvement qui l'entoure, et unique dans son voisinage.
    if (around.some((v, j) => v > s || (v === s && j < i))) return
    const calm = [...around].sort((a, b) => a - b)[Math.floor(around.length * 0.6)] ?? 0
    if (s < calm * 2.5 + 0.05) return
    // Un éclair revient à l'image d'avant : on compare de part et d'autre, quelques images plus loin.
    for (let k = 1; k <= 6 && i + k < n.length; k++) if (apart(n[i - 1], n[i + k]) < this.limit * 0.62) return
    // La fin d'un éclair, vue comme un saut : l'image d'avant l'éclair ressemble déjà à celle-ci.
    for (let k = 2; k <= 7 && i - k >= 0; k++) if (apart(n[i - k], n[i]) < this.limit * 0.62) return
    const t = n[i].t
    if (!this.found.length || t - this.found[this.found.length - 1] >= this.min) this.found.push(t)
  }
}
/** Instants (dans la source) de la première image de chaque nouveau plan. */
export async function detectScenes(a: Asset, o: Job & { from?: number; to?: number; /** 0 à 1, 0,5 par défaut. */ sensitivity?: number } = {}): Promise<number[]> {
  const cuts = new Cuts(lerp(0.26, 0.06, o.sensitivity ?? 0.5))
  await walk(a, o.from ?? 0, o.to ?? a.duration, 128, o, (px, w, h, t) => cuts.push(look(px, w, h, t)))
  return cuts.end().map(round)
}

// --- Du temps de la source au temps du clip -------------------------------------------------
const spanOf = (c: Clip, fps: number): [number, number] => { const a = sourceTime(c, 0, fps), b = sourceTime(c, c.dur, fps); return [Math.min(a, b), Math.max(a, b)] }
/** Temps local où le clip affiche l'instant `src`. Fonctionne avec vitesse, rampe et lecture inversée. */
export function localOf(c: Clip, src: number, fps = 30) {
  if (c.freeze) return 0
  let a = 0, b = c.dur
  const up = !c.reverse
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2, s = sourceTime(c, m, fps); if (up ? s < src : s > src) a = m; else b = m }
  return (a + b) / 2
}
/** Retire les images clés inutiles : celles qu'une ligne droite entre leurs voisines donne déjà à `tol` près. */
export function thin(keys: Key[], tol: number): Key[] {
  if (keys.length < 3) return keys
  const keep = new Uint8Array(keys.length), todo: [number, number][] = [[0, keys.length - 1]]
  keep[0] = keep[keys.length - 1] = 1
  while (todo.length) {
    const [i, j] = todo.pop()!, a = keys[i], b = keys[j]
    let worst = tol, w = -1
    for (let k = i + 1; k < j; k++) { const e = Math.abs(keys[k].v - lerp(a.v, b.v, (keys[k].t - a.t) / (b.t - a.t || 1))); if (e > worst) { worst = e; w = k } }
    if (w > 0) { keep[w] = 1; todo.push([i, w], [w, j]) }
  }
  return keys.filter((_, i) => keep[i])
}
/** Moyenne pondérée par une cloche de largeur `sigma` (secondes), sans décalage dans le temps. */
export function bell(ts: number[], vs: number[], sigma: number, weights?: number[]): number[] {
  return ts.map((t, i) => {
    let s = 0, n = 0
    const add = (j: number) => { const d = (ts[j] - t) / sigma, k = Math.exp(-0.5 * d * d) * (weights?.[j] ?? 1); s += vs[j] * k; n += k }
    for (let j = i; j >= 0 && t - ts[j] < 3 * sigma; j--) add(j)
    for (let j = i + 1; j < ts.length && ts[j] - t < 3 * sigma; j++) add(j)
    return n > 1e-9 ? s / n : vs[i]
  })
}
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0 }
const portion = (v: number[], p: number) => { const s = [...v].sort((a, b) => a - b); return s[clamp(Math.round((s.length - 1) * p), 0, s.length - 1)] ?? 0 }

// --- Recadrage automatique -------------------------------------------------------------------
/** Ce qu'il faut garder dans le cadre à un instant : centre et taille en fraction de l'image, confiance de 0 à 1. */
export interface Interest { t: number; x: number; y: number; h: number; sure: number; face: boolean }
export interface Reframe { fit: 'cover'; x: Anim; y: Anim; scale: Anim; /** Part des images où un visage a été vu. */ faces: number }

/** Sans visage : la bande la plus intéressante (détails, mouvement, peau, avec une préférence pour le centre). */
export function interest(px: ArrayLike<number>, w: number, h: number, before: Gray | null, share: number): { x: number; y: number; sure: number; gray: Gray } {
  const gray = toGray(px, w, h), g = gray.d, cols = new Float32Array(w), rows = new Float32Array(h)
  let shift = 0
  // Un mouvement d'ensemble (caméra) ne désigne pas un sujet.
  if (before) { for (let i = 0; i < g.length; i += 3) shift += Math.abs(g[i] - before.d[i]); shift /= g.length / 3 }
  let total = 0
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, j = i * 4, r = px[j], gg = px[j + 1], b = px[j + 2]
    const edge = Math.min(60, Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w])) / 60
    const move = before ? clamp((Math.abs(g[i] - before.d[i]) - 1.5 * shift - 6) / 40, 0, 1) : 0
    const skin = r > 90 && r > gg * 1.12 && gg > b * 0.95 && r - Math.min(gg, b) > 18 && r - gg < 110 ? 1 : 0
    const u = x / w - 0.5, v = y / h - 0.5, s = (0.35 * edge + 1.6 * move + 0.5 * skin) * (1 - 0.7 * (u * u + v * v) * 2)
    cols[x] += s; rows[y] += s; total += s
  }
  const best = (a: Float32Array, part: number) => {
    const n = a.length, k = clamp(Math.round(n * part), 1, n)
    let s = 0, m = -1, sum = 0, sw = 0
    for (let i = 0; i < n; i++) { s += a[i]; if (i >= k) s -= a[i - k]; if (i >= k - 1 && s > m) m = s }
    // Plusieurs positions se valent souvent : on prend le centre de celles qui sont proches de la meilleure.
    s = 0
    for (let i = 0; i < n; i++) { s += a[i]; if (i >= k) s -= a[i - k]; if (i >= k - 1 && s > m * 0.985) { sum += (i - (k - 1) / 2) * s; sw += s } }
    return { c: sw ? (sum / sw + 0.5) / n : 0.5, gain: total ? m / total : part }
  }
  const bx = best(cols, share), by = best(rows, 0.5)
  return { x: bx.c, y: by.c, sure: clamp((bx.gain - share) / Math.max(0.05, 1 - share), 0.05, 1) * 0.6, gray }
}
/** Trajectoire calme d'un plan : fixe si le sujet bouge peu, sinon un déplacement lent. Rend une position par instant. */
export function calm(ts: number[], vs: number[], sure: number[], room: number): number[] {
  if (!ts.length) return []
  const m = vs.map((_, i) => median(vs.slice(Math.max(0, i - 2), i + 3)))
  if (portion(m, 0.95) - portion(m, 0.05) < room * 0.45) { const v = weighted(m, sure); return vs.map(() => v) }
  // Marge morte : le cadre ne bouge que si le sujet s'éloigne vraiment, puis la cloche arrondit départs et arrivées.
  const dead = room * 0.12
  let c = weighted(m.slice(0, 5), sure.slice(0, 5))
  const held = m.map(v => (c = v > c + dead ? v - dead : v < c - dead ? v + dead : c))
  return bell(ts, bell(ts, held, 0.45, sure), 0.35)
}
function weighted(v: number[], w: number[]) {
  // Médiane pondérée : une fausse détection ne déplace pas le cadre.
  const o = v.map((x, i) => [x, w[i] ?? 1]).sort((a, b) => a[0] - b[0]), half = o.reduce((s, x) => s + x[1], 0) / 2
  let s = 0
  for (const [x, k] of o) { s += k; if (s >= half) return x }
  return v[0] ?? 0.5
}
/** Transforme les centres d'intérêt en images clés, plan par plan. */
export function reframeKeys(seen: Interest[], cuts: number[], a: Pick<Asset, 'width' | 'height'>, c: Clip, ratio: number, fps: number, zoom: number): Omit<Reframe, 'faces'> {
  const k = c.crop ?? { l: 0, t: 0, r: 0, b: 0 }, sw = a.width * (1 - k.l - k.r), sh = a.height * (1 - k.t - k.b), f = Math.max(ratio / sw, 1 / sh)
  // Taille du clip à l'échelle 1, en largeurs et hauteurs de cadre.
  const bw = (sw * f) / ratio, bh = sh * f, ks = { x: [] as Key[], y: [] as Key[], scale: [] as Key[] }
  const edges = [-Infinity, ...cuts, Infinity], shots = edges.slice(1).map((e, i) => seen.filter(s => s.t >= edges[i] - 1e-4 && s.t < e - 1e-4)).filter(s => s.length)
  for (const shot of c.reverse ? shots.reverse() : shots) {
    const list = c.reverse ? [...shot].reverse() : shot, ts = list.map(s => localOf(c, s.t, fps))
    const faces = list.filter(s => s.face), size = faces.length > list.length * 0.3 ? median(faces.map(s => s.h)) : 0
    // Visage lointain : on se rapproche un peu, une fois pour tout le plan.
    const s = size ? clamp(0.13 / (size * bh / (1 - k.t - k.b)), 1, zoom) : 1
    const line = (axis: 'x' | 'y', full: number, lo: number, hi: number, flip: boolean | undefined, aim: number) => {
      const big = full * s, room = 1 / big
      const raw = list.map(p => { const u = clamp((p[axis] - lo) / (1 - lo - hi), 0, 1); return flip ? 1 - u : u })
      return calm(ts, raw, list.map(p => p.sure), Math.min(1, room)).map(u => clamp((0.5 - u) * big + aim, -Math.max(0, big - 1) / 2, Math.max(0, big - 1) / 2))
    }
    const xs = line('x', bw, k.l, k.r, c.flipH, 0), ys = line('y', bh, k.t, k.b, c.flipV, size ? -0.1 : 0)
    const put = (out: Key[], vs: number[], tol: number) => {
      const keys = thin(ts.map((t, i) => ({ t: round(Math.max(0, t)), v: round(vs[i]), e: 'linear' as const })), tol)
      const flat = keys.every(q => Math.abs(q.v - keys[0].v) < tol) ? keys.slice(0, 1) : keys
      // Entre deux plans, la valeur saute exactement à la coupe.
      if (out.length) out[out.length - 1] = { ...out[out.length - 1], e: 'hold' }
      out.push(...flat)
    }
    put(ks.x, xs, 0.004); put(ks.y, ys, 0.004); put(ks.scale, ts.map(() => s), 0.004)
  }
  const tidy = (q: Key[], none: number): Anim => (!q.length ? none : q.every(p => Math.abs(p.v - q[0].v) < 1e-4) ? q[0].v : q)
  return { fit: 'cover', x: tidy(ks.x, 0), y: tidy(ks.y, 0), scale: tidy(ks.scale, 1) }
}
/**
 * Garde le sujet dans un cadre d'un autre format (`ratio` = largeur / hauteur, 9/16 pour la verticale). Les valeurs
 * rendues remplacent fit, x, y et scale du clip ; appliquées, elles couvrent tout le cadre.
 */
export async function autoReframe(a: Asset, c: Clip, ratio: number, o: Job & { fps?: number; /** Zoom maximal sur un visage lointain. */ zoom?: number } = {}): Promise<Reframe> {
  const fps = o.fps ?? 30, [from, to] = spanOf(c, fps), end = c.freeze ? from + 0.5 / (a.fps || 30) : to, cuts = new Cuts(), seen: Interest[] = []
  const k = c.crop ?? { l: 0, t: 0, r: 0, b: 0 }, ar = (a.width * (1 - k.l - k.r)) / (a.height * (1 - k.t - k.b)), share = clamp(ratio / ar, 0.1, 1)
  const link = new VisionLink('faces'), fine = 640, tiny = new OffscreenCanvas(96, Math.max(16, Math.round((96 * a.height) / a.width))), tg = tiny.getContext('2d', { willReadFrequently: true, alpha: false })!
  let next = -Infinity, before: Gray | null = null, withFaces = true, lead: { x: number; y: number } | null = null
  try {
    await walk(a, from, end, fine, o, async (_, w, h, t, canvas) => {
      tg.drawImage(canvas, 0, 0, tiny.width, tiny.height)
      const small = tg.getImageData(0, 0, tiny.width, tiny.height).data
      cuts.push(look(small, tiny.width, tiny.height, t))
      if (t < next) return
      next = t + 0.16
      let hit: Interest | null = null
      if (withFaces) {
        try {
          // Image entière, puis deux moitiés agrandies pour les visages lointains.
          const views = [[0, 0, w, h]]
          let list = await look4(canvas, views[0])
          if (!list.some(f => f.h > 0.12) && w > h) for (const v of [[0, 0, w * 0.6, h], [w * 0.4, 0, w * 0.6, h]]) list = list.concat(await look4(canvas, v))
          const good = list.filter(f => f.score > 0.5).sort((p, q) => weight(q, lead) - weight(p, lead)), main = good[0]
          if (main) {
            // Les autres visages comptent s'ils tiennent dans le même cadre que le principal.
            const near = good.filter(f => f.h > main.h * 0.5 && Math.abs(f.x + f.w / 2 - main.x - main.w / 2) < share * 0.55 * (1 - k.l - k.r))
            const x0 = Math.min(...near.map(f => f.x)), x1 = Math.max(...near.map(f => f.x + f.w))
            hit = { t, x: (x0 + x1) / 2, y: main.y + main.h / 2, h: main.h, sure: 1, face: true }
            lead = { x: main.x + main.w / 2, y: main.y + main.h / 2 }
          }
        } catch (e) { if (o.signal?.aborted) throw e; withFaces = false }
      }
      const i = interest(small, tiny.width, tiny.height, before, share)
      before = i.gray
      seen.push(hit ?? { t, x: i.x, y: i.y, h: 0, sure: i.sure, face: false })
    })
  } finally { link.close() }
  // Dans un plan où l'on voit des visages, les images sans visage ne comptent presque pas.
  const found = cuts.end(), shotOf = (t: number) => found.filter(x => t >= x - 1e-4).length, faces = new Map<number, number>(), all = new Map<number, number>()
  for (const s of seen) { const n = shotOf(s.t); all.set(n, (all.get(n) ?? 0) + 1); if (s.face) faces.set(n, (faces.get(n) ?? 0) + 1) }
  const used = seen.filter(s => { const n = shotOf(s.t); return s.face || (faces.get(n) ?? 0) < all.get(n)! * 0.25 })
  return { ...reframeKeys(used, found, a, c, ratio, fps, o.zoom ?? 1.25), faces: seen.length ? seen.filter(s => s.face).length / seen.length : 0 }

  async function look4(src: OffscreenCanvas, [x, y, w, h]: number[]) {
    const r = await link.ask({ cmd: 'faces', frame: await createImageBitmap(src, x, y, w, h) })
    return (r.faces ?? []).map(f => ({ score: f.score, x: (x + f.x * w) / src.width, y: (y + f.y * h) / src.height, w: (f.w * w) / src.width, h: (f.h * h) / src.height }))
  }
}
/** Le plus grand visage l'emporte, avec une fidélité à celui que l'on suivait déjà. */
const weight = (f: { x: number; y: number; w: number; h: number; score: number }, lead: { x: number; y: number } | null) => f.h * f.score * (lead && Math.hypot(f.x + f.w / 2 - lead.x, f.y + f.h / 2 - lead.y) < 0.12 ? 1.6 : 1)

// --- Suivi d'un point ----------------------------------------------------------------------------
export interface Tracked { t: number; x: number; y: number; /** Taille par rapport au départ. */ scale: number; /** Ressemblance avec le départ, de 0 à 1. */ score: number }
export interface Track { points: Tracked[]; /** Instant où l'objet a été perdu (caché, sorti du cadre, coupe). */ lostAt: number | null }
const N = 24
/** Relève un carré de N×N points autour d'un centre, ramené à moyenne nulle et écart type 1. */
function patch(p: Gray[], cx: number, cy: number, side: number): { v: Float32Array; dev: number } {
  const l = clamp(Math.floor(Math.log2(side / N)), 0, p.length - 1), g = p[l], k = 1 / (1 << l), step = (side * k) / N, x0 = (cx + 0.5) * k - 0.5 - (step * (N - 1)) / 2, y0 = (cy + 0.5) * k - 0.5 - (step * (N - 1)) / 2, out = new Float32Array(N * N)
  let m = 0
  for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o++) m += out[o] = at(g, x0 + i * step, y0 + j * step)
  m /= N * N
  let s = 0
  for (let o = 0; o < out.length; o++) { out[o] -= m; s += out[o] * out[o] }
  const dev = Math.sqrt(s / out.length), q = 1 / Math.max(dev, 1e-3)
  for (let o = 0; o < out.length; o++) out[o] *= q
  return { v: out, dev }
}
/** Ressemblance rapide, sur un point sur quatre : sert à dégrossir la recherche. */
function rough(p: Gray[], tpl: Float32Array, cx: number, cy: number, side: number) {
  const l = clamp(Math.floor(Math.log2(side / N)), 0, p.length - 1), g = p[l], k = 1 / (1 << l), step = (side * k) / N, x0 = (cx + 0.5) * k - 0.5 - (step * (N - 1)) / 2, y0 = (cy + 0.5) * k - 0.5 - (step * (N - 1)) / 2
  let m = 0, q = 0, r = 0, u = 0, w = 0
  for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) { const v = at(g, x0 + i * step, y0 + j * step), z = tpl[j * N + i]; m += v; q += v * v; r += v * z; u += z; w += z * z }
  const n = (N * N) / 4, a = q - (m * m) / n, b = w - (u * u) / n
  return a < 1e-3 || b < 1e-3 ? 0 : (r - (m * u) / n) / Math.sqrt(a * b)
}
const alike = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / a.length }
/** Ajuste position et taille au centième de pixel près pour que l'image colle au modèle (moindres carrés). */
function settle(p: Gray[], tpl: Float32Array, x: number, y: number, side: number, s: number) {
  const x0 = x, y0 = y, s0 = s
  let best = { x, y, s, score: alike(tpl, patch(p, x, y, side * s).v) }
  for (let it = 0; it < 12; it++) {
    const c = patch(p, x, y, side * s).v, e = (side * s) / N
    const A = [0, 0, 0, 0, 0, 0], B = [0, 0, 0]
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const o = j * N + i, gx = (c[o + 1] - c[o - 1]) / 2, gy = (c[o + N] - c[o - N]) / 2, gs = gx * (i - (N - 1) / 2) + gy * (j - (N - 1) / 2), r = tpl[o] - c[o]
      A[0] += gx * gx; A[1] += gx * gy; A[2] += gx * gs; A[3] += gy * gy; A[4] += gy * gs; A[5] += gs * gs
      B[0] += gx * r; B[1] += gy * r; B[2] += gs * r
    }
    // La taille est retenue par un petit poids : sur un objet sans relief, elle ne doit pas partir seule.
    A[0] += 1e-3; A[3] += 1e-3; A[5] *= 1.02; A[5] += 1
    const [a, b, cc, d, ee, f] = A, det = a * (d * f - ee * ee) - b * (b * f - ee * cc) + cc * (b * ee - d * cc)
    if (Math.abs(det) < 1e-6) break
    const dx = (B[0] * (d * f - ee * ee) - b * (B[1] * f - ee * B[2]) + cc * (B[1] * ee - d * B[2])) / det
    const dy = (a * (B[1] * f - ee * B[2]) - B[0] * (b * f - ee * cc) + cc * (b * B[2] - B[1] * cc)) / det
    const ds = (a * (d * B[2] - B[1] * ee) - b * (b * B[2] - B[1] * cc) + B[0] * (b * ee - d * cc)) / det
    x += clamp(dx, -2, 2) * e; y += clamp(dy, -2, 2) * e; s *= 1 + clamp(ds, -0.04, 0.04)
    if (Math.hypot(x - x0, y - y0) > side * 0.5 || Math.abs(Math.log(s / s0)) > 0.25) break
    const score = alike(tpl, patch(p, x, y, side * s).v)
    if (score > best.score) best = { x, y, s, score }
    if (Math.hypot(dx, dy) < 0.003 && Math.abs(ds) < 2e-4) break
  }
  return best
}
/** Suivi image par image ; sépare le calcul du décodage pour pouvoir le tester seul. */
export class Follower {
  private first?: Float32Array
  private recent?: Float32Array
  private vx = 0
  private vy = 0
  private s = 1
  private misses = 0
  lost = false
  /** Position en pixels de l'image réduite, `side` = côté du carré suivi. */
  constructor(private x: number, private y: number, private side: number) {}
  next(g: Gray): { x: number; y: number; scale: number; score: number } | null {
    const p = pyramid(g, 4)
    if (!this.first) {
      const f = patch(p, this.x, this.y, this.side)
      this.first = f.v.slice(); this.recent = f.v.slice()
      return { x: this.x, y: this.y, scale: 1, score: 1 }
    }
    if (this.lost) return null
    const px = this.x + this.vx, py = this.y + this.vy, side = this.side * this.s, reach = (Math.max(g.w, g.h) * 0.05 + Math.hypot(this.vx, this.vy) * 0.6) * (1 + Math.min(2, this.misses * 0.5)), step = Math.max(1, side / 14)
    // Recherche large et grossière autour de l'endroit attendu, puis ajustement fin.
    const n = Math.ceil(reach / step), tops: { x: number; y: number; q: number }[] = []
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const x = px + i * step, y = py + j * step
      if (x < 0 || y < 0 || x > g.w - 1 || y > g.h - 1) continue
      const q = rough(p, this.recent!, x, y, side) - 0.12 * (Math.hypot(i, j) / n)
      if (tops.length < 3 || q > tops[tops.length - 1].q) { const twin = tops.findIndex(z => Math.hypot(z.x - x, z.y - y) < step * 2.5); if (twin >= 0) { if (tops[twin].q < q) tops[twin] = { x, y, q } } else tops.push({ x, y, q }); tops.sort((a, b) => b.q - a.q); tops.length = Math.min(3, tops.length) }
    }
    let hit: ReturnType<typeof settle> | null = null, sure = 0
    for (const c of tops) {
      const a = settle(p, this.recent!, c.x, c.y, this.side, this.s), b = settle(p, this.first, a.x, a.y, this.side, a.s)
      // Le modèle de départ corrige la dérive ; le modèle récent prend le relais si l'objet a changé d'aspect.
      const h = b.score > 0.72 && b.score > a.score - 0.2 ? b : a, q = h.score - 0.1 * Math.min(1, Math.hypot(h.x - px, h.y - py) / (reach + 1))
      if (!hit || q > sure) { hit = h; sure = q }
    }
    const inside = hit && hit.x > -side * 0.1 && hit.y > -side * 0.1 && hit.x < g.w + side * 0.1 && hit.y < g.h + side * 0.1
    if (!hit || !inside || hit.score < 0.6) {
      if (++this.misses > 5) { this.lost = true; return null }
      this.x = px; this.y = py; this.vx *= 0.7; this.vy *= 0.7
      return { x: px, y: py, scale: this.s, score: Math.max(0, hit?.score ?? 0) }
    }
    this.vx = this.misses ? 0 : hit.x - this.x; this.vy = this.misses ? 0 : hit.y - this.y; this.misses = 0
    this.x = hit.x; this.y = hit.y; this.s = clamp(hit.s, 0.2, 5)
    if (hit.score > 0.7) { const c = patch(p, hit.x, hit.y, this.side * this.s).v, r = this.recent!; let m = 0; for (let i = 0; i < r.length; i++) { r[i] = r[i] * 0.85 + c[i] * 0.15; m += r[i] * r[i] } const q = 1 / Math.sqrt(m / r.length); for (let i = 0; i < r.length; i++) r[i] *= q }
    return { x: hit.x, y: hit.y, scale: this.s, score: clamp(hit.score, 0, 1) }
  }
}
/**
 * Suit un point (ou une petite zone) de `from` à `to`, instants de la source. `point` est en fraction de l'image droite ;
 * `size` est le côté de la zone suivie, en fraction de la hauteur.
 */
export async function trackPoint(a: Asset, from: number, to: number, point: { x: number; y: number; size?: number }, o: Job = {}): Promise<Track> {
  const points: Tracked[] = [], half = 0.5 / (a.fps || 30)
  let f: Follower | undefined, lostAt: number | null = null, W = 1, H = 1, lastSeen = from
  const stop = new AbortController(), signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal
  try {
    await walk(a, from + 1e-4, to, 640, { ...o, signal }, (px, w, h, t) => {
      W = w; H = h
      f ??= new Follower(point.x * w - 0.5, point.y * h - 0.5, Math.max(14, (point.size ?? 0.14) * h))
      const r = f.next(toGray(px, w, h))
      if (!r) { lostAt = lastSeen; stop.abort(); return }
      if (r.score >= 0.6) lastSeen = t + half
      points.push({ t: round(t), x: round((r.x + 0.5) / W), y: round((r.y + 0.5) / H), scale: round(r.scale), score: Math.round(r.score * 1000) / 1000 })
    })
  } catch (e) { if (o.signal?.aborted || !stop.signal.aborted) throw e; o.onProgress?.(1) }
  return { points: lostAt === null ? points : points.filter(p => p.t <= lostAt!), lostAt }
}
/** Position dans le cadre (fraction, 0 au centre) d'un point de la source, avec la pose du clip à cet instant. */
export function placeOf(host: Clip, local: number, a: Pick<Asset, 'width' | 'height'>, frame: { w: number; h: number }, x: number, y: number) {
  const k = host.crop ?? { l: 0, t: 0, r: 0, b: 0 }, sw = a.width * (1 - k.l - k.r), sh = a.height * (1 - k.t - k.b), s = val(host.scale, local, 1)
  const f = host.fit === 'cover' ? Math.max(frame.w / sw, frame.h / sh) : Math.min(frame.w / sw, frame.h / sh), w = host.fit === 'stretch' ? frame.w : sw * f, h = host.fit === 'stretch' ? frame.h : sh * f
  let u = (x - k.l) / (1 - k.l - k.r) - 0.5, v = (y - k.t) / (1 - k.t - k.b) - 0.5
  if (host.flipH) u = -u
  if (host.flipV) v = -v
  const r = (val(host.rot, local) * Math.PI) / 180, px = u * w * s, py = v * h * s
  return { x: val(host.x, local) + (px * Math.cos(r) - py * Math.sin(r)) / frame.w, y: val(host.y, local) + (px * Math.sin(r) + py * Math.cos(r)) / frame.h, scale: s }
}
/**
 * Accroche un clip (texte, forme, flou) à un point suivi dans `host`. Rend x, y et scale en images clés pour `follower`,
 * qui garde l'écart qu'il a avec le point au début du suivi.
 */
export function followKeys(tr: Track, host: Clip, a: Pick<Asset, 'width' | 'height'>, frame: { w: number; h: number; fps: number }, follower: Clip, resize = false): { x: Key[]; y: Key[]; scale?: Key[] } {
  const x: Key[] = [], y: Key[] = [], scale: Key[] = []
  let dx = 0, dy = 0, s0 = 1, k0 = 1
  const list = tr.points.map(p => ({ p, h: localOf(host, p.t + 1e-4, frame.fps) })).sort((m, n) => m.h - n.h)
  for (const { p, h } of list) {
    const t = host.start + h - follower.start
    if (t < -1 / frame.fps || t > follower.dur + 1 / frame.fps) continue
    const q = placeOf(host, h, a, frame, p.x, p.y), at = Math.max(0, t)
    if (!x.length) { dx = val(follower.x, at) - q.x; dy = val(follower.y, at) - q.y; s0 = val(follower.scale, at, 1); k0 = p.scale * q.scale }
    const g = resize ? (p.scale * q.scale) / k0 : 1
    x.push({ t: round(at), v: round(q.x + dx * g), e: 'linear' }); y.push({ t: round(at), v: round(q.y + dy * g), e: 'linear' }); scale.push({ t: round(at), v: round(s0 * g), e: 'linear' })
  }
  return { x: thin(x, 0.0006), y: thin(y, 0.0006), ...(resize ? { scale: thin(scale, 0.004) } : {}) }
}

// --- Stabilisation ----------------------------------------------------------------------------------
/** Similitude autour du centre de l'image : q = s·R(rot)·p + (x, y). Unités : pixels de l'image réduite, radians. */
export interface Move { x: number; y: number; rot: number; s: number }
const STILL: Move = { x: 0, y: 0, rot: 0, s: 1 }
/** m puis n. */
export function chain(n: Move, m: Move): Move { const c = Math.cos(n.rot) * n.s, s = Math.sin(n.rot) * n.s; return { x: c * m.x - s * m.y + n.x, y: s * m.x + c * m.y + n.y, rot: n.rot + m.rot, s: n.s * m.s } }
export function undo(m: Move): Move { const c = Math.cos(-m.rot) / m.s, s = Math.sin(-m.rot) / m.s; return { x: -(c * m.x - s * m.y), y: -(s * m.x + c * m.y), rot: -m.rot, s: 1 / m.s } }
/** Point le plus « accrochable » (coin) de chaque case d'une grille. */
export function corners(g: Gray, nx = 12, ny = 7): { x: number; y: number }[] {
  const { d, w, h } = g, out: { x: number; y: number; q: number }[] = [], m = 8, cw = (w - 2 * m) / nx, ch = (h - 2 * m) / ny
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let best = { x: 0, y: 0, q: 0 }
    for (let y = Math.floor(m + j * ch); y < m + (j + 1) * ch - 1; y += 2) for (let x = Math.floor(m + i * cw); x < m + (i + 1) * cw - 1; x += 2) {
      let a = 0, b = 0, c = 0
      for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const o = (y + v) * w + x + u, gx = d[o + 1] - d[o - 1], gy = d[o + w] - d[o - w]; a += gx * gx; b += gx * gy; c += gy * gy }
      const q = (a + c) / 2 - Math.sqrt(((a - c) / 2) ** 2 + b * b)
      if (q > best.q) best = { x, y, q }
    }
    if (best.q > 400) out.push(best)
  }
  return out
}
/** Déplacement d'un petit voisinage de A vers B (Lucas-Kanade, du plus petit niveau au plus fin). null si incertain. */
export function shift(A: Gray[], B: Gray[], x: number, y: number, r = 6): { x: number; y: number } | null {
  const n = 2 * r + 1, P = new Float32Array(n * n), X = new Float32Array(n * n), Y = new Float32Array(n * n)
  let dx = 0, dy = 0, err = 0
  for (let l = Math.min(A.length, B.length) - 1; l >= 0; l--) {
    const a = A[l], b = B[l], k = 1 / (1 << l), px = (x + 0.5) * k - 0.5, py = (y + 0.5) * k - 0.5
    let gxx = 0, gxy = 0, gyy = 0
    for (let j = -r, o = 0; j <= r; j++) for (let i = -r; i <= r; i++, o++) {
      const gx = (at(a, px + i + 1, py + j) - at(a, px + i - 1, py + j)) / 2, gy = (at(a, px + i, py + j + 1) - at(a, px + i, py + j - 1)) / 2
      P[o] = at(a, px + i, py + j); X[o] = gx; Y[o] = gy; gxx += gx * gx; gxy += gx * gy; gyy += gy * gy
    }
    const det = gxx * gyy - gxy * gxy
    if (det < 1e-3) { dx *= 2; dy *= 2; continue }
    for (let it = 0; it < 10; it++) {
      let bx = 0, by = 0
      err = 0
      for (let j = -r, o = 0; j <= r; j++) for (let i = -r; i <= r; i++, o++) { const e = P[o] - at(b, px + dx + i, py + dy + j); bx += e * X[o]; by += e * Y[o]; err += Math.abs(e) }
      const ux = (gyy * bx - gxy * by) / det, uy = (gxx * by - gxy * bx) / det
      dx += ux; dy += uy
      if (ux * ux + uy * uy < 1e-4) break
    }
    if (l) { dx *= 2; dy *= 2 }
  }
  err /= n * n
  return err > 14 || !Number.isFinite(dx + dy) || Math.hypot(dx, dy) > A[0].w * 0.25 ? null : { x: dx, y: dy }
}
/** Mouvement d'ensemble entre deux images. Les objets qui bougent à part sont écartés peu à peu. null si rien de fiable. */
export function globalMove(pts: { x: number; y: number }[], ds: ({ x: number; y: number } | null)[], w: number, h: number): Move | null {
  const l = pts.flatMap((p, i) => (ds[i] ? [{ x: p.x + 0.5 - w / 2, y: p.y + 0.5 - h / 2, u: ds[i]!.x, v: ds[i]!.y }] : []))
  if (l.length < 6) return null
  let m: Move = { ...STILL, x: median(l.map(p => p.u)), y: median(l.map(p => p.v)) }, inside = 0
  for (let it = 0; it < 14; it++) {
    const tol = Math.max(0.35, 3 * 0.75 ** it), c = Math.cos(m.rot) * m.s, s = Math.sin(m.rot) * m.s
    let W = 0, mx = 0, my = 0, qx = 0, qy = 0
    inside = 0
    const ws = l.map(p => {
      const e = Math.hypot(c * p.x - s * p.y + m.x - p.x - p.u, s * p.x + c * p.y + m.y - p.y - p.v), k = 1 / (1 + (e / tol) ** 2) ** 2
      if (e < 1) inside++
      W += k; mx += k * p.x; my += k * p.y; qx += k * (p.x + p.u); qy += k * (p.y + p.v)
      return k
    })
    if (W < 1e-6) return null
    mx /= W; my /= W; qx /= W; qy /= W
    let a = 0, b = 0, n = 1e-9
    l.forEach((p, i) => { const x = p.x - mx, y = p.y - my, u = p.x + p.u - qx, v = p.y + p.v - qy; a += ws[i] * (x * u + y * v); b += ws[i] * (x * v - y * u); n += ws[i] * (x * x + y * y) })
    a /= n; b /= n
    m = { s: Math.hypot(a, b), rot: Math.atan2(b, a), x: qx - (a * mx - b * my), y: qy - (b * mx + a * my) }
  }
  return inside < Math.max(6, l.length * 0.25) || Math.abs(m.s - 1) > 0.15 || Math.abs(m.rot) > 0.25 ? null : m
}
/** Le cadre est-il encore couvert quand l'image est déplacée par `m` et agrandie de `z` ? */
function covers(m: Move, z: number, w: number, h: number) {
  const inv = undo({ x: m.x * z, y: m.y * z, rot: m.rot, s: m.s * z }), c = Math.cos(inv.rot) * inv.s, s = Math.sin(inv.rot) * inv.s
  for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) if (Math.abs(c * x - s * y + inv.x) > w / 2 + 0.01 || Math.abs(s * x + c * y + inv.y) > h / 2 + 0.01) return false
  return true
}
/** Corrections à appliquer, image par image, et zoom commun qui cache les bords. */
export function steady(ts: number[], moves: (Move | null)[], w: number, h: number, sigma: number, maxZoom: number): { fix: Move[]; zoom: number } {
  const fix: Move[] = ts.map(() => STILL)
  for (let i = 0; i < ts.length;) {
    // Un plan : une suite d'images dont le mouvement est connu.
    let j = i + 1
    while (j < ts.length && moves[j]) j++
    const path: Move[] = [STILL]
    for (let k = i + 1; k < j; k++) path.push(chain(moves[k]!, path[path.length - 1]))
    const t = ts.slice(i, j), soft = (['x', 'y', 'rot', 's'] as const).map(p => bell(t, path.map(m => (p === 's' ? Math.log(m.s) : m[p])), sigma))
    path.forEach((m, k) => { fix[i + k] = chain({ x: soft[0][k], y: soft[1][k], rot: soft[2][k], s: Math.exp(soft[3][k]) }, undo(m)) })
    i = j
  }
  const need = (m: Move) => { let a = 1, b = 1.6; if (covers(m, a, w, h)) return 1; for (let i = 0; i < 18; i++) { const z = (a + b) / 2; if (covers(m, z, w, h)) b = z; else a = z } return b }
  const zoom = Math.min(maxZoom, Math.max(1, ...fix.map(need)))
  // Au-delà du zoom permis, on corrige moins plutôt que de montrer un bord.
  return { zoom, fix: fix.map(m => { if (covers(m, zoom, w, h)) return m; let a = 0, b = 1; const part = (k: number): Move => ({ x: m.x * k, y: m.y * k, rot: m.rot * k, s: m.s ** k }); for (let i = 0; i < 14; i++) { const k = (a + b) / 2; if (covers(part(k), zoom, w, h)) a = k; else b = k } return part(a) }) }
}
export interface Steady { x: Anim; y: Anim; rot: Anim; scale: Anim; zoom: number; /** Tremblement moyen retiré, en % de la largeur. */ shake: number }
/** Réduit les tremblements. Les images clés rendues remplacent x, y, rot et scale du clip (sa pose actuelle est comprise dedans). */
export async function stabilize(a: Asset, c: Clip, o: Job & { fps?: number; frame?: { w: number; h: number }; /** 0 à 1, 0,5 par défaut. */ strength?: number; maxZoom?: number } = {}): Promise<Steady> {
  const fps = o.fps ?? 30, [from, to] = spanOf(c, fps), ts: number[] = [], moves: (Move | null)[] = []
  let prev: Gray[] | null = null, w = 1, h = 1
  if (!c.freeze) await walk(a, from, to, 480, o, (px, W, H, t) => {
    w = W; h = H
    const p = pyramid(toGray(px, W, H), 4)
    if (prev) { const old = prev, pts = corners(old[0]); moves.push(globalMove(pts, pts.map(q => shift(old, p, q.x, q.y)), W, H)) } else moves.push(null)
    ts.push(t); prev = p
  })
  if (ts.length < 3) return { x: c.x, y: c.y, rot: c.rot, scale: c.scale, zoom: 1, shake: 0 }
  const { fix, zoom } = steady(ts, moves, w, h, lerp(0.15, 1, o.strength ?? 0.5), o.maxZoom ?? 1.2)
  const F = o.frame ?? { w: a.width, h: a.height }, k = c.crop ?? { l: 0, t: 0, r: 0, b: 0 }, sw = a.width * (1 - k.l - k.r), sh = a.height * (1 - k.t - k.b), f = c.fit === 'cover' ? Math.max(F.w / sw, F.h / sh) : Math.min(F.w / sw, F.h / sh)
  // Pixels de l'image réduite vers pixels du cadre. En « étiré », les deux axes ont leur propre échelle.
  const ux = ((c.fit === 'stretch' ? F.w / sw : f) * a.width) / w, uy = ((c.fit === 'stretch' ? F.h / sh : f) * a.height) / h
  const keys = { x: [] as Key[], y: [] as Key[], rot: [] as Key[], scale: [] as Key[] }, tol = { x: 0.15 / F.w, y: 0.15 / F.h, rot: 0.004, scale: 1e-4 }
  // Centre du rognage, en pixels de l'image réduite : la correction tourne autour du centre de l'image, le clip autour de celui du rognage.
  const cx = ((k.l - k.r) / 2) * w, cy = ((k.t - k.b) / 2) * h
  const order = ts.map((t, i) => ({ i, at: localOf(c, t + (c.reverse ? 1 / (a.fps || 30) : 0), fps) })).sort((p, q) => p.at - q.at)
  for (const { i, at: when } of order) {
    // Chaque clé tombe juste avant le changement d'image, et tient jusqu'à la suivante : la correction suit l'image affichée.
    const t = Math.max(0, when - 4e-4), m = fix[i], q = { x: Math.cos(m.rot) * m.s * cx - Math.sin(m.rot) * m.s * cy + m.x - cx, y: Math.sin(m.rot) * m.s * cx + Math.cos(m.rot) * m.s * cy + m.y - cy }
    const s = val(c.scale, when, 1) * zoom, r0 = (val(c.rot, when) * Math.PI) / 180, dx = q.x * ux * s * (c.flipH ? -1 : 1), dy = q.y * uy * s * (c.flipV ? -1 : 1)
    const v = { x: val(c.x, when) + (Math.cos(r0) * dx - Math.sin(r0) * dy) / F.w, y: val(c.y, when) + (Math.sin(r0) * dx + Math.cos(r0) * dy) / F.h, rot: val(c.rot, when) + ((m.rot * 180) / Math.PI) * (!!c.flipH !== !!c.flipV ? -1 : 1), scale: s * m.s }
    for (const n of ['x', 'y', 'rot', 'scale'] as const) { const l = keys[n]; if (!l.length || Math.abs(l[l.length - 1].v - v[n]) > tol[n]) { if (l.length && t - l[l.length - 1].t < 1e-6) l.pop(); l.push({ t: Math.round(t * 1e6) / 1e6, v: Math.round(v[n] * 1e6) / 1e6, e: 'hold' }) } }
  }
  return { ...keys, zoom: round(zoom), shake: round((100 * fix.reduce((s, m) => s + Math.hypot(m.x, m.y), 0)) / fix.length / w) }
}
