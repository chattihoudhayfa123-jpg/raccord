/**
 * Rendu des titres et sous-titres sur un canvas transparent.
 *
 * La mise en page se calcule en cadratins (1 = taille de la police), jamais en pixels : l'aperçu et l'export
 * coupent donc les lignes au même endroit. Le bloc est centré dans l'image rendue et la marge est symétrique :
 * une ombre ou une animation qui déborde agrandit l'image sans déplacer le texte.
 * Aligné à gauche ou à droite, le texte s'appuie sur une boîte large de `width` : le corriger ne le fait pas glisser.
 */
import { type Clip, type TextStyle, clamp, lerp } from '../model.ts'
import { fontById, fontVersion, wantFont } from './fonts.ts'
import { roundPoly } from './shapes.ts'
import { type Deco, type Level, type TextAnim, type UnitInfo, type UnitState, textAnimById, textLoopById, unitProgress } from './text-anims.ts'
import { type TimedRange, timeWords } from './captions.ts'

export interface TextImage { w: number; h: number }
type Ctx = OffscreenCanvasRenderingContext2D

// --- Police et mesure ----------------------------------------------------------
const REF = 100
/** Graisse réellement disponible : jamais de faux gras sur une police qui n'en a qu'une. */
function weightOf(s: TextStyle) { const l = fontById(s.font)?.weights; return l?.length ? l.reduce((a, b) => (Math.abs(b - s.weight) < Math.abs(a - s.weight) ? b : a)) : s.weight }
const fontOf = (s: TextStyle, px: number) => `${s.italic ? 'italic ' : ''}${weightOf(s)} ${px}px "${s.font}", "Instrument Sans Variable", system-ui, sans-serif`
let probe: Ctx | undefined
const ruler = () => (probe ??= new OffscreenCanvas(4, 4).getContext('2d')!)
function setFont(g: Ctx, s: TextStyle, px: number, ls: number) {
  g.font = fontOf(s, px); g.fontKerning = 'normal'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.lineJoin = 'round'; g.lineCap = 'round'
  // Sans arrondi au pixel : les lettres glissent au lieu de sauter, et les coupes ne dépendent pas de la taille.
  if ('textRendering' in g) g.textRendering = 'geometricPrecision'
  if ('letterSpacing' in g) g.letterSpacing = `${ls * px}px`
}
/** Taille de la police en pixels. En vertical, la largeur commande : un titre garde la même présence. */
const pxOf = (s: TextStyle, W: number, H: number) => Math.max(1, (s.size / 100) * Math.min(H, W * 1.2))

// --- Écritures -----------------------------------------------------------------
const BREAK = ' \\u1680\\u2000-\\u2006\\u2008-\\u200b\\u205f\\u3000'
const RUNS = new RegExp(`[^${BREAK}]+`, 'gu'), CHUNK = new RegExp(`([^${BREAK}]*)([${BREAK}]*)`, 'gu')
const NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u
/** Écritures dont les lettres se lient : on les anime mot par mot, jamais lettre par lettre. */
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Nko}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u
const EMOJI = /\p{Extended_Pictographic}/u
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' }), wordSeg = new Intl.Segmenter(undefined, { granularity: 'word' })
const split = (s: string) => Array.from(graphemes.segment(s), x => x.segment)
const NO_START = /^[\p{Pe}\p{Pf}、。，．・：；？！…‥ーぁぃぅぇぉっゃゅょァィゥェォッャュョ々)\]}.,:;!?%]/u, NO_END = /[\p{Ps}\p{Pi}([{]$/u
/** Points de coupe à l'intérieur d'un mot : traits d'union, et mots des écritures sans espaces. */
function inside(s: string): string[] {
  const parts = NOSPACE.test(s) ? Array.from(wordSeg.segment(s), x => x.segment) : s.split(/(?<=[\p{L}\p{N}][-–—])(?=[\p{L}\p{N}])/u), out: string[] = []
  for (const p of parts) if (out.length && (NO_START.test(p) || NO_END.test(out.at(-1)!))) out[out.length - 1] += p; else out.push(p)
  return out
}
/** Espaces insécables de la typographie française, sans changer la longueur du texte. */
const typo = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[\t\u2028]/g, ' ').replace(/ (?=[;:?!»%€])/g, '\u00a0').replace(/« /g, '«\u00a0').replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0')

// --- Mise en page --------------------------------------------------------------
interface Run { s: string; /** Position dans le texte. */ a: number; x: number; w: number; line: number; word: number }
interface Row { s: string; a: number; x: number; w: number; y: number; rtl: boolean; ls: number }
interface Layout {
  text: string; rows: Row[]; words: Run[]; w: number; h: number; /** Étendue des lignes. */ x0: number; x1: number
  cap: number; asc: number; desc: number; /** Encombrement réel de la police. */ up: number; down: number
  glyphs?: Run[]
}
const cache = new Map<string, Layout>()
function measure(g: Ctx, s: string) { return g.measureText(s).width / REF }

function wrap(g: Ctx, T: string, from: number, to: number, max: number, balance: boolean): { a: number; b: number }[] {
  interface Piece { a: number; b: number; w: number; sp: number }
  const pieces: Piece[] = [], para = T.slice(from, to)
  for (const m of para.matchAll(CHUNK)) {
    if (!m[0]) continue
    let at = from + m.index
    const parts = m[1] ? inside(m[1]) : ['']
    parts.forEach((p, i) => {
      const w = p ? measure(g, p) : 0, sp = i === parts.length - 1 && m[2] ? measure(g, m[2]) : 0
      if (w <= max) pieces.push({ a: at, b: at + p.length, w, sp })
      else {
        // Mot plus large que la ligne : coupé entre deux lettres.
        let a = at, cur = '', cw = 0
        for (const c of split(p)) { const n = measure(g, cur + c); if (cur && n > max) { pieces.push({ a, b: a + cur.length, w: cw, sp: 0 }); a += cur.length; cur = c; cw = measure(g, c) } else { cur += c; cw = n } }
        pieces.push({ a, b: a + cur.length, w: cw, sp })
      }
      at += p.length
    })
  }
  if (!pieces.length) return [{ a: from, b: from }]
  const fill = (lim: number) => {
    const out: { a: number; b: number }[] = []
    let w = 0, gap = 0, cur: { a: number; b: number } | null = null
    for (const p of pieces) {
      if (cur && w + gap + p.w > lim + 1e-6) { out.push(cur); cur = null }
      if (!cur) { cur = { a: p.a, b: p.b }; w = p.w } else { cur.b = p.b; w += gap + p.w }
      gap = p.sp
    }
    out.push(cur!)
    return out
  }
  const base = fill(max)
  if (!balance || base.length < 2 || base.length > 6) return base
  // Lignes équilibrées : la plus petite largeur qui garde le même nombre de lignes.
  let lo = Math.max(...pieces.map(p => p.w)), hi = max
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (fill(mid).length <= base.length) hi = mid; else lo = mid }
  return fill(hi)
}

function build(s: TextStyle, max: number, caption: boolean): Layout {
  const g = ruler()
  let T = typo(s.text)
  if (s.upper) T = T.toLocaleUpperCase()
  setFont(g, s, REF, 0)
  const H = g.measureText('H'), tall = g.measureText('ÉÂ'), low = g.measureText('gjpqyç')
  const cap = H.actualBoundingBoxAscent / REF || 0.7, asc = Math.max(cap, tall.actualBoundingBoxAscent / REF), desc = Math.max(0.05, low.actualBoundingBoxDescent / REF)
  const up = Math.max(asc, H.fontBoundingBoxAscent / REF || 0), down = Math.max(desc, H.fontBoundingBoxDescent / REF || 0)
  const paras = (t: string) => { const out: { a: number; b: number }[] = []; let a = 0; for (const p of t.split('\n')) { out.push({ a, b: a + p.length }); a += p.length + 1 } return out }
  const spacing = (p: { a: number; b: number }) => (JOINED.test(T.slice(p.a, p.b)) ? 0 : s.letterSpacing)
  const flow = (t: string) => paras(t).flatMap(p => { const ls = spacing(p); setFont(g, s, REF, ls); return wrap(g, t, p.a, p.b, max + ls, s.align === 'center').map(l => ({ ...l, ls, rtl: RTL.test(/\p{L}/u.exec(t.slice(p.a, p.b))?.[0] ?? '') })) })
  let list = flow(T)
  // Sous-titre dont les lignes voulues ne tiennent plus (police agrandie) : on recompose au lieu d'empiler des bouts de ligne.
  if (caption && T.includes('\n') && list.length > T.split('\n').length && !/^\s*[-–—]/m.test(T)) { const one = T.replace(/\n/g, ' '), again = flow(one); if (again.length < list.length) { T = one; list = again } }
  const lh = Math.max(0.5, s.lineHeight), n = list.length, rows: Row[] = [], words: Run[] = []
  // Centrage optique : le milieu des capitales, à peine remonté quand il y a des minuscules à jambage.
  const base = lh / 2 + cap / 2 - (s.upper ? 0 : 0.035)
  list.forEach((l, i) => { setFont(g, s, REF, l.ls); const str = T.slice(l.a, l.b); rows.push({ s: str, a: l.a, x: 0, w: str ? Math.max(0, measure(g, str) - l.ls) : 0, y: i * lh + base, rtl: l.rtl, ls: l.ls }) })
  const wide = Math.max(0, ...rows.map(r => r.w)), w = Math.max(0.5, s.align === 'center' ? wide : Math.max(max, wide))
  let id = 0
  rows.forEach((r, i) => {
    r.x = s.align === 'left' ? 0 : s.align === 'right' ? w - r.w : (w - r.w) / 2
    setFont(g, s, REF, r.ls)
    const parts: { s: string; o: number }[] = []
    for (const m of r.s.matchAll(RUNS)) if (NOSPACE.test(m[0])) { let o = m.index; for (const p of inside(m[0])) { parts.push({ s: p, o }); o += p.length } } else parts.push({ s: m[0], o: m.index })
    const xs = r.rtl || RTL.test(r.s) ? bidi(g, r, parts) : parts.map(p => measure(g, r.s.slice(0, p.o + p.s.length)) - measure(g, p.s))
    parts.forEach((p, k) => words.push({ s: p.s, a: r.a + p.o, x: r.x + xs[k], w: Math.max(0, measure(g, p.s) - r.ls), line: i, word: id++ }))
  })
  const full = rows.filter(r => r.w > 0)
  return { text: T, rows, words, w, h: n * lh, x0: full.length ? Math.min(...full.map(r => r.x)) : 0, x1: full.length ? Math.max(...full.map(r => r.x + r.w)) : w, cap, asc, desc, up, down }
}
/** Ordre visuel des mots quand la ligne contient une écriture de droite à gauche. */
function bidi(g: Ctx, r: Row, parts: { s: string; o: number }[]): number[] {
  const dir = parts.map(p => (RTL.test(p.s) ? 'R' : /\p{L}/u.test(p.s) ? 'L' : 'N')), base = r.rtl ? 'R' : 'L'
  dir.forEach((d, i) => { if (d === 'N') { const a = dir.slice(0, i).findLast(x => x !== 'N') ?? base, b = dir.slice(i + 1).find(x => x !== 'N') ?? base; dir[i] = a === b && !(r.rtl && a === 'L' && /\d/.test(parts[i].s) && b !== 'L') ? a : base } })
  const order: number[] = []
  for (let i = 0; i < parts.length;) {
    let j = i
    while (j < parts.length && dir[j] === dir[i]) j++
    const run = [...Array(j - i).keys()].map(k => k + i)
    order.push(...(r.rtl ? (dir[i] === 'L' ? run.reverse() : run) : dir[i] === 'R' ? run.reverse() : run))
    i = j
  }
  if (r.rtl) order.reverse()
  const ws = parts.map(p => measure(g, p.s)), gaps = parts.length > 1 ? (r.w + r.ls - ws.reduce((a, b) => a + b, 0)) / (parts.length - 1) : 0, xs: number[] = []
  let x = 0
  for (const i of order) { xs[i] = x; x += ws[i] + gaps }
  return xs
}
function layoutOf(c: Clip, W: number, H: number): Layout {
  const s = c.text!, max = Math.max(1, Math.round(((s.width * W) / pxOf(s, W, H)) * 50) / 50)
  const key = `${fontVersion}|${s.font}|${s.weight}|${s.italic ? 1 : 0}${s.upper ? 1 : 0}${c.caption ? 1 : 0}|${s.align}|${s.lineHeight}|${s.letterSpacing}|${max}|${s.text}`
  let m = cache.get(key)
  if (!m) {
    wantFont(s.font, { weight: s.weight, italic: s.italic, text: s.upper ? s.text + s.text.toLocaleUpperCase() : s.text })
    m = build(s, max, !!c.caption)
    if (cache.size > 300) for (const k of [...cache.keys()].slice(0, 100)) cache.delete(k)
    cache.set(key, m)
  }
  return m
}
/** Lettres et leur place. Les ligatures (fi, fl…) restent d'un bloc pour que rien ne saute à la fin. */
function glyphsOf(m: Layout, s: TextStyle): Run[] {
  if (m.glyphs) return m.glyphs
  const g = ruler(), out: Run[] = []
  for (const w of m.words) {
    const r = m.rows[w.line]
    if (r.rtl || RTL.test(r.s) || JOINED.test(w.s)) { out.push(w); continue }
    setFont(g, s, REF, r.ls)
    const parts: string[] = []
    for (const c of split(w.s)) { const p = parts.at(-1); if (p && !r.ls && /^ff?[fil]$/.test(p + c)) parts[parts.length - 1] += c; else parts.push(c) }
    let a = w.a
    for (const c of parts) { const pw = measure(g, c); out.push({ s: c, a, x: r.x + measure(g, r.s.slice(0, a - r.a + c.length)) - pw, w: Math.max(0, pw - r.ls), line: w.line, word: w.word }); a += c.length }
  }
  return (m.glyphs = out)
}
export interface Line { text: string; w: number }
/** Lignes telles qu'elles s'affichent, en pixels du cadre. */
export function lines(s: TextStyle, W: number, H: number): { list: Line[]; px: number; lh: number; w: number } {
  const m = layoutOf({ text: s } as Clip, W, H), px = pxOf(s, W, H)
  return { list: m.rows.map(r => ({ text: r.s, w: r.w * px })), px, lh: px * s.lineHeight, w: m.w * px }
}

// --- Courbure --------------------------------------------------------------------
/** Texte en arc : `curve` de -100 à 100 ; 100 = cercle presque fermé, positif = voûte, négatif = coupe. */
interface Geo { w: number; h: number; dx: number; dy: number; arc?: { dir: 1 | -1; r: number[]; mid: number; xm: number } }
function geometry(s: TextStyle, m: Layout): Geo {
  const span = m.x1 - m.x0
  if (Math.abs(s.curve) < 1 || span <= 0) return { w: m.w, h: m.h, dx: 0, dy: 0 }
  const dir = s.curve > 0 ? 1 : -1, turn = Math.min(1, Math.abs(s.curve) / 100) * Math.PI * 1.94, mid = dir > 0 ? 0.3 : -0.35, big = m.rows.reduce((b, r, i) => (r.w > m.rows[b].w ? i : b), 0)
  const r0 = span / turn - mid, ys = m.rows.map(r => r.y - m.rows[big].y)
  let r = ys.map(y => r0 - dir * y)
  const low = Math.min(...r)
  if (low < 0.6) r = r.map(x => x + 0.6 - low)
  const xm = (m.x0 + m.x1) / 2
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  m.rows.forEach((l, i) => {
    if (!l.w) return
    for (let k = 0; k <= 48; k++) for (const e of [m.asc, -m.desc]) {
      const a = (l.x + (l.w * k) / 48 - xm) / (r[i] + mid), q = r[i] + dir * e, x = q * Math.sin(a), y = -dir * q * Math.cos(a)
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }
  })
  return { w: x1 - x0, h: y1 - y0, dx: -x0, dy: -y0, arc: { dir, r, mid, xm } }
}

// --- Animations actives ------------------------------------------------------------
type Tier = Level | 'seg'
const DEPTH: Tier[] = ['block', 'line', 'word', 'seg', 'letter']
interface Act { by: Tier; state: (i: number, u: UnitInfo) => UnitState; deco?: TextAnim; p?: number; out?: boolean }
/** Vrai si l'image du texte change avec le temps (karaoké, animation propre au texte). */
export const textMoves = (c: Clip) => (!!c.text?.words?.length && !!c.text.karaoke && c.text.karaoke.mode !== 'none') || !!textLoopById.get(c.animLoop?.id ?? '')
function timed(c: Clip, local: number): { a: TextAnim; p: number; out: boolean }[] {
  const res: { a: TextAnim; p: number; out: boolean }[] = [], i = textAnimById.get(c.animIn?.id ?? ''), o = textAnimById.get(c.animOut?.id ?? '')
  if (i && c.animIn!.dur > 0 && local < c.animIn!.dur) res.push({ a: i, p: clamp(local / c.animIn!.dur, 0, 1), out: false })
  if (o && c.animOut!.dur > 0 && local > c.dur - c.animOut!.dur) res.push({ a: o, p: clamp((c.dur - local) / c.animOut!.dur, 0, 1), out: true })
  return res
}
/**
 * Empreinte de l'instant : deux instants de même empreinte donnent la même image. Vide quand le texte est au
 * repos, ce qui évite de le redessiner à chaque image du film.
 */
export function textPhase(c: Clip, local: number): string {
  const f = Math.round(local * 120), t = timed(c, local), loop = textLoopById.get(c.animLoop?.id ?? ''), k = c.text?.karaoke, w = c.text?.words
  if (t.length || loop) return `${t.map(x => x.a.id).join()}|${loop ? loop.id + c.animLoop!.speed : ''}|${f}`
  if (!k || k.mode === 'none' || !w?.length) return ''
  const near = w.some(x => (local > x.t - 0.02 && local < x.t + 0.35) || Math.abs(local - x.t - x.d - 0.15) < 0.32)
  return near ? `k${f}` : `k-${w.findLastIndex(x => x.t <= local)}`
}
const hash = (i: number, k: number) => { let h = (Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b)) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296 }

// --- Karaoké -------------------------------------------------------------------------
const ranges = new WeakMap<object, { text: string; list: TimedRange[] }>()
function rangesOf(m: Layout, words: NonNullable<TextStyle['words']>, upper: boolean): TimedRange[] {
  const hit = ranges.get(words)
  if (hit?.text === m.text) return hit.list
  const list = timeWords(m.text, words.map(w => ({ ...w, w: upper ? w.w.toLocaleUpperCase() : w.w })))
  ranges.set(words, { text: m.text, list })
  return list
}
const rgbOf = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) || 0)
export const hexA = (hex: string, a: number) => hex.slice(0, 7) + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0')
const mix = (a: string, b: string, t: number) => { const p = rgbOf(a), q = rgbOf(b); return '#' + p.map((v, i) => Math.round(lerp(v, q[i], t)).toString(16).padStart(2, '0')).join('') }
const luma = (h: string) => { const [r, g, b] = rgbOf(h).map(v => (v / 255) ** 2.2); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: string, b: string) => { const x = luma(a) + 0.05, y = luma(b) + 0.05; return x > y ? x / y : y / x }

// --- Dimensions ------------------------------------------------------------------------
/** Marge fixe pour toute la vie du clip : débords de la police, contour, ombre, fond et animations. */
function margins(c: Clip, m: Layout): [number, number] {
  const s = c.text!, st = s.stroke?.width ?? 0, sh = s.shadow, b = s.box?.pad ?? 0, last = m.rows.at(-1)!
  const far = sh ? sh.blur * 1.5 : 0, over = Math.max(0, m.up - m.rows[0].y, last.y + m.down - m.h)
  let x = Math.max(0.35 + st + (sh ? far + Math.abs(sh.x) : 0), b + 0.05), y = Math.max(over + 0.08 + st + (sh ? far + Math.abs(sh.y) : 0), b * 0.6 + 0.6 + 0.05)
  if (s.karaoke && s.karaoke.mode !== 'none' && s.words?.length) { x += 0.3; y += 0.2 }
  const ext = [textAnimById.get(c.animIn?.id ?? '')?.margin, textAnimById.get(c.animOut?.id ?? '')?.margin].filter(e => !!e), loop = textLoopById.get(c.animLoop?.id ?? '')?.margin
  x += Math.max(0, ...ext.map(e => e[0])) + (loop?.[0] ?? 0); y += Math.max(0, ...ext.map(e => e[1])) + (loop?.[1] ?? 0)
  return [x, y]
}
/** Cadre du texte pour les poignées : le bloc et son fond, sans les marges de rendu. */
export function textSize(c: Clip, W: number, H: number): TextImage {
  const s = c.text!, m = layoutOf(c, W, H), g = geometry(s, m), px = pxOf(s, W, H), p = s.box?.pad ?? 0
  return { w: Math.ceil((g.w + 2 * p) * px), h: Math.ceil((g.h + 1.2 * p) * px) }
}
let maxSide = 0
/** Plus grande texture acceptée par la carte graphique (4096 au moins sur tout appareil visé). */
function sideLimit() {
  if (maxSide) return maxSide
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
  maxSide = clamp(gl?.getParameter(gl.MAX_TEXTURE_SIZE) ?? 4096, 2048, 8192)
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return maxSide
}
const even = (v: number) => Math.ceil(v / 2 - 1e-6) * 2

// --- Dessin --------------------------------------------------------------------------------
interface Unit { s: string; x: number; y: number; w: number; /** Souligné : jusqu'à l'unité suivante. */ run: number; line: number; idx: Partial<Record<Tier, number>>; rtl: boolean; ls: number }
interface Case { x: number; w: number; y: number; i: number; n: number; line: number; s: string; num?: UnitInfo['num'] }
interface Look { opacity: number; blur: number; color?: string; ch?: string; glow: number; split: number; bands?: number[]; outline: number; dash: number; bare: number }
let scratch: OffscreenCanvas | undefined

export function paintText(canvas: OffscreenCanvas, c: Clip, W: number, H: number, local: number, k = 1): TextImage {
  const s = c.text!, m = layoutOf(c, W, H), px = pxOf(s, W, H), geo = geometry(s, m), [mx, my] = margins(c, m), side = sideLimit()
  const bw = (geo.w + 2 * mx) * px, bh = (geo.h + 2 * my) * px, kk = Math.min(Math.max(0.05, k), side / (bw + 2), side / (bh + 2), Math.sqrt(16.7e6 / (bw * bh)))
  // Dimensions paires : au centre d'un cadre pair, un texel tombe exactement sur un pixel.
  const cw = (canvas.width = Math.max(2, even(bw * kk))), ch = (canvas.height = Math.max(2, even(bh * kk))), size = { w: cw / kk, h: ch / kk }
  const g = canvas.getContext('2d')!, P = px * kk, ox = cw / 2 - (geo.w / 2) * P + (geo.arc ? 0 : geo.dx * P), oy = ch / 2 - (geo.h / 2) * P
  if (!m.rows.some(r => r.w > 0)) return size
  const arc = geo.arc, FAR = cw * 2 + 4000, X = (x: number) => ox + x * P, rows = m.rows.map(r => ({ ...r, X: X(r.x), Y: arc ? oy + r.y * P : Math.round(oy + r.y * P), W: r.w * P }))
  const tie = (r: { ls: number }) => setFont(g, s, P, r.ls)

  // 1. Ce qui bouge à cet instant.
  const live = timed(c, local), acts: Act[] = live.map(({ a, p, out }) => {
    // Le fond s'ouvre d'abord, le texte suit.
    const pt = s.box && a.box !== 'type' ? clamp((p - 0.16) / 0.84, 0, 1) : p
    return { by: a.by, deco: a.under || a.over ? a : undefined, p: pt, out, state: (_i, u) => a.at(unitProgress(a, pt, u.i, u.n, u.rnd(0)), { ...u, p: pt }) }
  })
  const loop = textLoopById.get(c.animLoop?.id ?? '')
  if (loop) acts.push({ by: loop.by, state: (_i, u) => loop.at(local * c.animLoop!.speed, u) })
  const mode = s.karaoke?.mode ?? 'none', sung = mode !== 'none' && s.words?.length ? rangesOf(m, s.words, s.upper) : [], tint = s.karaoke?.color ?? s.color
  const held = (i: number) => { const r = sung[i], next = sung[i + 1]?.t ?? Infinity; return next - (r.t + r.d) < 0.45 ? next : r.t + r.d + 0.25 }
  if (sung.length) acts.push({
    by: 'seg', state: (i, u) => {
      const r = sung[i]
      if (!r) return {}
      const on = clamp((local - r.t) / 0.08, 0, 1) * clamp((held(i) + 0.08 - local) / 0.08, 0, 1)
      if (mode === 'color') return on ? { color: mix(s.color, tint, on) } : {}
      if (mode === 'box') { const ink = contrast(s.color, tint) < 2.6 ? (luma(tint) > 0.2 ? '#141414' : '#ffffff') : s.color; return on ? { color: mix(s.color, ink, on), bare: ink === s.color ? 0 : on } : {} }
      if (mode === 'pop') { const q = clamp((local - r.t) / 0.16, 0, 1), z = 1 + Math.min(0.12, 0.17 / Math.max(1, u.w)) * on * (1 + 0.5 * Math.sin(q * Math.PI)); return on ? { color: mix(s.color, tint, on), sx: z, sy: z } : {} }
      const q = clamp((local - r.t + 0.04) / 0.18, 0, 1), e = 1 - (1 - q) ** 3
      return local < r.t - 0.04 ? { opacity: 0 } : q < 1 || on ? { opacity: e, y: (1 - e) * 0.16, color: mix(s.color, tint, on) } : {}
    },
  })
  acts.sort((a, b) => DEPTH.indexOf(a.by) - DEPTH.indexOf(b.by))
  const deep = Math.max(arc ? 4 : -1, ...acts.map(a => DEPTH.indexOf(a.by)))

  // 2. Les unités à dessiner : lettres, mots ou lignes selon l'animation la plus fine.
  const segOf = (a: number) => sung.findIndex(r => a >= r.a && a < r.b)
  const units: Unit[] = [], cases: Partial<Record<Tier, Case[]>> = {}
  if (deep >= 0) {
    const src: Run[] = deep === 4 ? glyphsOf(m, s) : deep >= 2 ? (sung.length ? cutWords(m, s, sung) : m.words) : m.rows.map((r, i) => ({ s: r.s, a: r.a, x: r.x, w: r.w, line: i, word: 0 }))
    const box = (list: { x: number; w: number; line: number; s: string }[]): Case[] => list.map((r, i) => ({ x: X(r.x), w: r.w * P, y: rows[r.line].Y, i, n: list.length, line: r.line, s: r.s }))
    cases.letter = deep === 4 ? box(src) : undefined
    cases.word = box(m.words); cases.line = rows.map((r, i) => ({ x: r.X, w: r.W, y: r.Y, i, n: rows.length, line: i, s: r.s }))
    cases.block = [{ x: X(m.x0), w: (m.x1 - m.x0) * P, y: (rows[0].Y + rows.at(-1)!.Y) / 2, i: 0, n: 1, line: 0, s: m.text }]
    if (cases.letter) for (const n of m.text.matchAll(/\d+(?:[\u00a0\u202f.,]\d+)*/g)) {
      const digits = n[0].replace(/\D/g, ''), v = Number(digits)
      let place = digits.length
      if (digits.length <= 12) src.forEach((r, i) => { if (r.a >= n.index && r.a < n.index + n[0].length && /^\d$/.test(r.s)) cases.letter![i].num = { v, place: --place } })
    }
    src.forEach((r, i) => {
      const next = src[i + 1], row = rows[r.line], idx: Unit['idx'] = { letter: i, word: r.word, line: r.line, block: 0 }
      if (sung.length) { const q = segOf(r.a); if (q >= 0) idx.seg = q }
      units.push({ s: r.s, x: X(r.x), y: row.Y, w: r.w * P, run: (next?.line === r.line && next.x > r.x ? (next.x - r.x) : r.w + 0.01) * P, line: r.line, idx, rtl: row.rtl, ls: row.ls })
    })
    if (sung.length) {
      // Étendue de chaque mot chanté, pour son pivot et pour la boîte glissante.
      cases.seg = sung.map((_, i) => ({ x: 0, w: 0, y: 0, i, n: sung.length, line: -1, s: '' }))
      for (const u of units) { const q = u.idx.seg === undefined ? undefined : cases.seg[u.idx.seg]; if (!q) continue; if (q.line < 0) { q.x = u.x; q.w = u.w; q.y = u.y; q.line = u.line } else if (q.line === u.line) { const a = Math.min(q.x, u.x), b = Math.max(q.x + q.w, u.x + u.w); q.x = a; q.w = b - a } }
    }
  }
  const memo = acts.map(() => new Map<number, UnitState>()), midX = X((m.x0 + m.x1) / 2), midY = (rows[0].Y + rows.at(-1)!.Y) / 2
  const stateOf = (n: number, i: number): UnitState => {
    let st = memo[n].get(i)
    if (!st) {
      const b = cases[acts[n].by]![i]
      memo[n].set(i, st = acts[n].state(i, { i: b.i, n: b.n, line: b.line, lines: rows.length, s: b.s, w: b.w / P, dx: (b.x + b.w / 2 - midX) / P, dy: (b.y - midY) / P, rnd: q => hash(i, q), p: 1, num: b.num }))
    }
    return st
  }

  // 3. Fond, puis fond du mot chanté.
  const grow = live.length ? Math.min(...live.map(l => l.p)) : 1, typing = live.find(l => l.a.box === 'type')
  if (s.box) paintBox()
  if (mode === 'box' && sung.length && !arc) paintSung()
  for (const a of acts) if (a.deco?.under) decorate(a, a.deco.under)

  // 4. Les lettres. Avec une ombre, on les compose à part : l'ombre épouse le résultat, animation comprise.
  const apart = !!s.shadow || (!!s.stroke && units.length > 0 && acts.length > 0)
  if (apart) {
    const ink = (scratch ??= new OffscreenCanvas(2, 2))
    ink.width = cw; ink.height = ch
    letters(ink.getContext('2d')!)
    if (s.shadow) { g.save(); g.shadowColor = hexA(s.shadow.color, s.shadow.opacity); g.shadowBlur = s.shadow.blur * P; g.shadowOffsetX = FAR + s.shadow.x * P; g.shadowOffsetY = s.shadow.y * P; g.drawImage(ink, -FAR, 0); g.restore() }
    g.drawImage(ink, 0, 0)
  } else letters(g)
  for (const a of acts) if (a.deco?.over) decorate(a, a.deco.over)
  return size

  function letters(q: Ctx) {
    setFont(q, s, P, 0)
    let paint: string | CanvasGradient = s.color
    if (s.gradient) {
      const a = (s.gradient.angle * Math.PI) / 180, x0 = X(m.x0), x1 = X(m.x1), y0 = rows[0].Y - m.cap * P, y1 = rows.at(-1)!.Y + m.desc * P * 0.6, hw = (x1 - x0) / 2, hh = (y1 - y0) / 2, r = Math.abs(Math.cos(a)) * hw + Math.abs(Math.sin(a)) * hh, X0 = x0 + hw, Y0 = y0 + hh
      const lg = q.createLinearGradient(X0 - Math.cos(a) * r, Y0 - Math.sin(a) * r, X0 + Math.cos(a) * r, Y0 + Math.sin(a) * r)
      lg.addColorStop(0, s.gradient.from); lg.addColorStop(1, s.gradient.to); paint = lg
    }
    const flat = s.gradient ? mix(s.gradient.from, s.gradient.to, 0.5) : s.color
    const under = (x: number, y: number, w: number) => q.fillRect(x, y + P * 0.11, w, Math.max(1, P * (0.045 + weightOf(s) / 16000)))
    if (!units.length) {
      for (const pass of s.stroke ? ['stroke', 'fill'] : ['fill']) for (const r of rows) {
        if (!r.s) continue
        setFont(q, s, P, r.ls); q.direction = r.rtl ? 'rtl' : 'ltr'
        if (pass === 'stroke') { q.strokeStyle = s.stroke!.color; q.lineWidth = s.stroke!.width * P * 2; q.strokeText(r.s, r.X, r.Y) } else { q.fillStyle = paint; q.fillText(r.s, r.X, r.Y); if (s.underline) under(r.X, r.Y, r.W) }
      }
      return
    }
    for (const pass of s.stroke ? ['stroke', 'fill'] : ['fill']) for (const u of units) {
      const look: Look = { opacity: 1, blur: 0, glow: 0, split: 0, outline: 0, dash: 1, bare: 0 }
      q.save()
      setFont(q, s, P, u.ls); q.direction = u.rtl ? 'rtl' : 'ltr'
      if (arc) { const xc = u.x + u.w / 2, at = place(xc, u.line); q.translate(at.x, at.y); q.rotate(at.a); q.translate(-xc, -u.y) }
      let seen = true
      acts.forEach((a, n) => {
        const i = u.idx[a.by]
        if (i === undefined || !seen) return
        const st = stateOf(n, i), b = cases[a.by]![i]
        look.opacity *= st.opacity ?? 1; look.blur += st.blur ?? 0; look.glow = Math.max(look.glow, st.glow ?? 0); look.split += st.split ?? 0
        if (st.color) look.color = st.color
        if (st.ch) look.ch = st.ch
        if (st.bare) look.bare = st.bare
        if (st.bands) look.bands = st.bands
        if (st.outline !== undefined) { look.outline = st.outline; look.dash = st.dash ?? 1 }
        if (look.opacity <= 0.002 || st.sx === 0 || st.sy === 0) { seen = false; return }
        if (st.clip || st.wipe) {
          const B = 1e5, top = st.clip === 't' ? b.y - (m.asc + 0.05) * P : -B, bottom = st.clip === 'b' ? b.y + (m.desc + 0.05) * P : B
          const left = st.wipe && st.wipe[0] > 0 ? b.x + b.w * st.wipe[0] : -B, right = st.wipe && st.wipe[1] < 1 ? b.x - P * 0.1 + (b.w + P * 0.2) * st.wipe[1] : B
          q.beginPath(); q.rect(left, top, Math.max(0, right - left), bottom - top); q.clip()
        }
        const cx = b.x + b.w * (st.ox ?? 0.5), cy = b.y - m.cap * P * (1 - (st.oy ?? 0.5))
        if (st.x || st.y) q.translate((st.x ?? 0) * P, (st.y ?? 0) * P)
        if (st.rot || st.skew || st.sx !== undefined || st.sy !== undefined) { q.translate(cx, cy); if (st.rot) q.rotate((st.rot * Math.PI) / 180); if (st.skew) q.transform(1, 0, Math.tan((st.skew * Math.PI) / 180), 1, 0, 0); q.scale(st.sx ?? 1, st.sy ?? 1); q.translate(-cx, -cy) }
      })
      if (seen) glyph(q, u, look, pass === 'stroke', paint, flat, under)
      q.restore()
    }
  }
  function glyph(q: Ctx, u: Unit, l: Look, stroke: boolean, paint: string | CanvasGradient, flat: string, under: (x: number, y: number, w: number) => void) {
    const put = (how: 'fillText' | 'strokeText') => { if (l.ch !== undefined && l.ch !== u.s) { q.textAlign = 'center'; q[how](l.ch, u.x + u.w / 2, u.y) } else q[how](u.s, u.x, u.y) }
    /** Copie floue : seule l'ombre est visible, l'original est dessiné hors champ. Marche partout, sans `filter`. */
    const ghost = (color: string, sigma: number, alpha: number, how: 'fillText' | 'strokeText') => { q.save(); const t = q.getTransform(); q.setTransform(t.a, t.b, t.c, t.d, t.e - FAR, t.f); q.shadowColor = hexA(color, alpha); q.shadowOffsetX = FAR; q.shadowBlur = sigma * 2; q.globalAlpha = 1; q.fillStyle = q.strokeStyle = color; put(how); q.restore() }
    const blur = l.blur * P, bands = l.bands, face = EMOJI.test(u.s)
    if (bands) {
      const top = u.y - (m.up + 0.1) * P, h = (m.up + m.down + 0.2) * P, n = bands.length
      bands.forEach((d, i) => { q.save(); q.beginPath(); q.rect(u.x - 1e5, i ? top + (h * i) / n : -1e5, 2e5, i === 0 ? top + h / n + 1e5 : i === n - 1 ? 1e5 : h / n); q.clip(); q.translate(d * P, 0); one(); q.restore() })
    } else one()
    function one() {
      if (stroke) {
        q.lineWidth = s.stroke!.width * P * 2; q.strokeStyle = s.stroke!.color
        q.globalAlpha = l.opacity * (1 - l.outline) * (1 - l.bare)
        if (blur > 0.4) ghost(s.stroke!.color, blur, l.opacity, 'strokeText'); else put('strokeText')
        return
      }
      const color = l.color ?? flat
      if (l.glow > 0.01) { ghost(color, P * 0.2, l.glow * l.opacity * 0.75, 'fillText'); ghost(color, P * 0.06, l.glow * l.opacity * 0.6, 'fillText') }
      if (blur > 0.4 && !face) { ghost(color, blur, l.opacity, 'fillText'); return }
      // Sous une lettre à demi transparente, le contour déjà posé ne doit pas transparaître.
      if (s.stroke && l.opacity < 1) { q.save(); q.globalCompositeOperation = 'destination-out'; put('fillText'); q.restore() }
      if (l.split) for (const [d, col] of [[-1, '#ff2a4d'], [1, '#19e0ff']] as const) { q.save(); q.globalAlpha = l.opacity * 0.85 * Math.min(1, l.split / 0.02); q.fillStyle = col; q.translate(d * l.split * P, 0); put('fillText'); q.restore() }
      if (l.outline > 0) {
        q.save(); q.globalAlpha = l.opacity * l.outline; q.strokeStyle = l.color ?? paint; q.lineWidth = Math.max(1, P * 0.022)
        if (l.dash < 1) { const len = P * 5; q.setLineDash([len * l.dash, len]) }
        if (l.dash > 0) put('strokeText')
        q.restore()
      }
      q.globalAlpha = l.opacity * (1 - l.outline); q.fillStyle = l.color ?? paint
      if (q.globalAlpha > 0) put('fillText')
      if (s.underline) { q.globalAlpha = l.opacity * (1 - l.outline); under(u.x, u.y, u.run) }
    }
  }
  /** Point de l'arc sous une abscisse, et l'inclinaison de la lettre. */
  function place(x: number, line: number) {
    const a = ((x - ox) / P - arc!.xm) / (arc!.r[line] + arc!.mid), r = arc!.r[line] * P, cx = ox + geo.dx * P, cy = oy + geo.dy * P
    return { x: cx + r * Math.sin(a), y: cy - arc!.dir * r * Math.cos(a), a: a * arc!.dir }
  }
  function paintBox() {
    const b = s.box!, p = b.pad * P, v = p * 0.6, half = P * 0.5, r = b.radius * P, f = 1 - (1 - clamp(grow / 0.45, 0, 1)) ** 4
    if (grow <= 0) return
    g.save(); g.fillStyle = b.color; g.globalAlpha = b.opacity * (typing ? 1 : clamp(grow / 0.1, 0, 1))
    if (arc) {
      // Bandeau courbe : un arc épais, à bouts ronds si le fond est arrondi.
      const R = arc.r, mids = R.map(x => x + arc.dir * (m.cap / 2)), hi = Math.max(...mids) + 0.5, lo = Math.min(...mids) - 0.5, rm = ((hi + lo) / 2) * P, lw = Math.min((hi - lo + 1.2 * b.pad) * P, rm * 1.96)
      const ang = (Math.max(...m.rows.map((q, i) => (q.w / 2) / (R[i] + arc.mid))) + (b.pad * P) / rm) * f, round = b.radius > 0.05, cut = round ? Math.min(ang, Math.max(0, lw / 2 - p) / rm) : 0, up = arc.dir > 0 ? -Math.PI / 2 : Math.PI / 2
      g.strokeStyle = b.color; g.lineWidth = lw; g.lineCap = round ? 'round' : 'butt'; g.beginPath(); g.arc(ox + geo.dx * P, oy + geo.dy * P, rm, up - ang + cut, up + ang - cut); g.stroke(); g.restore()
      return
    }
    const typed = (i: number): [number, number] => { const n = units.length, done = units.filter((u, j) => u.line === i && typing!.p * n > j); return done.length ? [rows[i].X, Math.max(...done.map(u => u.x + u.w))] : [0, 0] }
    const ends = (x0: number, x1: number): [number, number] => { const w = (x1 - x0) * f; return s.align === 'left' ? [x0, x0 + w] : s.align === 'right' ? [x1 - w, x1] : [(x0 + x1 - w) / 2, (x0 + x1 + w) / 2] }
    const list = rows.map((q, i) => { const [a, z] = q.W ? (typing && b.perLine ? typed(i) : ends(q.X, q.X + q.W)) : [0, 0]; return { a: a - p, z: z + p, c: q.Y - (m.cap * P) / 2 + (s.upper ? 0 : P * 0.035), ok: z > a } })
    g.beginPath()
    if (!b.perLine) {
      const [a, z] = typing ? [X(m.x0), X(m.x1)] : ends(X(m.x0), X(m.x1)), y0 = list[0].c - half - v, y1 = list.at(-1)!.c + half + v
      g.roundRect(a - p, y0, z - a + 2 * p, y1 - y0, Math.min(r, (y1 - y0) / 2, (z - a + 2 * p) / 2))
    } else {
      const touch = s.lineHeight * P < 2 * (half + v) + P * 0.02
      for (let i = 0; i < list.length;) {
        if (!list[i].ok) { i++; continue }
        let j = i + 1
        while (touch && j < list.length && list[j].ok) j++
        const part = list.slice(i, j).map(l => ({ ...l }))
        // Des marches de quelques pixels font sale : les lignes presque égales sont alignées.
        for (let pass = 0; pass < 4; pass++) for (let q = 1; q < part.length; q++) for (const e of ['a', 'z'] as const) if (Math.abs(part[q][e] - part[q - 1][e]) < P * 0.3) part[q][e] = part[q - 1][e] = e === 'a' ? Math.min(part[q].a, part[q - 1].a) : Math.max(part[q].z, part[q - 1].z)
        const edge = (q: number) => (q === 0 ? part[0].c - half - v : q === part.length ? part.at(-1)!.c + half + v : (part[q - 1].c + part[q].c) / 2)
        const pts: [number, number][] = []
        part.forEach((l, q) => pts.push([l.z, edge(q)], [l.z, edge(q + 1)]))
        for (let q = part.length - 1; q >= 0; q--) pts.push([part[q].a, edge(q + 1)], [part[q].a, edge(q)])
        roundPoly(g, pts, Math.min(r, half + v))
        i = j
      }
    }
    g.fill(); g.restore()
  }
  /** Boîte qui glisse d'un mot chanté au suivant. */
  function paintSung() {
    const i = sung.findLastIndex(r => r.t <= local), b = cases.seg![i]
    if (!b || b.line < 0) return
    const on = clamp((held(i) + 0.1 - local) / 0.1, 0, 1), e = 1 - (1 - clamp((local - sung[i].t) / 0.13, 0, 1)) ** 3, q = i > 0 && local - sung[i].t < 0.13 && held(i - 1) >= sung[i].t - 0.01 ? cases.seg![i - 1] : undefined, slide = q && q.line === b.line
    const x = slide ? lerp(q.x, b.x, e) : b.x, w = slide ? lerp(q.w, b.w, e) : b.w, z = slide ? 1 : 0.7 + 0.3 * e, a = on * (slide ? 1 : e), px0 = P * 0.17, hh = P * 0.6
    if (a <= 0) return
    const c0 = b.y - (m.cap * P) / 2 + (s.upper ? 0 : P * 0.035)
    g.save(); g.globalAlpha = a * (live.length ? clamp((grow - 0.2) * 2, 0, 1) : 1); g.fillStyle = tint; g.translate(x + w / 2, c0); g.scale(z, z); g.beginPath(); g.roundRect(-w / 2 - px0, -hh, w + 2 * px0, 2 * hh, (s.box?.radius ?? 0.2) * P * 0.8); g.fill(); g.restore()
  }
  function decorate(a: Act, fn: (d: Deco) => void) {
    g.save()
    if (arc) { g.restore(); return } // les volets et curseurs n'ont pas de sens sur un arc
    const d = a.deco!, th = P * (m.cap / 2), hh = P * 0.58
    tie({ ls: 0 })
    fn({
      g, P, p: a.p!, out: !!a.out, color: s.gradient ? mix(s.gradient.from, s.gradient.to, 0.5) : s.color, accent: accentFor(s),
      lines: rows.map(r => ({ x: r.X, w: r.W, base: r.Y, top: r.Y - th - hh, bottom: r.Y - th + hh })), units: units.map(u => ({ x: u.x, w: u.w, line: u.line })),
      q: (i, n) => unitProgress(d, a.p!, i, n, hash(i, 0)),
    })
    g.restore()
  }
}
/** Couleur du surligneur : lisible derrière le texte. */
function accentFor(s: TextStyle) { const c = s.gradient ? mix(s.gradient.from, s.gradient.to, 0.5) : s.color; return luma(c) > 0.35 ? '#c8431f' : '#ffd23f' }
/** Mots de la ligne, recoupés là où commence un nouveau mot chanté. */
function cutWords(m: Layout, s: TextStyle, sung: TimedRange[]): Run[] {
  const g = ruler(), out: Run[] = []
  for (const w of m.words) {
    const r = m.rows[w.line], cuts = r.rtl || RTL.test(r.s) || JOINED.test(w.s) ? [] : sung.map(q => q.a).filter(a => a > w.a && a < w.a + w.s.length)
    if (!cuts.length) { out.push(w); continue }
    setFont(g, s, REF, r.ls)
    let a = w.a
    for (const b of [...cuts, w.a + w.s.length]) { const str = m.text.slice(a, b), pw = measure(g, str); out.push({ s: str, a, x: r.x + measure(g, r.s.slice(0, b - r.a)) - pw, w: Math.max(0, pw - r.ls), line: w.line, word: w.word }); a = b }
  }
  return out
}
