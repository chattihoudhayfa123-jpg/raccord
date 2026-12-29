/**
 * Animations de texte : lettre par lettre, mot par mot ou ligne par ligne.
 * Une animation décrit l'état d'une unité pour une avancée q (0 = absente, 1 = en place). À q = 1 l'état est
 * neutre : la dernière image est exactement le texte fixe. La sortie joue la même échelle à rebours (q : 1 → 0).
 * Tout est déterministe : le hasard dépend du rang de l'unité, jamais de l'horloge.
 */
export type Level = 'letter' | 'word' | 'line' | 'block'
export type TextAnimCat = 'letter' | 'word' | 'line'
export const TEXT_ANIM_CATS: { id: TextAnimCat; fr: string; en: string }[] = [
  { id: 'letter', fr: 'Lettre par lettre', en: 'Letter by letter' }, { id: 'word', fr: 'Mot par mot', en: 'Word by word' }, { id: 'line', fr: 'Ligne par ligne', en: 'Line by line' },
]
export interface UnitInfo {
  /** Rang et nombre d'unités de ce niveau ; ligne. */
  i: number; n: number; line: number; lines: number
  s: string
  /** Largeur et distance au centre du bloc, en cadratins. */
  w: number; dx: number; dy: number
  /** Hasard stable de 0 à 1, propre à l'unité. */
  rnd: (k: number) => number
  /** Avancée de l'animation entière. */
  p: number
  /** Chiffre d'un nombre : valeur entière et rang de la position (0 = unités). */
  num?: { v: number; place: number }
}
export interface UnitState {
  /** Décalage en cadratins, échelle, rotation et inclinaison en degrés. */
  x?: number; y?: number; sx?: number; sy?: number; rot?: number; skew?: number
  /** Pivot dans l'unité : 0 à 1 de gauche à droite, 0 haut des capitales, 1 ligne de base. */
  ox?: number; oy?: number
  opacity?: number; /** Flou en cadratins. */ blur?: number
  /** Autre caractère à la place, centré dans la même case. */
  ch?: string; color?: string
  /** Bord de la ligne qui cache ce qui dépasse. */
  clip?: 't' | 'b'
  /** Part visible en largeur, de 0 à 1. */
  wipe?: [number, number]
  /** Lueur autour des lettres, de 0 à 1. */
  glow?: number
  /** Décalage des franges rouge et cyan, en cadratins. */
  split?: number
  /** Bandes horizontales décalées, en cadratins. */
  bands?: number[]
  /** 0 = lettres pleines, 1 = contour seul ; `dash` : part du contour déjà tracée. */
  outline?: number; dash?: number
  /** Efface le contour, de 0 à 1 (mot sombre sur boîte claire). */
  bare?: number
}
/** Habillage autour du texte. Coordonnées en pixels du canvas. */
export interface Deco {
  g: OffscreenCanvasRenderingContext2D
  /** Pixels par cadratin. */
  P: number; p: number; out: boolean
  lines: { x: number; w: number; top: number; bottom: number; base: number }[]
  units: { x: number; w: number; line: number }[]
  color: string; accent: string
  q: (i: number, n: number) => number
}
export interface TextAnim {
  id: string; fr: string; en: string; cat: TextAnimCat; by: Level
  /** Part de la durée occupée par le décalage entre unités ; 1 = une unité à la fois, sans fondu. */
  spread: number
  order?: 'start' | 'end' | 'center' | 'edges' | 'random'
  /** Débordement possible autour du texte, en cadratins. */
  margin: [number, number]
  /** Durée conseillée, en secondes. */
  dur: number
  /** Le fond : élargi depuis l'alignement (par défaut), ou qui suit la frappe. */
  box?: 'grow' | 'type'
  at: (q: number, u: UnitInfo) => UnitState
  under?: (d: Deco) => void
  over?: (d: Deco) => void
}
export interface TextLoop { id: string; fr: string; en: string; by: Level; margin: [number, number]; at: (t: number, u: UnitInfo) => UnitState; over?: (d: Deco & { t: number }) => void }

const PI = Math.PI, clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const out3 = (x: number) => 1 - (1 - x) ** 3, out4 = (x: number) => 1 - (1 - x) ** 4, out5 = (x: number) => 1 - (1 - x) ** 5, in3 = (x: number) => x ** 3
const inout = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2)
const back = (x: number, k = 1.7) => 1 + (k + 1) * (x - 1) ** 3 + k * (x - 1) ** 2
const elastic = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-9 * x) * Math.sin((x * 9 - 0.75) * ((2 * PI) / 3)) + 1)
const bounce = (x: number) => { const n = 7.5625, d = 2.75; return x < 1 / d ? n * x * x : x < 2 / d ? n * (x -= 1.5 / d) * x + 0.75 : x < 2.5 / d ? n * (x -= 2.25 / d) * x + 0.9375 : n * (x -= 2.625 / d) * x + 0.984375 }
const soon = (q: number, k = 3) => clamp(q * k)

/** Avancée d'une unité d'après celle de l'animation. */
export function unitProgress(a: Pick<TextAnim, 'spread' | 'order'>, p: number, i: number, n: number, rnd: number): number {
  if (p >= 1) return 1
  if (p <= 0) return 0
  const r = n > 1 ? i / (n - 1) : 0
  const d = a.order === 'end' ? 1 - r : a.order === 'center' ? Math.abs(2 * r - 1) : a.order === 'edges' ? 1 - Math.abs(2 * r - 1) : a.order === 'random' ? rnd : r
  if (a.spread >= 1) return clamp(p * n - (a.order ? d * (n - 1) : i))
  return clamp((p - d * a.spread) / (1 - a.spread))
}

const GLYPHS = 'ABCDEFGHJKLMNPRSTUVXYZ0123456789#%&/+=<>'
const scramble = (q: number, u: UnitInfo): UnitState => {
  if (q >= 1 || !/[\p{L}\p{N}]/u.test(u.s)) return { opacity: q > 0 ? 1 : 0 }
  if (q <= 0) return { opacity: 0 }
  return { ch: GLYPHS[Math.floor(u.rnd(Math.floor(q * 9) + 3) * GLYPHS.length)], opacity: 0.55 + 0.45 * q }
}
/** Un tube qui hésite : quelques éclairs, puis la lumière tient. */
const flicker = (q: number, u: UnitInfo) => { if (q >= 1) return 1; if (q <= 0) return 0; const s = Math.floor(q * 12), on = u.rnd(s + 11); return s > 8 ? 1 : on > 0.62 - q * 0.4 ? 0.55 + 0.45 * on : 0.06 }
const glitch = (q: number, u: UnitInfo): UnitState => {
  if (q >= 1) return {}
  if (q <= 0) return { opacity: 0 }
  const s = Math.floor(q * 11), f = (1 - q) ** 0.8, r = (k: number) => u.rnd(s * 7 + k) * 2 - 1
  return { opacity: s === 1 || s === 4 ? 0.25 : 1, split: 0.16 * f * (0.4 + Math.abs(r(1))), bands: f < 0.02 ? undefined : [0, 1, 2, 3, 4].map(k => (Math.abs(r(k + 2)) > 0.45 ? r(k + 2) * 0.55 * f : 0)), x: r(9) * 0.12 * f }
}
const counter = (q: number, u: UnitInfo): UnitState => {
  if (!u.num) return { opacity: soon(q, 4) }
  if (u.p >= 1) return {}
  const now = Math.floor(u.num.v * out3(u.p)), d = Math.floor(now / 10 ** u.num.place), show = u.num.place === 0 || d > 0
  return { ch: String(d % 10), opacity: show ? soon(u.p, 8) : 0 }
}
/** Volet plein qui passe sur chaque ligne et découvre le texte derrière lui. */
const shutter = (color: (d: Deco) => string) => (d: Deco) => {
  d.lines.forEach((l, i) => {
    const q = d.q(i, d.lines.length)
    if (q <= 0 || q >= 1 || !l.w) return
    const a = q < 0.5 ? 0 : inout((q - 0.5) * 2), b = q < 0.5 ? inout(q * 2) : 1, m = d.P * 0.1, x = l.x - m, w = l.w + 2 * m
    d.g.fillStyle = color(d)
    // La collure : le bord du volet est coupé en biais.
    const s = (l.bottom - l.top) * 0.22, xa = x + a * (w + s) - (a > 0 ? s : 0), xb = x + b * (w + s) - (b < 1 ? s : 0)
    d.g.beginPath(); d.g.moveTo(Math.max(x, xa + (a > 0 ? s : 0)), l.top); d.g.lineTo(Math.min(x + w, xb + (b < 1 ? s : 0)), l.top); d.g.lineTo(Math.min(x + w, xb), l.bottom); d.g.lineTo(Math.max(x, xa), l.bottom); d.g.closePath(); d.g.fill()
  })
}
const shutterText = (q: number): UnitState => (q >= 1 ? {} : { wipe: [0, q < 0.5 ? 0 : inout((q - 0.5) * 2)] })
/** Trait de surligneur : il s'étire derrière la ligne, puis se retire de l'autre côté. */
const marker = (d: Deco) => d.lines.forEach((l, i) => {
  const q = d.q(i, d.lines.length)
  if (q <= 0 || q >= 1 || !l.w) return
  const b = out4(clamp(q / 0.5)), a = in3(clamp((q - 0.55) / 0.45)), m = d.P * 0.12, x0 = l.x - m, w = l.w + 2 * m, h = l.bottom - l.top
  if (b - a < 0.002) return
  d.g.fillStyle = d.accent; d.g.beginPath()
  const xa = x0 + a * w, xb = x0 + b * w, y0 = l.top + h * 0.1, y1 = l.bottom - h * 0.04, s = d.P * 0.05
  d.g.moveTo(xa + s, y0 + s); d.g.lineTo(xb, y0); d.g.lineTo(xb - s, y1 - s); d.g.lineTo(xa, y1); d.g.closePath(); d.g.fill()
})
/** Curseur de la machine à écrire, juste après la dernière lettre frappée. */
const caret = (d: Deco) => {
  const n = d.units.length, k = Math.min(n, Math.ceil(d.p * n))
  if (d.p >= 1 || d.p <= 0 || !d.lines.length) return
  const last = d.units[Math.max(0, k - 1)], l = d.lines[last?.line ?? 0], x = last ? (k ? last.x + last.w : last.x) : l.x
  d.g.fillStyle = d.color; d.g.fillRect(Math.round(x + d.P * 0.06), l.top + (l.bottom - l.top) * 0.08, Math.max(2, d.P * 0.055), (l.bottom - l.top) * 0.8)
}

type Def = Omit<TextAnim, 'by' | 'cat'> & { by?: Level }
const make = (cat: TextAnimCat, list: Def[]): TextAnim[] => list.map(a => ({ by: cat, ...a, cat }))
export const TEXT_IN: TextAnim[] = [
  ...make('letter', [
    { id: 't-type', fr: 'Machine à écrire', en: 'Typewriter', spread: 1, margin: [0.3, 0], dur: 1.4, box: 'type', at: q => ({ opacity: q > 0 ? 1 : 0 }), over: caret },
    { id: 't-fade', fr: 'Fondu', en: 'Fade', spread: 0.6, margin: [0, 0], dur: 1, at: q => ({ opacity: q }) },
    { id: 't-rise', fr: 'Montée masquée', en: 'Masked rise', spread: 0.55, margin: [0, 0], dur: 0.9, at: q => ({ y: (1 - out4(q)) * 1.25, clip: 'b' }) },
    { id: 't-drop', fr: 'Descente masquée', en: 'Masked drop', spread: 0.55, margin: [0, 0], dur: 0.9, at: q => ({ y: -(1 - out4(q)) * 1.25, clip: 't' }) },
    { id: 't-cascade', fr: 'Cascade', en: 'Cascade', spread: 0.62, margin: [0.4, 1.1], dur: 1.1, at: q => ({ y: -(1 - out3(q)) * 0.9, rot: (1 - out3(q)) * -22, opacity: soon(q, 2.2) }) },
    { id: 't-bounce', fr: 'Rebond', en: 'Bounce', spread: 0.5, margin: [0, 1.8], dur: 1.3, at: q => ({ y: -(1 - bounce(q)) * 1.7, opacity: soon(q, 8) }) },
    { id: 't-blur', fr: 'Mise au point', en: 'Focus pull', spread: 0.45, margin: [0.7, 0.7], dur: 1.1, at: q => ({ blur: (1 - out3(q)) * 0.32, opacity: soon(q, 1.6) }) },
    { id: 't-scatter', fr: 'Dispersion', en: 'Scatter', spread: 0.3, order: 'random', margin: [2.6, 2], dur: 1.2, at: (q, u) => { const k = 1 - out4(q); return { x: (u.rnd(1) * 2 - 1) * 2.4 * k, y: (u.rnd(2) * 2 - 1) * 1.8 * k, rot: (u.rnd(3) * 2 - 1) * 110 * k, sx: 1 - 0.4 * k, sy: 1 - 0.4 * k, opacity: soon(q, 2) } } },
    { id: 't-track', fr: 'Lettres qui se resserrent', en: 'Tracking in', spread: 0, margin: [3, 0], dur: 1.2, at: (q, u) => ({ x: clamp(u.dx * 0.55, -3, 3) * (1 - out4(q)), opacity: soon(q, 1.7) }) },
    { id: 't-flip', fr: 'Volte', en: 'Flip', spread: 0.5, margin: [0.2, 0.2], dur: 1.1, at: q => { const a = (1 - out3(q)) * PI * 0.5; return { sx: Math.max(0.001, Math.cos(a)), skew: Math.sin(a) * 14, opacity: soon(q, 5) } } },
    { id: 't-tilt', fr: 'Bascule', en: 'Tilt up', spread: 0.5, margin: [0.2, 0.3], dur: 1.1, at: q => { const a = (1 - back(q, 1.4)) * PI * 0.5; return { sy: Math.max(0.001, Math.cos(a)), skew: Math.sin(a) * -24, oy: 1, opacity: soon(q, 4) } } },
    { id: 't-wave', fr: 'Vague', en: 'Wave', spread: 0.55, margin: [0, 0.9], dur: 1.4, at: q => ({ y: Math.sin(q * PI * 2.2) * -0.55 * (1 - q) ** 1.2, opacity: soon(q, 3) }) },
    { id: 't-neon', fr: 'Néon', en: 'Neon', spread: 0.35, order: 'random', margin: [0.7, 0.7], dur: 1.6, at: (q, u) => { const k = flicker(q, u); return { opacity: k, glow: q >= 1 ? 0 : k * (1 - in3(q)) } } },
    { id: 't-decode', fr: 'Décodage', en: 'Decode', spread: 0.6, margin: [0.2, 0.1], dur: 1.2, at: scramble },
    { id: 't-count', fr: 'Compteur', en: 'Counter', spread: 0.1, margin: [0.1, 0.1], dur: 1.6, at: counter },
    { id: 't-draw', fr: 'Tracé du contour', en: 'Drawn outline', spread: 0.35, margin: [0.1, 0.1], dur: 1.8, at: q => { const f = clamp((q - 0.6) / 0.4); return { outline: 1 - f, dash: inout(clamp(q / 0.7)) } } },
    { id: 't-stretch', fr: 'Élastique', en: 'Elastic', spread: 0.45, margin: [0.2, 0.5], dur: 1.3, at: q => { const k = elastic(q); return { sy: Math.max(0.001, k), sx: 1 + (1 - k) * 0.25, oy: 1, opacity: soon(q, 10) } } },
  ]),
  ...make('word', [
    { id: 't-words-up', fr: 'Mots qui montent', en: 'Words rise', spread: 0.6, margin: [0, 0.5], dur: 1, at: q => ({ y: (1 - out4(q)) * 0.45, opacity: soon(q, 1.8) }) },
    { id: 't-words-pop', fr: 'Mots qui éclosent', en: 'Words pop', spread: 0.6, margin: [0.4, 0.3], dur: 1, at: q => { const k = back(q, 2.2); return { sx: Math.max(0.001, k), sy: Math.max(0.001, k), opacity: soon(q, 6) } } },
    { id: 't-words-blur', fr: 'Mots au point', en: 'Words in focus', spread: 0.55, margin: [0.7, 0.8], dur: 1.2, at: q => ({ blur: (1 - out3(q)) * 0.28, y: (1 - out3(q)) * 0.18, opacity: soon(q, 1.5) }) },
    { id: 't-slam', fr: 'Impact', en: 'Slam', spread: 0.65, margin: [2.2, 1], dur: 1, at: (q, u) => { if (q <= 0) return { opacity: 0 }; const f = clamp(q / 0.45), k = 1 + (1 - in3(f)) * Math.min(1.5, 4 / Math.max(1, u.w)), r = clamp((q - 0.45) / 0.55), j = q > 0.45 ? (1 - r) ** 2 * 0.07 : 0; return { sx: k, sy: k, opacity: soon(f, 1.4), x: Math.sin(r * 26 + u.i) * j, y: Math.cos(r * 31) * j } } },
  ]),
  ...make('line', [
    { id: 't-lines', fr: 'Lignes masquées', en: 'Masked lines', spread: 0.35, margin: [0, 0], dur: 0.9, at: q => ({ y: (1 - out5(q)) * 1.35, clip: 'b' }) },
    { id: 't-slide', fr: 'Lignes croisées', en: 'Crossing lines', spread: 0.25, margin: [2.6, 0], dur: 1, at: (q, u) => ({ x: (u.line % 2 ? 1 : -1) * (1 - out4(q)) * 2.5, opacity: soon(q, 1.8) }) },
    { id: 't-shutter', fr: 'Volet', en: 'Shutter', spread: 0.3, margin: [0.2, 0.1], dur: 1.1, at: shutterText, over: shutter(d => d.color) },
    { id: 't-marker', fr: 'Surligneur', en: 'Highlighter', spread: 0.35, margin: [0.3, 0.2], dur: 1.4, at: q => ({ wipe: [0, q >= 1 ? 1 : out4(clamp(q / 0.5))] }), under: marker },
    { id: 't-glitch', fr: 'Parasites', en: 'Glitch', spread: 0.12, margin: [0.8, 0.1], dur: 0.8, at: glitch },
  ]),
]
/** Sorties : q va de 1 (en place) à 0 (parti). `order: 'end'` fait partir la première unité en premier. */
export const TEXT_OUT: TextAnim[] = [
  ...make('letter', [
    { id: 't-o-type', fr: 'Effacement', en: 'Backspace', spread: 1, margin: [0.3, 0], dur: 0.8, box: 'type', at: q => ({ opacity: q > 0 ? 1 : 0 }), over: caret },
    { id: 't-o-fade', fr: 'Fondu', en: 'Fade', spread: 0.6, order: 'end', margin: [0, 0], dur: 0.8, at: q => ({ opacity: q }) },
    { id: 't-o-rise', fr: 'Sortie par le haut', en: 'Masked exit up', spread: 0.5, order: 'end', margin: [0, 0], dur: 0.7, at: q => ({ y: -(1 - out4(q)) * 1.25, clip: 't' }) },
    { id: 't-o-drop', fr: 'Sortie par le bas', en: 'Masked exit down', spread: 0.5, order: 'end', margin: [0, 0], dur: 0.7, at: q => ({ y: (1 - out4(q)) * 1.25, clip: 'b' }) },
    { id: 't-o-fall', fr: 'Chute', en: 'Fall', spread: 0.45, order: 'random', margin: [0.5, 2.2], dur: 1, at: (q, u) => { const k = (1 - q) ** 2; return { y: k * 2.1, rot: (u.rnd(1) * 2 - 1) * 70 * k, opacity: soon(q, 2) } } },
    { id: 't-o-hop', fr: 'Saut', en: 'Hop', spread: 0.5, order: 'end', margin: [0.2, 1.4], dur: 0.9, at: q => { const k = 1 - q; return { y: -Math.sin(k * PI * 0.62) * 0.5 + in3(k) * 1.6, opacity: soon(q, 3) } } },
    { id: 't-o-blur', fr: 'Perte du point', en: 'Defocus', spread: 0.4, order: 'end', margin: [0.7, 0.7], dur: 0.9, at: q => ({ blur: (1 - q) ** 1.6 * 0.34, opacity: soon(q, 1.5) }) },
    { id: 't-o-scatter', fr: 'Dispersion', en: 'Scatter', spread: 0.25, order: 'random', margin: [2.6, 2], dur: 0.9, at: (q, u) => { const k = (1 - q) ** 2; return { x: (u.rnd(1) * 2 - 1) * 2.4 * k, y: (u.rnd(2) * 2 - 1) * 1.8 * k, rot: (u.rnd(3) * 2 - 1) * 110 * k, sx: 1 - 0.4 * k, sy: 1 - 0.4 * k, opacity: soon(q, 1.8) } } },
    { id: 't-o-track', fr: 'Lettres qui s’écartent', en: 'Tracking out', spread: 0, margin: [3, 0], dur: 0.9, at: (q, u) => ({ x: clamp(u.dx * 0.55, -3, 3) * (1 - q) ** 2, opacity: soon(q, 1.4) }) },
    { id: 't-o-flip', fr: 'Volte', en: 'Flip', spread: 0.45, order: 'end', margin: [0.2, 0.2], dur: 0.8, at: q => { const a = (1 - q) ** 2 * PI * 0.5; return { sx: Math.max(0.001, Math.cos(a)), skew: Math.sin(a) * -14, opacity: soon(q, 5) } } },
    { id: 't-o-tilt', fr: 'Bascule', en: 'Tilt down', spread: 0.45, order: 'end', margin: [0.2, 0.3], dur: 0.8, at: q => { const a = (1 - q) ** 2 * PI * 0.5; return { sy: Math.max(0.001, Math.cos(a)), skew: Math.sin(a) * 24, oy: 1, opacity: soon(q, 4) } } },
    { id: 't-o-neon', fr: 'Néon qui lâche', en: 'Neon off', spread: 0.35, order: 'random', margin: [0.7, 0.7], dur: 1, at: (q, u) => { const k = flicker(q, u); return { opacity: k, glow: q >= 1 ? 0 : k * (1 - q) } } },
    { id: 't-o-decode', fr: 'Brouillage', en: 'Encode', spread: 0.55, order: 'end', margin: [0.2, 0.1], dur: 0.9, at: scramble },
    { id: 't-o-count', fr: 'Compte à rebours', en: 'Count down', spread: 0.1, margin: [0.1, 0.1], dur: 1, at: counter },
    { id: 't-o-draw', fr: 'Contour qui s’efface', en: 'Outline erased', spread: 0.3, order: 'end', margin: [0.1, 0.1], dur: 1.2, at: q => { const f = clamp((q - 0.6) / 0.4); return { outline: 1 - f, dash: inout(clamp(q / 0.7)) } } },
    { id: 't-o-squash', fr: 'Écrasement', en: 'Squash', spread: 0.4, order: 'end', margin: [0.3, 0.4], dur: 0.8, at: q => { const k = back(q, 2.4); return { sy: Math.max(0.001, k), sx: 1 + (1 - k) * 0.4, oy: 1, opacity: soon(q, 6) } } },
  ]),
  ...make('word', [
    { id: 't-o-words-up', fr: 'Mots qui montent', en: 'Words rise', spread: 0.5, order: 'end', margin: [0, 0.5], dur: 0.8, at: q => ({ y: -((1 - q) ** 2) * 0.45, opacity: soon(q, 1.6) }) },
    { id: 't-o-words-pop', fr: 'Mots qui rentrent', en: 'Words shrink', spread: 0.5, order: 'end', margin: [0.4, 0.3], dur: 0.8, at: q => { const k = back(q, 2.2); return { sx: Math.max(0.001, k), sy: Math.max(0.001, k), opacity: soon(q, 5) } } },
    { id: 't-o-words-blur', fr: 'Mots qui s’estompent', en: 'Words defocus', spread: 0.5, order: 'end', margin: [0.7, 0.8], dur: 0.9, at: q => ({ blur: (1 - q) ** 1.5 * 0.3, y: -((1 - q) ** 2) * 0.18, opacity: soon(q, 1.4) }) },
  ]),
  ...make('line', [
    { id: 't-o-lines', fr: 'Lignes masquées', en: 'Masked lines', spread: 0.3, order: 'end', margin: [0, 0], dur: 0.7, at: q => ({ y: -((1 - q) ** 3) * 1.35, clip: 't' }) },
    { id: 't-o-slide', fr: 'Lignes croisées', en: 'Crossing lines', spread: 0.2, order: 'end', margin: [2.6, 0], dur: 0.8, at: (q, u) => ({ x: (u.line % 2 ? -1 : 1) * (1 - q) ** 3 * 2.5, opacity: soon(q, 1.8) }) },
    { id: 't-o-shutter', fr: 'Volet', en: 'Shutter', spread: 0.3, margin: [0.2, 0.1], dur: 0.9, at: shutterText, over: shutter(d => d.color) },
    { id: 't-o-marker', fr: 'Surligneur', en: 'Highlighter', spread: 0.3, margin: [0.3, 0.2], dur: 1, at: q => ({ wipe: [0, q >= 1 ? 1 : out4(clamp(q / 0.5))] }), under: marker },
    { id: 't-o-glitch', fr: 'Parasites', en: 'Glitch', spread: 0.12, margin: [0.8, 0.1], dur: 0.6, at: glitch },
  ]),
]
/** Mouvement calme et continu ; t en secondes, déjà multiplié par la vitesse. */
export const TEXT_LOOPS: TextLoop[] = [
  { id: 't-l-wave', fr: 'Vague', en: 'Wave', by: 'letter', margin: [0, 0.2], at: (t, u) => ({ y: Math.sin(t * PI * 1.4 - u.dx * 0.75) * 0.1 }) },
  { id: 't-l-float', fr: 'Flottement', en: 'Float', by: 'word', margin: [0.1, 0.15], at: (t, u) => ({ y: Math.sin(t * 1.7 + u.i * 1.3) * 0.05, rot: Math.sin(t * 1.2 + u.i * 2.1) * 1.1 }) },
  { id: 't-l-shake', fr: 'Tremblement', en: 'Shake', by: 'letter', margin: [0.1, 0.1], at: (t, u) => { const s = Math.floor(t * 18); return { x: (u.rnd(s * 3 + 1) - 0.5) * 0.07, y: (u.rnd(s * 3 + 2) - 0.5) * 0.07, rot: (u.rnd(s * 3 + 3) - 0.5) * 5 } } },
  { id: 't-l-boil', fr: 'Dessin animé', en: 'Line boil', by: 'letter', margin: [0.1, 0.1], at: (t, u) => { const s = Math.floor(t * 7); return { rot: (u.rnd(s * 3 + 1) - 0.5) * 4.5, y: (u.rnd(s * 3 + 2) - 0.5) * 0.035, sx: 1 + (u.rnd(s * 3 + 3) - 0.5) * 0.05 } } },
  { id: 't-l-beat', fr: 'Battement', en: 'Beat', by: 'word', margin: [0.4, 0.15], at: (t, u) => { const x = ((t - u.i * 0.12) % 1 + 1) % 1, k = 1 + 0.07 * Math.exp(-x * 7) * Math.min(1, x * 24); return { sx: k, sy: k } } },
  { id: 't-l-swing', fr: 'Balancier', en: 'Swing', by: 'letter', margin: [0.2, 0.2], at: (t, u) => ({ rot: Math.sin(t * PI * 1.1 - u.i * 0.45) * 7, oy: 0 }) },
  { id: 't-l-neon', fr: 'Néon fatigué', en: 'Tired neon', by: 'letter', margin: [0.7, 0.7], at: (t, u) => { const s = Math.floor(t * 14), weak = u.rnd(5) > 0.72, off = weak && u.rnd(Math.floor(t * 1.1) + 40) > 0.55 && u.rnd(s + 90) > 0.45; return { opacity: off ? 0.3 : 1, glow: off ? 0.1 : 0.75 + 0.1 * Math.sin(t * 9) } } },
  { id: 't-l-jump', fr: 'Ola', en: 'Hop', by: 'letter', margin: [0, 0.5], at: (t, u) => { const span = Math.max(1.2, u.n * 0.07 + 0.8), x = (((t - u.i * 0.07) % span) + span) % span, k = x < 0.45 ? Math.sin((x / 0.45) * PI) : 0; return { y: -k * 0.34, sy: 1 + k * 0.06, oy: 1 } } },
]
export const textAnimById = new Map([...TEXT_IN, ...TEXT_OUT].map(a => [a.id, a]))
export const textLoopById = new Map(TEXT_LOOPS.map(a => [a.id, a]))
export const isTextAnim = (id: string | undefined) => !!id?.startsWith('t-')
