/**
 * Formes et autocollants, tous tracés ici : aucune image, donc nets à toute taille et recolorables.
 * w, h et strokeWidth sont en fraction du petit côté du cadre. `radius` (0 à 1) est le réglage propre à la
 * forme : arrondi, finesse d'une étoile, niveau d'une jauge… `knob` donne son nom à l'interface.
 */
import { type Clip, type ShapeStyle, makeClip } from '../model.ts'
import { L } from '../i18n.ts'

type Ctx = OffscreenCanvasRenderingContext2D
type Pt = [number, number]
/** Zone de dessin en pixels ; `t` = épaisseur du trait, `k` = réglage de 0 à 1. */
interface Pen { g: Ctx; w: number; h: number; t: number; k: number; fill: string; stroke: string }
export type ShapeCat = 'base' | 'arrow' | 'bubble' | 'star' | 'crayon' | 'tape' | 'frame' | 'cinema' | 'data'
export const SHAPE_CATS: { id: ShapeCat; fr: string; en: string }[] = [
  { id: 'base', fr: 'Formes', en: 'Shapes' }, { id: 'arrow', fr: 'Flèches', en: 'Arrows' }, { id: 'crayon', fr: 'Crayon gras', en: 'Grease pencil' }, { id: 'bubble', fr: 'Bulles', en: 'Bubbles' },
  { id: 'star', fr: 'Étoiles et éclats', en: 'Stars and bursts' }, { id: 'tape', fr: 'Rubans et étiquettes', en: 'Tapes and labels' }, { id: 'frame', fr: 'Cadres', en: 'Frames' }, { id: 'cinema', fr: 'Cinéma', en: 'Cinema' }, { id: 'data', fr: 'Repères', en: 'Markers' },
]
export interface ShapeDef {
  id: string; fr: string; en: string; cat: ShapeCat
  /** Chemin dans un carré 100 × 100, étiré au format ; vide si la forme est calculée. */
  path: string
  /** Contour seul : la couleur est celle du trait. */
  line?: boolean
  geo?: (w: number, h: number, k: number, t: number) => Path2D
  draw?: (p: Pen) => void
  knob?: { fr: string; en: string }
  /** Réglages conseillés à la pose. */
  def: Partial<ShapeStyle>
}

// --- Outils de tracé -------------------------------------------------------------
/** Polygone aux angles adoucis, saillants ou rentrants. */
export function roundPoly(p: Pick<Path2D, 'moveTo' | 'lineTo' | 'arcTo' | 'closePath'>, pts: Pt[], r: number) {
  const q = pts.filter((a, i) => { const b = pts[(i + pts.length - 1) % pts.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.01 }), n = q.length
  if (n < 3) return
  const len = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
  p.moveTo((q[n - 1][0] + q[0][0]) / 2, (q[n - 1][1] + q[0][1]) / 2)
  for (let i = 0; i < n; i++) {
    const a = q[(i + n - 1) % n], b = q[i], c = q[(i + 1) % n], la = len(a, b), lc = len(b, c)
    const cos = ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (la * lc), half = Math.acos(Math.min(1, Math.max(-1, cos))) / 2
    // Le rayon ne mange jamais plus de la moitié d'un côté, quel que soit l'angle.
    const rr = Math.min(r, (Math.min(la, lc) / 2) * Math.tan(half))
    if (rr > 0.05 && Math.abs(cos) < 0.9999) p.arcTo(b[0], b[1], c[0], c[1], rr); else p.lineTo(b[0], b[1])
  }
  p.closePath()
}
const poly = (pts: Pt[], r = 0) => { const p = new Path2D(); roundPoly(p, pts, r); return p }
const lineOf = (...runs: Pt[][]) => { const p = new Path2D(); for (const r of runs) r.forEach((q, i) => (i ? p.lineTo(...q) : p.moveTo(...q))); return p }
const TAU = Math.PI * 2
/** Étoile à n branches inscrite dans le cadre ; creux de 0 à 1. */
const star = (w: number, h: number, n: number, inner: number, turn = 0): Pt[] => Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n - Math.PI / 2 + turn, r = i % 2 ? inner : 1; return [w / 2 + (Math.cos(a) * r * w) / 2, h / 2 + (Math.sin(a) * r * h) / 2] as Pt })
/** Étire des points pour qu'ils touchent les quatre bords. */
const fitBox = (pts: Pt[], w: number, h: number): Pt[] => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys); return pts.map(([x, y]) => [((x - a) / (b - a)) * w, ((y - c) / (d - c)) * h]) }
const rgbOf = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) || 0)
/** Éclaircit (k > 0) ou assombrit (k < 0) une couleur. */
const shade = (h: string, k: number) => '#' + rgbOf(h).map(v => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, '0')).join('')
/** Hasard reproductible : le même dessin à chaque rendu. */
const seeded = (seed: number) => { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d); return ((t ^ (t >>> 13)) >>> 0) / 4294967296 } }
const seedOf = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7)

// --- Crayon gras ------------------------------------------------------------------
/** Courbe lisse passant par les points, à pas constant. */
function curve(pts: Pt[], step: number): Pt[] {
  const fine: Pt[] = [], at = (i: number) => pts[Math.min(pts.length - 1, Math.max(0, i))]
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], n = 24
    for (let j = 0; j < n; j++) { const t = j / n, f = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3); fine.push([f(0), f(1)]) }
  }
  fine.push(at(pts.length - 1))
  const out: Pt[] = [fine[0]]
  let left = step
  for (let i = 1; i < fine.length; i++) {
    let p = fine[i - 1]
    const q = fine[i]
    let d = Math.hypot(q[0] - p[0], q[1] - p[1])
    while (d >= left && d > 0) { p = [p[0] + ((q[0] - p[0]) * left) / d, p[1] + ((q[1] - p[1]) * left) / d]; out.push(p); d = Math.hypot(q[0] - p[0], q[1] - p[1]); left = step }
    left -= d
  }
  return out
}
/** Trait de crayon gras : largeur vivante, bords mordus, grain sec dans le sens du geste. */
function crayon(g: Ctx, points: Pt[], width: number, color: string, seed: number, o: { soft?: boolean; dry?: number; taper?: number } = {}) {
  const rnd = seeded(seed), pts = o.soft === false ? straight(points, width * 0.1) : curve(points, width * 0.1), n = pts.length
  if (n < 3) return
  const table = Array.from({ length: 512 }, rnd), noise = (x: number) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return (table[i & 511] * (1 - s) + table[(i + 1) & 511] * s) * 2 - 1 }
  const len = n * width * 0.1, dir = (i: number): Pt => { const a = pts[Math.max(0, i - 2)], b = pts[Math.min(n - 1, i + 2)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d] }
  const half = (i: number, side: number) => {
    const s = (i * 0.1), e = (n - 1 - i) * 0.1, end = Math.min(1, 0.5 + s * 0.9) * Math.min(1, (o.taper ?? 0.42) + e * 0.45)
    return (width / 2) * end * (0.86 + 0.12 * noise(s * 0.55 + side * 40) + 0.09 * noise(s * 2.3 + side * 90 + 7) + 0.05 * noise(s * 7 + side * 150))
  }
  const L: Pt[] = [], R: Pt[] = []
  for (let i = 0; i < n; i++) { const [dx, dy] = dir(i), a = half(i, 0), b = half(i, 1), [x, y] = pts[i]; L.push([x - dy * a, y + dx * a]); R.push([x + dy * b, y - dx * b]) }
  const cap = (i: number, k: number): Pt[] => { const [dx, dy] = dir(i), r = half(i, 0) * 0.75, [x, y] = pts[i]; return [-0.8, 0, 0.8].map(a => [x + k * dx * r * Math.cos(a) - dy * r * Math.sin(a) * k * 1.1, y + k * dy * r * Math.cos(a) + dx * r * Math.sin(a) * k * 1.1]) }
  g.fillStyle = color
  // Tranches successives : un trait qui se recroise reste plein.
  g.beginPath()
  for (let i = 1; i < n; i++) { g.moveTo(...L[i - 1]); g.lineTo(...L[i]); g.lineTo(...R[i]); g.lineTo(...R[i - 1]); g.closePath() }
  const c0 = cap(0, -1), c1 = cap(n - 1, 1)
  g.moveTo(...R[0]); for (const p of c0.reverse()) g.lineTo(...p); g.lineTo(...L[0]); g.closePath()
  g.moveTo(...L[n - 1]); for (const p of c1.reverse()) g.lineTo(...p); g.lineTo(...R[n - 1]); g.closePath()
  g.fill('nonzero')
  g.lineWidth = Math.max(0.5, width * 0.02); g.strokeStyle = color; g.stroke()
  // Le grain : de fins manques, plus nombreux au bord et vers la fin du geste.
  g.save(); g.globalCompositeOperation = 'destination-out'; g.lineCap = 'round'
  const count = Math.min(2600, Math.round((len / width) * 24 * (o.dry ?? 1)))
  for (let c = 0; c < count; c++) {
    const u = rnd() ** 0.8, i = Math.min(n - 1, Math.floor(u * n)), v = Math.sign(rnd() - 0.5) * rnd() ** 0.55, [dx, dy] = dir(i), h = half(i, 0), [x, y] = pts[i], l = width * (0.05 + rnd() * 0.22), px = x - dy * h * v, py = y + dx * h * v, tilt = (rnd() - 0.5) * 0.3
    g.globalAlpha = 0.35 + 0.6 * rnd(); g.lineWidth = width * (0.008 + 0.026 * rnd() ** 2)
    g.beginPath(); g.moveTo(px, py); g.lineTo(px + (dx - dy * tilt) * l, py + (dy + dx * tilt) * l); g.stroke()
  }
  g.restore()
}
function straight(points: Pt[], step: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < points.length - 1; i++) { const [a, b] = [points[i], points[i + 1]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let j = 0; j < n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]) }
  out.push(points.at(-1)!)
  return out
}
/** Plusieurs gestes de crayon, donnés dans un carré 0 à 1, tenus à l'intérieur du cadre. */
const hand = (id: string, runs: Pt[][], o: { dry?: number; taper?: number; thick?: number } = {}) => (p: Pen) => {
  const t = p.t * (o.thick ?? 1), m = t * 0.55, W = Math.max(1, p.w - 2 * m), H = Math.max(1, p.h - 2 * m)
  runs.forEach((r, i) => crayon(p.g, r.map(([x, y]) => [m + x * W, m + y * H] as Pt), t, p.stroke, seedOf(id) + i * 101, o))
}
/** Pointe de flèche au bout d'un geste : deux traits, l'un un peu plus long que l'autre. */
const handArrow = (id: string, run: Pt[], turn: number, size = 0.3) => (p: Pen) => {
  const m = p.t * 0.55, W = Math.max(1, p.w - 2 * m), H = Math.max(1, p.h - 2 * m), px = run.map(([x, y]) => [m + x * W, m + y * H] as Pt), e = px.at(-1)!, l = Math.min(W, H, Math.max(W, H) * 0.55) * size + p.t * 1.4, s = seedOf(id)
  crayon(p.g, px, p.t, p.stroke, s)
  const tip = (a: number, k: number): Pt => [e[0] - Math.cos(turn + a) * l * k, e[1] - Math.sin(turn + a) * l * k]
  crayon(p.g, [tip(0.62, 1), tip(0.5, 0.5), e], p.t * 0.95, p.stroke, s + 5); crayon(p.g, [e, tip(-0.5, 0.5), tip(-0.6, 0.86)], p.t * 0.95, p.stroke, s + 9)
}

// --- Formes composées ---------------------------------------------------------------
const paint = (p: Pen, path: Path2D, color = p.fill, rule: CanvasFillRule = 'evenodd') => { p.g.fillStyle = color; p.g.fill(path, rule) }
const box = (x: number, y: number, w: number, h: number, r = 0) => { const p = new Path2D(); p.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); return p }
const disc = (x: number, y: number, r: number, p = new Path2D()) => { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); return p }
const corners = (w: number, h: number, l: number, r = 0): Path2D => { const p = new Path2D(); for (const [x, y, sx, sy] of [[0, 0, 1, 1], [w, 0, -1, 1], [w, h, -1, -1], [0, h, 1, -1]]) { p.moveTo(x, y + sy * l); if (r) p.arcTo(x, y, x + sx * l, y, r); else p.lineTo(x, y); p.lineTo(x + sx * l, y) } return p }

/** Bord déchiré d'un ruban adhésif : dents irrégulières. */
function tapePath(w: number, h: number, seed: number, depth: number): Path2D {
  const rnd = seeded(seed), n = Math.max(5, Math.round(h / (depth * 1.1))), a: Pt[] = [], b: Pt[] = []
  for (let i = 0; i <= n; i++) { a.push([(i % 2 ? 0 : depth) * (0.55 + 0.45 * rnd()), (h * i) / n]); b.push([w - (i % 2 ? depth : 0) * (0.55 + 0.45 * rnd()), (h * i) / n]) }
  return poly([...b, ...a.reverse()])
}
function tape(p: Pen) {
  const { g, w, h } = p, path = tapePath(w, h, 11, Math.min(h * 0.11, w * 0.05)), rnd = seeded(29)
  g.save(); g.globalAlpha = 0.9; paint(p, path); g.clip(path)
  // Lumière rasante : fibres, plis et bords plus clairs.
  for (let i = 0; i < 46; i++) { const y = rnd() * h, d = rnd(); g.globalAlpha = 0.03 + 0.07 * d; g.fillStyle = rnd() > 0.45 ? '#ffffff' : '#000000'; g.fillRect(rnd() * w * 0.5, y, w * (0.3 + rnd()), h * (0.006 + 0.02 * rnd())) }
  g.globalAlpha = 0.16; g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h * 0.07); g.globalAlpha = 0.1; g.fillStyle = '#000000'; g.fillRect(0, h * 0.93, w, h * 0.07)
  g.restore()
}
/** Ruban de collage : transparent, percé comme la pellicule. */
function splice(p: Pen) {
  const { g, w, h } = p, path = box(0, 0, w, h, h * 0.03), n = Math.max(2, Math.round(w / (h * 0.2))), s = w / n, hw = s * 0.42, hh = h * 0.12
  for (let i = 0; i < n; i++) for (const y of [h * 0.06, h * 0.82]) path.roundRect(i * s + (s - hw) / 2, y, hw, hh, hh * 0.25)
  g.save(); g.globalAlpha = 0.55; paint(p, path); g.clip(path, 'evenodd'); g.globalAlpha = 0.28
  g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(w * 0.1, 0); g.lineTo(w * 0.34, 0); g.lineTo(w * 0.18, h); g.lineTo(-w * 0.06, h); g.fill(); g.beginPath(); g.moveTo(w * 0.42, 0); g.lineTo(w * 0.47, 0); g.lineTo(w * 0.31, h); g.lineTo(w * 0.26, h); g.fill()
  g.globalAlpha = 0.5; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, h * 0.012); g.stroke(path); g.restore()
}
function film(p: Pen) {
  const { w, h } = p, m = h * 0.17, n = Math.max(4, Math.round(w / (h * 0.135))), s = w / n, path = box(0, 0, w, h, h * 0.02), hw = s * 0.5, hh = m * 0.5
  for (let i = 0; i < n; i++) for (const y of [(m - hh) / 2, h - m + (m - hh) / 2]) path.roundRect(i * s + (s - hw) / 2, y, hw, hh, hh * 0.28)
  path.roundRect(w * 0.025, m, w * 0.95, h - 2 * m, h * 0.03)
  paint(p, path)
}
function ribbon(p: Pen) {
  const { w, h } = p, f = Math.min(w * 0.14, h * 0.9), d = h * 0.2, dark = shade(p.fill, -0.38)
  for (const s of [1, -1]) { const X = (x: number) => (s > 0 ? x : w - x); paint(p, poly([[X(0), d], [X(f * 1.25), d], [X(f * 1.25), h], [X(0), h], [X(f * 0.42), (h + d) / 2]]), shade(p.fill, -0.18)); paint(p, poly([[X(f * 0.72), h - d], [X(f * 1.25), h - d], [X(f * 1.25), h]]), dark) }
  paint(p, box(f * 0.72, 0, w - 1.44 * f, h - d))
}
function clap(p: Pen) {
  const { g, w, h } = p, ink = p.fill, pale = p.stroke, bar = Math.min(h * 0.16, w * 0.2), tilt = Math.min(0.235, (h * 0.2) / w), top = Math.sin(tilt) * w * 0.97 + bar * 0.98, r = w * 0.025
  const stick = (x: number, y: number, a: number, flip: boolean) => {
    g.save(); g.translate(x, y); g.rotate(a); const path = box(0, -bar / 2, w * 0.97, bar, r * 0.6); paint(p, path, pale); g.clip(path); g.fillStyle = ink
    const s = (w * 0.97) / 5.5
    for (let i = -1; i < 7; i++) { const q = i * s, k = bar * 0.55 * (flip ? -1 : 1); g.beginPath(); g.moveTo(q + k, -bar / 2); g.lineTo(q + s / 2 + k, -bar / 2); g.lineTo(q + s / 2 - k, bar / 2); g.lineTo(q - k, bar / 2); g.fill() }
    g.restore()
  }
  const y0 = top + bar * 0.1
  paint(p, box(w * 0.015, y0, w * 0.97, h - y0, r * 1.6)); stick(w * 0.015, y0 + bar / 2, 0, true); stick(w * 0.015 + bar * 0.12, y0 - bar * 0.5, -tilt, false)
  paint(p, disc(w * 0.075, y0 - bar * 0.05, bar * 0.2), shade(pale, -0.35))
  // Lignes à remplir de l'ardoise.
  g.strokeStyle = pale; g.lineWidth = Math.max(1, h * 0.011); g.globalAlpha = 0.85
  const a = y0 + bar * 1.25, b = h * 0.955, c = (a + b) / 2, l = w * 0.06, z = w * 0.94
  g.stroke(lineOf([[l, c], [z, c]], [[w * 0.36, a], [w * 0.36, c]], [[w * 0.65, a], [w * 0.65, c]], [[w * 0.55, c], [w * 0.55, b]])); g.globalAlpha = 1
}
/** Amorce : les chiffres du compte à rebours de projection. */
const DIGITS: Record<string, string> = { 1: 'M41 32L53 22.500V78', 2: 'M34.500 38.500A16 16 0 1 1 62.500 48.500L36 75H66.500', 3: 'M36 32.500A14 14 0 1 1 49 48.500H47M49 48.500A15 15 0 1 1 34 67' }
const leader = (n: 1 | 2 | 3) => (p: Pen) => {
  const { g, w, h } = p, r = Math.min(w, h) / 2, x = w / 2, y = h / 2, ink = p.stroke, t = r * 0.028, face = disc(x, y, r)
  paint(p, face); g.save(); g.clip(face)
  const a = -Math.PI / 2, z = a + TAU * (0.62 - (n - 1) * 0.17)
  g.fillStyle = ink; g.globalAlpha = 0.2; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r * 1.1, a, z); g.fill(); g.globalAlpha = 1
  g.strokeStyle = ink; g.lineWidth = t; g.stroke(lineOf([[x, 0], [x, h]], [[x - r, y], [x + r, y]])); g.lineWidth = t * 1.1
  g.stroke(lineOf([[x, y], [x + Math.cos(z) * r, y + Math.sin(z) * r]])); g.lineWidth = t * 1.5; g.stroke(disc(x, y, r * 0.86)); g.stroke(disc(x, y, r * 0.74)); g.restore()
  const q = new Path2D(); q.addPath(new Path2D(DIGITS[n]), new DOMMatrix([r / 50, 0, 0, r / 50, x - r, y - r]))
  g.lineCap = 'butt'; g.lineJoin = 'miter'; g.miterLimit = 6; g.strokeStyle = p.fill; g.lineWidth = r * 0.27; g.stroke(q); g.strokeStyle = ink; g.lineWidth = r * 0.185; g.stroke(q)
}
function reel(p: Pen) {
  const { w, h } = p, r = Math.min(w, h) / 2, x = w / 2, y = h / 2, path = disc(x, y, r)
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU - Math.PI / 2; disc(x + Math.cos(a) * r * 0.58, y + Math.sin(a) * r * 0.58, r * 0.225, path) }
  disc(x, y, r * 0.1, path); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; disc(x + Math.cos(a) * r * 0.2, y + Math.sin(a) * r * 0.2, r * 0.032, path) }
  paint(p, path)
}
function viewfinder(p: Pen) {
  const { g, w, h, t } = p, u = Math.min(w, h), c = u * 0.055
  g.strokeStyle = p.stroke; g.lineWidth = t; g.lineCap = 'butt'; g.lineJoin = 'miter'; g.stroke(corners(w, h, u * 0.17)); g.lineWidth = Math.max(1, t * 0.6)
  g.stroke(lineOf([[w / 2 - c, h / 2], [w / 2 + c, h / 2]], [[w / 2, h / 2 - c], [w / 2, h / 2 + c]])); g.globalAlpha = 0.55; g.stroke(corners2(w, h, u)); g.globalAlpha = 1
  paint(p, disc(u * 0.115, u * 0.115, u * 0.026))
}
/** Zone de titre sûre du viseur : quatre petits repères au milieu des bords. */
const corners2 = (w: number, h: number, u: number) => lineOf([[w / 2, 0], [w / 2, u * 0.05]], [[w / 2, h], [w / 2, h - u * 0.05]], [[0, h / 2], [u * 0.05, h / 2]], [[w, h / 2], [w - u * 0.05, h / 2]])
function polaroid(p: Pen) {
  const { w, h } = p, m = w * 0.065, path = box(0, 0, w, h, w * 0.012)
  path.rect(m, m, w - 2 * m, h - m - h * 0.205); paint(p, path)
  p.g.strokeStyle = '#000000'; p.g.globalAlpha = 0.14; p.g.lineWidth = Math.max(1, w * 0.004); p.g.stroke(path); p.g.globalAlpha = 1
}
function label(p: Pen) {
  const { w, h } = p, c = Math.min(h * 0.5, w * 0.3), r = h * 0.085, path = poly([[c * 0.62, 0], [w, 0], [w, h], [c * 0.62, h], [0, h * 0.68], [0, h * 0.32]], h * 0.07)
  disc(c * 0.52, h / 2, r, path); paint(p, path); p.g.strokeStyle = shade(p.fill, -0.3); p.g.lineWidth = Math.max(1, r * 0.35); p.g.stroke(disc(c * 0.52, h / 2, r * 1.5))
}
function ticketPath(w: number, h: number): Path2D {
  const n = Math.max(3, Math.round(h / Math.max(h * 0.09, w * 0.05))), s = h / n, r = s * 0.32, p = new Path2D()
  p.moveTo(0, 0); p.lineTo(w, 0)
  for (let i = 0; i < n; i++) { const y = i * s + s / 2; p.lineTo(w, y - r); p.arc(w, y, r, -Math.PI / 2, Math.PI / 2, true) }
  p.lineTo(w, h); p.lineTo(0, h)
  for (let i = n - 1; i >= 0; i--) { const y = i * s + s / 2; p.lineTo(0, y + r); p.arc(0, y, r, Math.PI / 2, -Math.PI / 2, true) }
  p.closePath()
  return p
}
function bubblePath(w: number, h: number, k: number): Path2D {
  const b = h * 0.8, r = Math.min(w, b) * 0.24, x = w * (0.16 + 0.6 * k), t = Math.min(w * 0.12, h * 0.2), tip = x + (k < 0.5 ? -t * 0.35 : t * 1.35), p = new Path2D()
  p.moveTo(r, 0); p.arcTo(w, 0, w, b, r); p.arcTo(w, b, 0, b, r)
  p.lineTo(Math.min(w - r, x + t), b); p.lineTo(Math.max(0, tip), h); p.lineTo(Math.max(r, x), b); p.arcTo(0, b, 0, 0, r); p.arcTo(0, 0, w, 0, r); p.closePath()
  return p
}
function ovalBubble(w: number, h: number, k: number): Path2D {
  const b = h * 0.84, p = new Path2D(), a = Math.PI * (0.78 - 0.56 * k), d = 0.17
  p.ellipse(w / 2, b / 2, w / 2, b / 2, 0, a + d, a - d + TAU); p.lineTo(w * (0.16 + 0.68 * k), h); p.closePath()
  return p
}
function think(p: Pen) {
  const { w, h } = p, b = h * 0.78, q = new Path2D()
  for (const [x, y, r] of [[0.24, 0.5, 0.24], [0.42, 0.29, 0.29], [0.64, 0.31, 0.29], [0.79, 0.53, 0.21], [0.6, 0.7, 0.28], [0.36, 0.72, 0.26]]) { q.moveTo(x * w + r * w, y * b); q.ellipse(x * w, y * b, r * w * 0.92, r * b, 0, 0, TAU) }
  q.rect(w * 0.25, b * 0.3, w * 0.5, b * 0.42); q.moveTo(w * 0.3, h * 0.87); q.ellipse(w * 0.245, h * 0.86, w * 0.055, h * 0.06, 0, 0, TAU); q.moveTo(w * 0.2, h * 0.965); q.ellipse(w * 0.16, h * 0.962, w * 0.032, h * 0.036, 0, 0, TAU)
  paint(p, q, p.fill, 'nonzero')
}
const shout = (w: number, h: number, k: number) => { const n = 13, rnd = seeded(5), pts: Pt[] = []; for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU - Math.PI / 2, r = i % 2 ? 0.7 - k * 0.12 : 0.9 + 0.1 * rnd(); pts.push([Math.cos(a) * r, Math.sin(a) * r]) } const j = 17; pts[j - 1] = [-0.62, 1.12]; return poly(fitBox(pts, w, h)) }
const seal = (w: number, h: number) => { const n = 20, p = new Path2D(), r = 0.93; for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, m = a - Math.PI / n, x = w / 2 + (Math.cos(a) * r * w) / 2, y = h / 2 + (Math.sin(a) * r * h) / 2; if (i) p.quadraticCurveTo(w / 2 + (Math.cos(m) * 1.09 * w) / 2, h / 2 + (Math.sin(m) * 1.09 * h) / 2, x, y); else p.moveTo(x, y) } p.closePath(); return p }
const spark = (w: number, h: number, k: number) => { const p = new Path2D(), c = 0.5 - 0.42 * (1 - k), q = (x: number, y: number): Pt => [x * w, y * h]; p.moveTo(...q(0.5, 0)); for (const [cx, cy, x, y] of [[1 - c, c, 1, 0.5], [1 - c, 1 - c, 0.5, 1], [c, 1 - c, 0, 0.5], [c, c, 0.5, 0]]) p.quadraticCurveTo(...q(0.5 + (cx - 0.5) * 0.36, 0.5 + (cy - 0.5) * 0.36), ...q(x, y)); p.closePath(); return p }
const HEART = 'M50 97C43 90 4 62 1 33C-1 12 13 2 27 2C38 2 46 8 50 17C54 8 62 2 73 2C87 2 101 12 99 33C96 62 57 90 50 97Z'
const arrow = (w: number, h: number, k: number, both = false) => { const head = Math.min(w * (both ? 0.42 : 0.7), h * (0.55 + 0.5 * k)), b = h * 0.27, pts: Pt[] = both ? [[0, h / 2], [head, 0], [head, b], [w - head, b], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h - b], [head, h - b], [head, h]] : [[0, b], [w - head, b], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h - b], [0, h - b]]; return poly(pts, Math.min(w, h) * 0.025) }
const head = (e: Pt, a: number, l: number): Pt[] => [[e[0] - Math.cos(a - 0.6) * l, e[1] - Math.sin(a - 0.6) * l], e, [e[0] - Math.cos(a + 0.6) * l, e[1] - Math.sin(a + 0.6) * l]]
const track = (p: Pen) => (p.stroke && p.stroke !== p.fill ? p.stroke : shade(p.fill, -0.6))
function gauge(p: Pen) {
  const { g, w, h } = p, r = Math.min(w, h) / 2, t = r * 0.24, a = -Math.PI / 2
  g.lineWidth = t; g.lineCap = 'round'; g.strokeStyle = track(p); g.stroke(disc(w / 2, h / 2, r - t / 2))
  if (p.k > 0.001) { g.strokeStyle = p.fill; g.beginPath(); g.arc(w / 2, h / 2, r - t / 2, a, a + TAU * Math.min(0.9999, p.k)); g.stroke() }
}
function progress(p: Pen) { const { w, h, k } = p, r = h / 2; paint(p, box(0, 0, w, h, r), track(p)); if (k > 0) paint(p, box(0, 0, Math.max(h, w * Math.min(1, k)), h, r)) }

// --- Catalogue ------------------------------------------------------------------------
const RED = '#e2482d', WAX = '#ffd23f', INK = '#1b1a18', PALE = '#f4efe4', ORANGE = '#f0803c', BLUE = '#2f6f9f'
const solid = (fill: string, w: number, h: number, o: Partial<ShapeStyle> = {}): Partial<ShapeStyle> => ({ fill, stroke: '', strokeWidth: 0, radius: 0, w, h, ...o })
const wax = (w: number, h: number, stroke = RED, strokeWidth = 0.03): Partial<ShapeStyle> => ({ fill: '', stroke, strokeWidth, radius: 0, w, h })
const line = (w: number, h: number, stroke = PALE, strokeWidth = 0.008): Partial<ShapeStyle> => ({ fill: '', stroke, strokeWidth, radius: 0, w, h })
const knob = { round: { fr: 'Arrondi', en: 'Rounding' }, thick: { fr: 'Épaisseur', en: 'Thickness' }, level: { fr: 'Niveau', en: 'Level' }, slim: { fr: 'Finesse', en: 'Depth' }, tail: { fr: 'Position de la pointe', en: 'Tail position' }, slope: { fr: 'Inclinaison', en: 'Slant' }, head: { fr: 'Pointe', en: 'Head' } }
export const SHAPES: ShapeDef[] = [
  { id: 'rect', fr: 'Rectangle', en: 'Rectangle', cat: 'base', path: '', knob: knob.round, def: solid(PALE, 0.5, 0.3) },
  { id: 'ellipse', fr: 'Ellipse', en: 'Ellipse', cat: 'base', path: 'M50 0A50 50 0 1 1 50 100A50 50 0 1 1 50 0Z', def: solid(PALE, 0.4, 0.4) },
  { id: 'triangle', fr: 'Triangle', en: 'Triangle', cat: 'base', path: '', knob: knob.round, geo: (w, h, k) => poly([[w / 2, 0], [w, h], [0, h]], Math.min(w, h) * k * 0.4), def: solid(ORANGE, 0.4, 0.35) },
  { id: 'diamond', fr: 'Losange', en: 'Diamond', cat: 'base', path: '', knob: knob.round, geo: (w, h, k) => poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], Math.min(w, h) * k * 0.4), def: solid(ORANGE, 0.36, 0.36) },
  { id: 'hexagon', fr: 'Hexagone', en: 'Hexagon', cat: 'base', path: '', knob: knob.round, geo: (w, h, k) => poly([[w * 0.25, 0], [w * 0.75, 0], [w, h / 2], [w * 0.75, h], [w * 0.25, h], [0, h / 2]], Math.min(w, h) * k * 0.4), def: solid(BLUE, 0.4, 0.35) },
  { id: 'slant', fr: 'Biais', en: 'Slant', cat: 'base', path: '', knob: knob.slope, geo: (w, h, k) => { const s = Math.min(w * 0.9, h * (k || 0.3) * 1.2); return poly([[s, 0], [w, 0], [w - s, h], [0, h]]) }, def: solid(ORANGE, 0.6, 0.12, { radius: 0.3 }) },
  { id: 'ring', fr: 'Anneau', en: 'Ring', cat: 'base', path: '', knob: knob.thick, geo: (w, h, k) => { const t = Math.min(w, h) * (0.05 + 0.4 * k), p = new Path2D(); p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, TAU); p.moveTo(w - t, h / 2); p.ellipse(w / 2, h / 2, w / 2 - t, h / 2 - t, 0, 0, TAU); return p }, def: solid(PALE, 0.4, 0.4, { radius: 0.2 }) },
  { id: 'half', fr: 'Demi-disque', en: 'Half disc', cat: 'base', path: 'M0 100A50 100 0 0 1 100 100Z', def: solid(ORANGE, 0.5, 0.25) },
  { id: 'line', fr: 'Trait', en: 'Line', cat: 'base', path: '', line: true, geo: (w, h) => lineOf([[0, h / 2], [w, h / 2]]), def: line(0.6, 0.012) },
  { id: 'plus', fr: 'Plus', en: 'Plus', cat: 'base', path: '', knob: knob.thick, geo: (w, h, k) => { const a = 0.5 - 0.08 - 0.22 * k, q = (x: number, y: number): Pt => [x * w, y * h]; return poly([q(a, 0), q(1 - a, 0), q(1 - a, a), q(1, a), q(1, 1 - a), q(1 - a, 1 - a), q(1 - a, 1), q(a, 1), q(a, 1 - a), q(0, 1 - a), q(0, a), q(a, a)]) }, def: solid(PALE, 0.26, 0.26, { radius: 0.35 }) },

  { id: 'arrow', fr: 'Flèche pleine', en: 'Solid arrow', cat: 'arrow', path: '', knob: knob.head, geo: (w, h, k) => arrow(w, h, k), def: solid(ORANGE, 0.5, 0.2, { radius: 0.5 }) },
  { id: 'arrow-double', fr: 'Flèche double', en: 'Double arrow', cat: 'arrow', path: '', knob: knob.head, geo: (w, h, k) => arrow(w, h, k, true), def: solid(PALE, 0.56, 0.18, { radius: 0.4 }) },
  { id: 'arrow-line', fr: 'Flèche fine', en: 'Thin arrow', cat: 'arrow', path: '', line: true, geo: (w, h) => lineOf([[0, h / 2], [w, h / 2]], head([w, h / 2], 0, h * 0.86)), def: line(0.5, 0.1, PALE, 0.012) },
  { id: 'arrow-curve', fr: 'Flèche courbe', en: 'Curved arrow', cat: 'arrow', path: '', line: true, geo: (w, h) => { const p = new Path2D(); p.moveTo(0, h * 0.9); p.quadraticCurveTo(w * 0.32, 0, w * 0.95, h * 0.6); p.addPath(lineOf(head([w * 0.95, h * 0.6], Math.atan2(h * 0.6, w * 0.63), Math.min(w, h) * 0.34))); return p }, def: line(0.46, 0.26, PALE, 0.014) },
  { id: 'arrow-turn', fr: 'Flèche coudée', en: 'Elbow arrow', cat: 'arrow', path: '', line: true, geo: (w, h) => { const l = Math.min(w, h) * 0.3, p = new Path2D(); p.moveTo(l * 0.6, 0); p.arcTo(l * 0.6, h - l * 0.6, w, h - l * 0.6, l * 0.7); p.lineTo(w, h - l * 0.6); p.addPath(lineOf(head([w, h - l * 0.6], 0, l))); return p }, def: line(0.34, 0.3, PALE, 0.014) },
  { id: 'chevrons', fr: 'Chevrons', en: 'Chevrons', cat: 'arrow', path: '', geo: (w, h) => { const p = new Path2D(), s = w / 3.4, a = w * 0.17; for (let i = 0; i < 3; i++) roundPoly(p, [[i * s, 0], [i * s + a, 0], [i * s + a + s * 0.8, h / 2], [i * s + a, h], [i * s, h], [i * s + s * 0.8, h / 2]], 0); return p }, def: solid(WAX, 0.4, 0.22) },
  { id: 'cursor', fr: 'Pointeur', en: 'Pointer', cat: 'arrow', path: '', geo: (w, h) => poly(([[0, 0], [0, 0.84], [0.27, 0.62], [0.47, 1], [0.68, 0.91], [0.49, 0.54], [1, 0.5]] as Pt[]).map(([x, y]) => [x * w, y * h] as Pt), Math.min(w, h) * 0.025), def: solid('#ffffff', 0.13, 0.18, { stroke: INK, strokeWidth: 0.007 }) },
  { id: 'arrow-hand', fr: 'Flèche au crayon', en: 'Pencil arrow', cat: 'arrow', path: '', draw: p => handArrow('arrow-hand', [[0, 0.62], [0.35, 0.5], [0.7, 0.52], [1, 0.46]], -0.06, 0.55)(p), def: wax(0.5, 0.2) },
  { id: 'arrow-hand-curve', fr: 'Flèche courbe au crayon', en: 'Curved pencil arrow', cat: 'arrow', path: '', draw: p => handArrow('arrow-hand-curve', [[0.02, 0.05], [0.12, 0.45], [0.42, 0.78], [0.95, 0.82]], 0.06, 0.42)(p), def: wax(0.42, 0.36) },
  { id: 'arrow-hand-loop', fr: 'Flèche à boucle', en: 'Looped arrow', cat: 'arrow', path: '', draw: p => handArrow('arrow-hand-loop', [[0, 0.72], [0.2, 0.4], [0.42, 0.1], [0.62, 0.12], [0.62, 0.5], [0.44, 0.62], [0.36, 0.4], [0.5, 0.2], [0.74, 0.36], [0.96, 0.8]], 1.02, 0.36)(p), def: wax(0.5, 0.38, WAX) },

  { id: 'pencil', fr: 'Trait', en: 'Stroke', cat: 'crayon', path: '', draw: p => hand('pencil', [[[0, 0.62], [0.3, 0.42], [0.66, 0.5], [1, 0.38]]])(p), def: wax(0.6, 0.07) },
  { id: 'underline', fr: 'Souligné double', en: 'Double underline', cat: 'crayon', path: '', draw: p => hand('underline', [[[0, 0.28], [0.35, 0.1], [0.7, 0.04], [1, 0.1]], [[0.98, 0.3], [0.6, 0.55], [0.3, 0.75], [0.1, 0.98], [0.45, 0.86], [0.8, 0.8]]], { thick: 0.9 })(p), def: wax(0.6, 0.13) },
  { id: 'wave', fr: 'Ondulé', en: 'Wavy', cat: 'crayon', path: '', draw: p => { const n = Math.max(3, Math.round(p.w / (p.h * 1.15))); hand('wave', [Array.from({ length: n * 2 + 1 }, (_, i) => [i / (n * 2), i % 2 ? 0.02 : 0.98] as Pt)])(p) }, def: wax(0.6, 0.1, WAX, 0.024) },
  { id: 'circle-hand', fr: 'Entouré', en: 'Circled', cat: 'crayon', path: '', draw: p => hand('circle-hand', [[[0.66, 0.09], [0.34, 0], [0.05, 0.28], [0.02, 0.64], [0.3, 0.96], [0.7, 0.98], [0.98, 0.7], [0.96, 0.3], [0.64, 0.06], [0.28, 0.1], [0.16, 0.18]]])(p), def: wax(0.6, 0.34, RED, 0.022) },
  { id: 'cross-hand', fr: 'Croix', en: 'Cross', cat: 'crayon', path: '', draw: p => hand('cross-hand', [[[0.05, 0.04], [0.46, 0.44], [0.98, 0.97]], [[0.95, 0], [0.5, 0.52], [0.02, 0.98]]])(p), def: wax(0.26, 0.26, RED, 0.04) },
  { id: 'check-hand', fr: 'Coche', en: 'Check', cat: 'crayon', path: '', draw: p => hand('check-hand', [[[0, 0.56], [0.17, 0.74], [0.33, 1], [0.5, 0.62], [0.74, 0.26], [1, 0]]], { taper: 0.3 })(p), def: wax(0.32, 0.27, '#5fb85a', 0.04) },
  { id: 'heart-hand', fr: 'Cœur au crayon', en: 'Pencil heart', cat: 'crayon', path: '', draw: p => hand('heart-hand', [[[0.5, 0.26], [0.38, 0.05], [0.14, 0.04], [0, 0.28], [0.1, 0.56], [0.34, 0.8], [0.52, 1], [0.68, 0.78], [0.92, 0.52], [1, 0.24], [0.84, 0.02], [0.62, 0.06], [0.48, 0.32]]])(p), def: wax(0.32, 0.3, RED, 0.028) },
  { id: 'ticks', fr: 'Traits d’insistance', en: 'Emphasis marks', cat: 'crayon', path: '', draw: p => hand('ticks', [[[0.02, 0.98], [0, 0.62]].reverse() as Pt[], [[0.36, 0.62], [0.24, 0.12]].reverse() as Pt[], [[0.62, 0.72], [0.98, 0.3]].reverse() as Pt[]].map(r => [r[0], [(r[0][0] + r[1][0]) / 2 + 0.015, (r[0][1] + r[1][1]) / 2], r[1]] as Pt[]), { taper: 0.6 })(p), def: wax(0.22, 0.2, WAX, 0.028) },
  { id: 'hatch', fr: 'Hachures', en: 'Hatching', cat: 'crayon', path: '', draw: p => { const n = Math.max(4, Math.round(p.w / (p.t * 2.1))), pts: Pt[] = []; for (let i = 0; i <= n; i++) pts.push([Math.min(1, i / n), i % 2 ? 0 : 1], [Math.min(1, (i + 0.25) / n), i % 2 ? 0.03 : 0.97]); const m = p.t * 0.55; crayon(p.g, pts.map(([x, y]) => [m + x * (p.w - 2 * m), m + y * (p.h - 2 * m)] as Pt), p.t, p.stroke, 77) }, def: wax(0.5, 0.2, WAX, 0.024) },
  { id: 'highlight', fr: 'Surligneur', en: 'Highlighter', cat: 'crayon', path: '', draw: p => { const { g, w, h } = p, r = seeded(3), e = h * 0.12, a: Pt[] = [], b: Pt[] = []; for (let i = 0; i <= 8; i++) { a.push([e + ((w - 2 * e) * i) / 8, h * (0.05 + 0.06 * r())]); b.push([w - e - ((w - 2 * e) * i) / 8, h * (0.95 - 0.06 * r())]) } a[0][0] = e * 1.4; b[8][0] = 0; b[0][0] = w - e * 1.4; a[8][0] = w; g.globalAlpha = 0.85; paint(p, poly([...a, ...b], h * 0.08)); g.globalAlpha = 1 }, def: solid(WAX, 0.6, 0.11) },

  { id: 'bubble', fr: 'Bulle', en: 'Speech bubble', cat: 'bubble', path: '', knob: knob.tail, geo: bubblePath, def: solid('#ffffff', 0.5, 0.3, { radius: 0.2 }) },
  { id: 'bubble-oval', fr: 'Bulle ovale', en: 'Oval bubble', cat: 'bubble', path: '', knob: knob.tail, geo: ovalBubble, def: solid('#ffffff', 0.5, 0.36, { radius: 0.15 }) },
  { id: 'bubble-think', fr: 'Pensée', en: 'Thought', cat: 'bubble', path: '', draw: think, def: solid('#ffffff', 0.5, 0.38) },
  { id: 'bubble-shout', fr: 'Cri', en: 'Shout', cat: 'bubble', path: '', knob: knob.slim, geo: shout, def: solid(WAX, 0.54, 0.4, { stroke: INK, strokeWidth: 0.008, radius: 0.4 }) },
  { id: 'bubble-hand', fr: 'Bulle au crayon', en: 'Pencil bubble', cat: 'bubble', path: '', draw: p => hand('bubble-hand', [[[0.3, 0.78], [0.1, 0.72], [0, 0.42], [0.12, 0.08], [0.5, 0], [0.88, 0.07], [1, 0.4], [0.88, 0.72], [0.6, 0.79], [0.46, 0.8]], [[0.46, 0.8], [0.34, 0.9], [0.17, 1]], [[0.17, 1], [0.26, 0.9], [0.3, 0.77]]], { dry: 0.8, taper: 0.7 })(p), def: wax(0.5, 0.34, PALE, 0.018) },

  { id: 'star', fr: 'Étoile', en: 'Star', cat: 'star', path: '', knob: knob.slim, geo: (w, h, k) => poly(fitBox(star(1, 1, 5, 0.62 - 0.4 * k), w, h), Math.min(w, h) * 0.02), def: solid(WAX, 0.32, 0.31, { radius: 0.5 }) },
  { id: 'spark', fr: 'Éclat à quatre branches', en: 'Four-point star', cat: 'star', path: '', knob: { fr: 'Largeur', en: 'Width' }, geo: spark, def: solid(PALE, 0.2, 0.26, { radius: 0.3 }) },
  { id: 'burst', fr: 'Éclat', en: 'Burst', cat: 'star', path: '', knob: knob.slim, geo: (w, h, k) => poly(star(w, h, 18, 0.9 - 0.3 * k)), def: solid(RED, 0.4, 0.4, { radius: 0.3 }) },
  { id: 'seal', fr: 'Sceau', en: 'Seal', cat: 'star', path: '', geo: seal, def: solid(ORANGE, 0.36, 0.36) },
  { id: 'heart', fr: 'Cœur', en: 'Heart', cat: 'star', path: HEART, def: solid(RED, 0.3, 0.28) },
  { id: 'rays', fr: 'Rayons', en: 'Rays', cat: 'star', path: '', knob: { fr: 'Vide au centre', en: 'Inner gap' }, geo: (w, h, k) => { const p = new Path2D(), n = 16, a0 = 0.2 + 0.6 * k, q = (a: number, r: number): Pt => [w / 2 + (Math.cos(a) * r * w) / 2, h / 2 + (Math.sin(a) * r * h) / 2]; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, r = i % 2 ? 0.86 : 1, d = 0.045; roundPoly(p, [q(a - d * 0.5, a0), q(a - d, r), q(a + d, r), q(a + d * 0.5, a0)], 0) } return p }, def: solid(WAX, 0.44, 0.44, { radius: 0.5 }) },

  { id: 'tape', fr: 'Ruban adhésif', en: 'Masking tape', cat: 'tape', path: '', draw: tape, def: solid('#e6d6ae', 0.5, 0.12) },
  { id: 'tape-splice', fr: 'Ruban de collage', en: 'Splicing tape', cat: 'tape', path: '', draw: splice, def: solid('#d9d2bf', 0.24, 0.4) },
  { id: 'ribbon', fr: 'Ruban de titre', en: 'Title ribbon', cat: 'tape', path: '', draw: ribbon, def: solid(RED, 0.7, 0.15) },
  { id: 'banner', fr: 'Bandeau', en: 'Banner', cat: 'tape', path: '', geo: (w, h) => { const d = Math.min(h * 0.42, w * 0.2); return poly([[0, 0], [w, 0], [w - d, h / 2], [w, h], [0, h]]) }, def: solid(ORANGE, 0.6, 0.13) },
  { id: 'label', fr: 'Étiquette', en: 'Tag', cat: 'tape', path: '', draw: label, def: solid(WAX, 0.42, 0.2) },
  { id: 'ticket', fr: 'Billet', en: 'Ticket', cat: 'tape', path: '', geo: ticketPath, def: solid(PALE, 0.5, 0.22) },

  { id: 'frame', fr: 'Cadre', en: 'Frame', cat: 'frame', path: '', line: true, knob: knob.round, geo: (w, h, k) => box(0, 0, w, h, Math.min(w, h) * k * 0.5), def: line(0.8, 0.5, PALE, 0.01) },
  { id: 'corners', fr: 'Repères d’angle', en: 'Corner marks', cat: 'frame', path: '', line: true, knob: knob.round, geo: (w, h, k) => corners(w, h, Math.min(w, h) * 0.18, Math.min(w, h) * 0.17 * k), def: line(0.8, 0.5, PALE, 0.01) },
  { id: 'brackets', fr: 'Crochets', en: 'Brackets', cat: 'frame', path: '', line: true, geo: (w, h) => { const d = Math.min(w * 0.12, h * 0.2); return lineOf([[d, 0], [0, 0], [0, h], [d, h]], [[w - d, 0], [w, 0], [w, h], [w - d, h]]) }, def: line(0.6, 0.24, PALE, 0.012) },
  { id: 'polaroid', fr: 'Photo instantanée', en: 'Instant photo', cat: 'frame', path: '', draw: polaroid, def: solid('#fbf9f3', 0.5, 0.6) },
  { id: 'film', fr: 'Pellicule', en: 'Film strip', cat: 'frame', path: '', draw: film, def: solid('#161412', 0.9, 0.5) },

  { id: 'viewfinder', fr: 'Viseur', en: 'Viewfinder', cat: 'cinema', path: '', draw: viewfinder, def: { fill: RED, stroke: '#ffffff', strokeWidth: 0.006, radius: 0, w: 1.4, h: 0.8 } },
  { id: 'clap', fr: 'Clap', en: 'Clapperboard', cat: 'cinema', path: '', draw: clap, def: solid(INK, 0.44, 0.42, { stroke: PALE }) },
  { id: 'leader-3', fr: 'Amorce 3', en: 'Leader 3', cat: 'cinema', path: '', draw: leader(3), def: solid('#e8e1d0', 0.5, 0.5, { stroke: INK }) },
  { id: 'leader-2', fr: 'Amorce 2', en: 'Leader 2', cat: 'cinema', path: '', draw: leader(2), def: solid('#e8e1d0', 0.5, 0.5, { stroke: INK }) },
  { id: 'leader-1', fr: 'Amorce 1', en: 'Leader 1', cat: 'cinema', path: '', draw: leader(1), def: solid('#e8e1d0', 0.5, 0.5, { stroke: INK }) },
  { id: 'reel', fr: 'Bobine', en: 'Reel', cat: 'cinema', path: '', draw: reel, def: solid(PALE, 0.36, 0.36) },
  { id: 'play', fr: 'Lecture', en: 'Play', cat: 'cinema', path: '', geo: (w, h) => { const p = new Path2D(); p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, TAU); roundPoly(p, [[w * 0.39, h * 0.29], [w * 0.74, h * 0.5], [w * 0.39, h * 0.71]], Math.min(w, h) * 0.03); return p }, def: solid('#ffffff', 0.24, 0.24) },

  { id: 'progress', fr: 'Barre de progression', en: 'Progress bar', cat: 'data', path: '', knob: knob.level, draw: progress, def: solid(ORANGE, 0.8, 0.03, { stroke: '#3a3835', radius: 0.6 }) },
  { id: 'gauge', fr: 'Jauge ronde', en: 'Round gauge', cat: 'data', path: '', knob: knob.level, draw: gauge, def: solid(ORANGE, 0.3, 0.3, { stroke: '#3a3835', radius: 0.7 }) },
  { id: 'pin', fr: 'Repère de lieu', en: 'Location pin', cat: 'data', path: 'M50 100C42 82 6 62 6 34A44 34 0 0 1 94 34C94 62 58 82 50 100ZM50 21A17 13 0 1 0 50 47A17 13 0 1 0 50 21Z', def: solid(RED, 0.18, 0.24) },
  { id: 'check', fr: 'Validé', en: 'Checked', cat: 'data', path: '', geo: (w, h) => { const p = new Path2D(); p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, TAU); roundPoly(p, ([[0.27, 0.52], [0.34, 0.45], [0.45, 0.56], [0.67, 0.33], [0.74, 0.4], [0.45, 0.7]] as Pt[]).map(([x, y]) => [x * w, y * h] as Pt), 0); return p }, def: solid('#5fb85a', 0.22, 0.22) },
  { id: 'cross', fr: 'Refusé', en: 'Rejected', cat: 'data', path: '', geo: (w, h) => { const p = new Path2D(); p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, TAU); const a = 0.045, b = 0.17, m = (x: number, y: number): Pt => [w * (0.5 + x), h * (0.5 + y)]; roundPoly(p, [m(0, -2 * a), m(b, -b - 2 * a), m(b + 2 * a, -b), m(2 * a, 0), m(b + 2 * a, b), m(b, b + 2 * a), m(0, 2 * a), m(-b, b + 2 * a), m(-b - 2 * a, b), m(-2 * a, 0), m(-b - 2 * a, -b), m(-b, -b - 2 * a)], 0); return p }, def: solid(RED, 0.22, 0.22) },
]
export const shapeById = new Map(SHAPES.map(s => [s.id, s]))
/** Style complet d'une forme telle qu'on la pose. */
export const shapeStyle = (id: string, o: Partial<ShapeStyle> = {}): ShapeStyle => ({ type: id, fill: PALE, stroke: '', strokeWidth: 0, radius: 0, w: 0.4, h: 0.4, ...shapeById.get(id)?.def, ...o })
/** Clip prêt à poser, avec les réglages conseillés. */
export function shapeClip(id: string, o: Partial<Clip> = {}): Clip { const d = shapeById.get(id); return makeClip('shape', { name: d ? L(d.fr, d.en) : id, dur: 3, ...o, shape: { ...shapeStyle(id), ...o.shape } }) }

// --- Rendu ------------------------------------------------------------------------------
export function shapeSize(c: Clip, W: number, H: number) {
  const s = c.shape!, u = Math.min(W, H), m = Math.ceil(s.strokeWidth * u + 2)
  return { w: Math.ceil(s.w * u + 2 * m), h: Math.ceil(s.h * u + 2 * m), m, u }
}
const even = (v: number) => Math.max(2, Math.ceil(v / 2 - 1e-6) * 2)
export function paintShape(canvas: OffscreenCanvas, c: Clip, W: number, H: number, k = 1) {
  const s = c.shape!, { m, u } = shapeSize(c, W, H), w0 = Math.max(1, s.w * u), h0 = Math.max(1, s.h * u), def = shapeById.get(s.type)
  const q = Math.min(k, 4090 / (w0 + 2 * m), 4090 / (h0 + 2 * m)), cw = (canvas.width = even((w0 + 2 * m) * q)), ch = (canvas.height = even((h0 + 2 * m) * q)), size = { w: cw / q, h: ch / q }
  const g = canvas.getContext('2d')!, w = w0 * q, h = h0 * q, t = s.strokeWidth * u * q, fill = s.fill || (def?.line || def?.draw ? s.stroke || '#ffffff' : ''), stroke = s.stroke || s.fill || '#ffffff'
  g.translate((cw - w) / 2, (ch - h) / 2); g.lineJoin = g.lineCap = 'round'
  if (def?.draw) { def.draw({ g, w, h, t: Math.max(1, t || Math.min(w, h) * 0.08), k: s.radius, fill, stroke }); return size }
  let p: Path2D
  if (def?.geo) p = def.geo(w, h, s.radius, t)
  else if (def?.path) { p = new Path2D(); p.addPath(new Path2D(def.path), new DOMMatrix([w / 100, 0, 0, h / 100, 0, 0])) }
  else p = box(0, 0, w, h, s.radius * Math.min(w, h))
  if (def?.line) { if (s.type === 'frame' || s.type === 'corners' || s.type === 'brackets') { g.lineCap = 'butt'; g.lineJoin = s.radius > 0 ? 'round' : 'miter' } g.strokeStyle = stroke; g.lineWidth = Math.max(1, t); g.stroke(p); return size }
  if (s.fill) { g.fillStyle = s.fill; g.fill(p, 'evenodd') }
  if (t > 0) { g.strokeStyle = stroke; g.lineWidth = Math.max(1, t); g.stroke(p) }
  return size
}
