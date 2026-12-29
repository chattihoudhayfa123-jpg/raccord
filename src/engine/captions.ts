/**
 * Sous-titres : lecture et écriture SRT, VTT et ASS, découpe de mots horodatés, retouches d'ensemble.
 * Fonctions pures, sans navigateur. Temps en secondes.
 */
import { type Clip, type TextStyle, TEXT_DEFAULT, end, makeClip } from '../model.ts'

export interface Word { t: number; d: number; w: string }
export interface Cue { t: number; d: number; text: string; words?: Word[] }

const round = (t: number) => Math.round(t * 1000) / 1000
const NARROW = /[\u200b\u200e\u200f\u202a-\u202e\u2060\ufeff]/g
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

// --- Lecture ---------------------------------------------------------------
/** Octets vers texte : UTF-8, UTF-16 avec marque, sinon Windows-1252 (vieux fichiers français). */
export function decodeText(b: ArrayBuffer | Uint8Array): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b)
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u)
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u) } catch { return new TextDecoder('windows-1252').decode(u) }
}
const linesOf = (s: string) => s.replace(/^\ufeff/, '').replace(/\r\n?|\u2028/g, '\n').split('\n')
/** 1:02:03,456 ; 02:03.4 ; 3,5 ; chiffres pleine chasse exclus. Renvoie NaN si illisible. */
export function parseTime(s: string): number {
  const m = /^\s*(-)?(?:(?:(\d+)\s*:\s*)?(\d+)\s*:\s*)?(\d+)(?:\s*[.,:]\s*(\d{1,6}))?\s*$/.exec(s)
  if (!m) return NaN
  const v = +(m[2] ?? 0) * 3600 + +(m[3] ?? 0) * 60 + +m[4] + (m[5] ? +`0.${m[5]}` : 0)
  return m[1] ? -v : v
}
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', lrm: '', rlm: '' }
const unescape = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, d?: string, h?: string, n?: string) => {
  if (n) return ENT[n.toLowerCase()] ?? all
  const c = parseInt(d ?? h!, d ? 10 : 16)
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''
})
/** Retire les balises de mise en forme, garde le texte. « 3 < 5 » n'est pas une balise. */
const clean = (s: string) => unescape(s.replace(/\{\\[^}]*\}/g, '').replace(/<\/?[a-z][^<>\n]*>|<\d[\d:.,]*>/gi, '')).replace(NARROW, '').replace(/[ \t]+/g, ' ').split('\n').map(l => l.trim()).filter(Boolean).join('\n')

const ARROW = /^\s*(-?[\d:.,\s]*\d)\s*-{1,2}\s*>\s*(-?\d[\d:.,]*(?:\s*[.,:]\s*\d+)?)/
/** Remet dans l'ordre, donne une durée à chacun et supprime les chevauchements. */
export function tidyCues(list: Cue[]): Cue[] {
  const all = list.filter(c => Number.isFinite(c.t) && c.text.trim()).map(c => ({ ...c, t: Math.max(0, c.t) })).sort((a, b) => a.t - b.t), out: Cue[] = []
  for (const c of all) {
    const p = out.at(-1)
    // Deux textes au même instant (deux personnes, deux langues) : un seul sous-titre.
    if (p && c.t - p.t < 0.02) { if (p.text !== c.text) p.text += '\n' + c.text; p.d = Math.max(p.d, c.d || 0); if (c.words && p.words) p.words = [...p.words, ...c.words].sort((a, b) => a.t - b.t); else delete p.words; continue }
    out.push(c)
  }
  out.forEach((c, i) => {
    const next = out[i + 1]?.t ?? Infinity
    if (!(c.d > 0.02)) c.d = Math.min(Math.max(1, c.text.length / 15), 6)
    c.t = round(c.t); c.d = round(Math.min(c.d, next - c.t))
  })
  return out
}
export function parseSrt(src: string): Cue[] {
  const L = linesOf(src), out: Cue[] = []
  let cur: { t: number; d: number; body: string[] } | null = null
  const flush = () => { if (cur) out.push({ t: cur.t, d: cur.d, text: clean(cur.body.join('\n')) }); cur = null }
  for (let i = 0; i < L.length; i++) {
    const m = ARROW.exec(L[i])
    if (m) {
      const a = parseTime(m[1]), b = parseTime(m[2])
      if (Number.isFinite(a) && Number.isFinite(b)) { flush(); cur = { t: a, d: b - a, body: [] }; continue }
    }
    // Un numéro seul juste avant une ligne de temps est le numéro du suivant, pas du texte.
    if (/^\s*\d+\s*$/.test(L[i]) && ARROW.test(L[i + 1] ?? '')) continue
    cur?.body.push(L[i])
  }
  flush()
  return tidyCues(out)
}
/** Mots horodatés à l'intérieur d'un sous-titre : <00:01.200>mot. */
function vttWords(body: string, t: number, stop: number): Word[] | undefined {
  if (!/<\d[\d:.]*>/.test(body)) return
  const marks: { t: number; s: string }[] = []
  let at = t, last = 0
  for (const m of body.matchAll(/<(\d[\d:.]*)>/g)) { marks.push({ t: at, s: body.slice(last, m.index) }); at = parseTime(m[1]); last = m.index + m[0].length }
  marks.push({ t: at, s: body.slice(last) })
  const words = marks.map((k, i) => ({ t: round(k.t), d: round(Math.max(0.02, (marks[i + 1]?.t ?? stop) - k.t)), w: clean(k.s).replace(/\s+/g, ' ').trim() })).filter(w => w.w && Number.isFinite(w.t))
  return words.length > 1 ? words : undefined
}
export function parseVtt(src: string): Cue[] {
  const out: Cue[] = []
  for (const block of linesOf(src).join('\n').split(/\n[ \t]*\n+/)) {
    const L = block.split('\n'), i = L.findIndex(l => ARROW.test(l))
    if (i < 0 || /^(NOTE|STYLE|REGION)\b/.test(L[0])) continue
    const m = ARROW.exec(L[i])!, a = parseTime(m[1]), b = parseTime(m[2]), body = L.slice(i + 1).join('\n'), text = clean(body)
    if (Number.isFinite(a) && Number.isFinite(b)) { const words = vttWords(body, a, b); out.push({ t: a, d: b - a, text, ...(words ? { words } : {}) }) }
  }
  return tidyCues(out)
}
export function parseAss(src: string): Cue[] {
  const out: Cue[] = []
  let cols = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'], events = false
  for (const l of linesOf(src)) {
    if (/^\s*\[/.test(l)) { events = /\[events\]/i.test(l); continue }
    if (!events) continue
    const f = /^\s*Format\s*:(.*)/i.exec(l)
    if (f) { cols = f[1].split(',').map(x => x.trim().toLowerCase()); continue }
    const m = /^\s*Dialogue\s*:(.*)/i.exec(l)
    if (!m) continue
    // Le texte est toujours la dernière colonne : ses virgules lui appartiennent.
    const v = m[1].split(','), n = cols.length - 1, get = (k: string) => (v[cols.indexOf(k)] ?? '').trim()
    const raw = v.slice(n).join(','), a = parseTime(get('start')), b = parseTime(get('end'))
    if (!Number.isFinite(a) || !Number.isFinite(b) || /\\p[1-9]/.test(raw)) continue // \p : dessin vectoriel
    const br = (s: string) => s.replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ')
    const c: Cue = { t: a, d: b - a, text: clean(br(raw)) }
    if (/\\k[fo]?\d+/i.test(raw)) {
      const words: Word[] = []
      let t = a
      for (const k of raw.matchAll(/\{[^}]*\\k[fo]?(\d+)[^}]*\}([^{]*)/gi)) {
        const d = +k[1] / 100, s = br(k[2]), prev = words.at(-1)
        // Une syllabe sans espace continue le mot précédent.
        if (s.trim() && prev && !/\s$/.test(prev.w) && !/^\s/.test(s)) { prev.w += s; prev.d = round(t + d - prev.t) } else if (s.trim()) words.push({ t: round(t), d: round(d), w: s })
        t += d
      }
      for (const w of words) w.w = w.w.trim()
      if (words.length > 1) c.words = words
    }
    out.push(c)
  }
  return tidyCues(out)
}
export type CaptionFormat = 'srt' | 'vtt' | 'ass'
export function sniff(src: string): CaptionFormat | null {
  const s = src.replace(/^\ufeff/, '').trimStart()
  if (/^WEBVTT/.test(s)) return 'vtt'
  if (/^\[Script Info\]|^\s*Dialogue\s*:/im.test(s)) return 'ass'
  return linesOf(s).some(l => ARROW.test(l)) ? 'srt' : null
}
/** Lit un fichier de sous-titres, quel que soit son format réel. Liste vide si rien n'est reconnu. */
export function parseCaptions(src: string | ArrayBuffer | Uint8Array): Cue[] {
  const s = typeof src === 'string' ? src : decodeText(src), f = sniff(s)
  return f === 'vtt' ? parseVtt(s) : f === 'ass' ? parseAss(s) : f === 'srt' ? parseSrt(s) : []
}

// --- Écriture --------------------------------------------------------------
function stamp(t: number, sep: string, digits = 3, hours = 2) {
  const u = 10 ** digits, n = Math.max(0, Math.round(t * u)), s = Math.floor(n / u), p = (v: number, k = 2) => String(v).padStart(k, '0')
  return `${p(Math.floor(s / 3600), hours)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}${sep}${p(n % u, digits)}`
}
/** Une ligne vide couperait le sous-titre en deux chez la plupart des lecteurs. */
const solid = (s: string) => s.replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean).join('\n')
export const toSrt = (cues: Cue[]) => cues.filter(c => solid(c.text)).map((c, i) => `${i + 1}\n${stamp(c.t, ',')} --> ${stamp(c.t + c.d, ',')}\n${solid(c.text)}\n`).join('\n')
export const toVtt = (cues: Cue[]) => 'WEBVTT\n\n' + cues.filter(c => solid(c.text)).map(c => `${stamp(c.t, '.')} --> ${stamp(c.t + c.d, '.')}\n${solid(c.text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\n`).join('\n')
export function toAss(cues: Cue[], o: { w?: number; h?: number; font?: string; size?: number } = {}) {
  const w = o.w ?? 1920, h = o.h ?? 1080, size = o.size ?? Math.round(Math.min(h, w * 1.2) * 0.052)
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,${(o.font ?? 'Arial').replace(/,/g, ' ')},${size},&H00FFFFFF,&H0000FFFF,&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(1, Math.round(size / 18))},0,2,${Math.round(w * 0.06)},${Math.round(w * 0.06)},${Math.round(h * 0.07)},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`
    + cues.filter(c => solid(c.text)).map(c => `Dialogue: 0,${stamp(c.t, '.', 2, 1)},${stamp(c.t + c.d, '.', 2, 1)},Default,,0,0,0,,${solid(c.text).replace(/[{}]/g, b => (b === '{' ? '(' : ')')).replace(/\n/g, '\\N')}\n`).join('')
}
export const writeCaptions = (cues: Cue[], f: CaptionFormat, o?: Parameters<typeof toAss>[1]) => (f === 'vtt' ? toVtt(cues) : f === 'ass' ? toAss(cues, o) : toSrt(cues))

// --- Mots et texte -----------------------------------------------------------
/** Mots séparés par des espaces ; une ponctuation isolée (« ? », « : », guillemets) reste avec son mot. */
export function tokens(text: string): { a: number; b: number; s: string }[] {
  const out: { a: number; b: number; s: string }[] = []
  let open = false
  for (const m of text.matchAll(/\S+/gu)) {
    const a = m.index, b = a + m[0].length, p = out.at(-1), bare = !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(m[0]), opening = bare && /^[«“"‘([{¿¡—–-]+$/.test(m[0])
    if (p && ((bare && !opening) || open) && !text.slice(p.b, a).includes('\n')) { p.b = b; p.s = text.slice(p.a, b) } else out.push({ a, b, s: m[0] })
    open = opening
  }
  return out
}
const bareWord = (s: string) => s.toLocaleLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '') || s
export interface TimedRange { a: number; b: number; t: number; d: number }
/**
 * Où se trouve chaque mot horodaté dans le texte affiché. Tant que le texte n'a pas été retouché, la
 * correspondance est exacte, même sans espaces entre les mots. Sinon on aligne les mots reconnus et on
 * répartit les autres dans les trous.
 */
export function timeWords(text: string, words: Word[]): TimedRange[] {
  const list = words.filter(w => w.w.trim())
  if (!list.length) return []
  const strip = (s: string) => s.replace(/\s/gu, '')
  if (strip(text) === list.map(w => strip(w.w)).join('')) {
    let i = 0
    return list.map(w => {
      while (/\s/u.test(text[i])) i++
      const a = i
      for (let n = strip(w.w).length; n > 0; i++) if (!/\s/u.test(text[i])) n--
      return { a, b: i, t: w.t, d: w.d }
    })
  }
  const T = tokens(text), n = T.length, m = list.length, A = T.map(t => bareWord(t.s)), B = list.map(w => bareWord(w.w))
  // Plus longue suite commune.
  const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = A[i] === B[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
  const pair = new Int32Array(n).fill(-1)
  for (let i = 0, j = 0; i < n && j < m;) if (A[i] === B[j]) pair[i++] = j++; else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++
  const out: TimedRange[] = []
  for (let i = 0; i < n;) {
    if (pair[i] >= 0) { const w = list[pair[i]]; out.push({ a: T[i].a, b: T[i].b, t: w.t, d: w.d }); i++; continue }
    let k = i
    while (k < n && pair[k] < 0) k++
    // Temps libre entre les deux mots reconnus qui encadrent le trou.
    const p = i > 0 ? pair[i - 1] : -1, q = k < n ? pair[k] : m
    const from = q - p > 1 ? list[p + 1].t : p >= 0 ? list[p].t + list[p].d / 2 : list[0].t
    const to = q - p > 1 ? list[q - 1].t + list[q - 1].d : q < m ? list[q].t : list[m - 1].t + list[m - 1].d
    if (q - p <= 1 && p >= 0) out.at(-1)!.d = Math.max(0.02, from - out.at(-1)!.t)
    const size = T.slice(i, k).map(t => t.s.length), sum = size.reduce((a, b) => a + b, 0), span = Math.max(0.02 * (k - i), to - from)
    let t = from
    for (let j = i; j < k; j++) { const d = (span * size[j - i]) / sum; out.push({ a: T[j].a, b: T[j].b, t, d }); t += d }
    i = k
  }
  return out
}
/** Mots horodatés d'un texte corrigé à la main, à partir des anciens. */
export const refitWords = (text: string, words: Word[]): Word[] => timeWords(text, words).map(r => ({ t: round(r.t), d: round(r.d), w: text.slice(r.a, r.b).replace(/\s+/g, ' ') }))

// --- Découpe -----------------------------------------------------------------
export interface CaptionOptions {
  /** Caractères par ligne et lignes par sous-titre. */
  maxChars?: number; maxLines?: number
  /** Durées en secondes. */
  minDur?: number; maxDur?: number
  /** Silence qui force un nouveau sous-titre. */
  pause?: number
  /** Nombre de mots au plus (vidéos verticales). */
  maxWords?: number
}
export const LINES: Required<CaptionOptions> = { maxChars: 42, maxLines: 2, minDur: 1, maxDur: 6, pause: 0.7, maxWords: 99 }
/** Deux ou trois mots à la fois, au centre de l'image. */
export const SHORT: Required<CaptionOptions> = { maxChars: 16, maxLines: 1, minDur: 0.35, maxDur: 1.8, pause: 0.35, maxWords: 3 }
/** Mots qu'on ne laisse pas en fin de ligne : ils appartiennent à la suite. */
const LINK = new Set('le la les l un une des du de d à au aux en et ou où que qui qu ce cet cette ces mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs dans sur sous pour par avec sans chez vers je j tu il elle on nous vous ils elles ne n se s me m te t si très plus the a an of to in on at for with by from and or but is are was were be i you he she we they it my your his her our their this that these those not very'.split(' '))
const STRONG = /[.?!…。？！]["»”’)\]]*$/, WEAK = /[,;:、，；：]["»”’)\]]*$/
const links = (w: string) => LINK.has(w.toLocaleLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/^.*['’]/, '')) || /['’]$/.test(w)
/** Pas d'espace entre deux mots chinois, japonais, thaïs… (le test de code évite la regex dans le cas courant). */
const glue = (a: string, b: string) => (b.charCodeAt(0) >= 0xe00 && CJK.test(a.at(-1) ?? '') && CJK.test(b[0] ?? '') ? '' : ' ')
const join = (w: string[]) => w.reduce((s, x) => (s ? s + glue(s, x) + x : x), '')

/** Répartit des mots en lignes équilibrées. Renvoie null si cela ne tient pas. */
function breakLines(w: string[], max: number, lines: number): { cost: number; text: string } | null {
  const one = join(w)
  if (one.length <= max) return { cost: 0, text: one }
  if (lines < 2) return null
  let hit: { cost: number; text: string } | null = null
  let a = ''
  for (let i = 1; i < w.length; i++) {
    a = i > 1 ? a + glue(a, w[i - 1]) + w[i - 1] : w[0]
    if (a.length > max) break
    // Inutile d'essayer si la suite ne peut pas tenir.
    if (one.length - a.length - 1 > max * (lines - 1) + lines) continue
    const rest = breakLines(w.slice(i), max, lines - 1)
    if (!rest) continue
    const b = rest.text.split('\n')[0]
    const cost = rest.cost + 1 + (Math.abs(a.length - b.length) / max) * 1.4 + (STRONG.test(w[i - 1]) || WEAK.test(w[i - 1]) ? -0.5 : 0) + (links(w[i - 1]) ? 0.8 : 0)
    if (!hit || cost < hit.cost) hit = { cost, text: `${a}\n${rest.text}` }
  }
  return hit
}
/** Recompose un texte sur des lignes lisibles (pour l'export en fichier). */
export function wrapCaption(text: string, max = 42, lines = 2): string {
  if (text.split('\n').every(l => l.length <= max)) return text
  const w = text.split(/\s+/).filter(Boolean)
  for (let n = lines; n <= 8; n++) { const r = breakLines(w, max, n); if (r) return r.text }
  return text
}
/** Nettoie la sortie d'une reconnaissance vocale : morceaux de mots recollés, ponctuation rattachée, temps croissants. */
export function cleanWords(words: Word[]): Word[] {
  const out: Word[] = [], spaced = words.some(w => /^\s/.test(w.w))
  for (const x of [...words].sort((a, b) => a.t - b.t)) {
    const w = x.w.replace(NARROW, '').trim(), p = out.at(-1)
    if (!w || !Number.isFinite(x.t)) continue
    const punct = !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(w) && !/^[«“‘([{¿¡—–-]/.test(w)
    const follows = p && (punct || (spaced && !/^\s/.test(x.w) && !CJK.test(w[0])) || /['’]$/.test(p.w))
    // La ponctuation double garde son espace française, insécable.
    if (follows) { p.w += (punct && /^[?!:;»]/.test(w) && (!spaced || /^\s/.test(x.w)) ? '\u00a0' : '') + w; p.d = Math.max(p.d, x.t + (x.d || 0) - p.t) } else out.push({ t: Math.max(0, x.t), d: Math.max(0, x.d || 0), w })
  }
  out.forEach((w, i) => { const next = out[i + 1]?.t ?? Infinity; if (w.d < 0.04) w.d = Math.min(0.3, next - w.t); w.d = Math.max(0.02, Math.min(w.d, next - w.t)); w.t = round(w.t); w.d = round(w.d) })
  return out
}
/** Découpe des mots horodatés en sous-titres faciles à lire. */
export function toCaptions(words: Word[], options: CaptionOptions = {}): Cue[] {
  const o = { ...LINES, ...options }, W = cleanWords(words), n = W.length
  if (!n) return []
  const short = o.maxLines === 1 && o.maxWords <= 6, room = o.maxChars * o.maxLines
  // Programmation dynamique : cost[i] = meilleur découpage des mots à partir de i.
  const cost = new Float64Array(n + 1).fill(Infinity), cut = new Int32Array(n + 1), text: string[] = new Array(n + 1).fill('')
  cost[n] = 0
  for (let i = n - 1; i >= 0; i--) {
    const list: string[] = []
    for (let j = i; j < n && j - i < o.maxWords; j++) {
      if (j > i && W[j].t - (W[j - 1].t + W[j - 1].d) >= o.pause) break
      const dur = W[j].t + W[j].d - W[i].t
      if (j > i && dur > o.maxDur) break
      list.push(W[j].w)
      const b = breakLines(list, o.maxChars, o.maxLines)
      if (!b && j > i) break
      const last = W[j].w, stop = j + 1 < n ? W[j + 1].t : Infinity, gap = stop - (W[j].t + W[j].d), full = b?.text ?? last
      let c = 1 + (b?.cost ?? 0) * 0.3
      c += STRONG.test(last) || j + 1 === n || gap >= o.pause ? 0 : WEAK.test(last) ? 0.35 : gap > 0.25 ? 0.5 : 1.3
      if (links(last) && !STRONG.test(last) && j + 1 < n) c += 1
      // Une phrase finie au milieu d'un sous-titre : à éviter, sauf si elle est très courte.
      for (let k = i; k < j; k++) if (STRONG.test(W[k].w)) c += short ? 1.5 : join(list.slice(0, k - i + 1)).length < 14 ? 0.4 : 1.1
      const shown = Math.min(stop, Math.max(W[j].t + W[j].d, W[i].t + o.minDur)) - W[i].t
      if (shown < o.minDur) c += (1 - shown / o.minDur) * 2.5
      if (!short) { const fill = full.length / room; if (fill < 0.35) c += (0.35 - fill) * 2; const cps = full.length / Math.max(0.2, shown); if (cps > 20) c += Math.min(1, (cps - 20) / 15) }
      if (c + cost[j + 1] < cost[i]) { cost[i] = c + cost[j + 1]; cut[i] = j + 1; text[i] = full }
    }
  }
  const out: Cue[] = []
  for (let i = 0; i < n; i = cut[i]) { const w = W.slice(i, cut[i]), z = w.at(-1)!; out.push({ t: w[0].t, d: round(z.t + z.d - w[0].t), text: text[i], words: w }) }
  // Fin : on laisse le temps de lire, et on évite les clignotements entre deux sous-titres proches.
  out.forEach((c, i) => {
    const next = out[i + 1]?.t ?? Infinity, stop = c.t + c.d, want = Math.max(stop + (short ? 0.05 : 0.25), c.t + o.minDur, short ? 0 : c.t + c.text.length / 20)
    c.d = round((next - want < 0.25 ? (Number.isFinite(next) ? next : want) : want) - c.t)
  })
  return out
}

// --- Vers et depuis la timeline ------------------------------------------------
/** Réglages de découpe conseillés pour ce format d'image. */
export const optionsFor = (p: { w: number; h: number }, short = p.h > p.w): Required<CaptionOptions> => (short ? SHORT : p.h > p.w ? { ...LINES, maxChars: 26 } : LINES)
export function fromClips(clips: Clip[], all = false): Cue[] {
  return clips.filter(c => c.kind === 'text' && c.text?.text.trim() && !c.off && (all || c.caption)).sort((a, b) => a.start - b.start)
    .map(c => ({ t: round(c.start), d: round(c.dur), text: c.text!.text, ...(c.text!.words?.length ? { words: c.text!.words.map(w => ({ ...w, t: round(w.t + c.start) })) } : {}) }))
}
export function toClips(cues: Cue[], o: { style?: Partial<TextStyle>; clip?: Partial<Clip>; at?: number } = {}): Clip[] {
  const at = o.at ?? 0
  return cues.filter(c => c.text.trim()).map(c => makeClip('text', {
    y: 0.38, ...o.clip, name: c.text.replace(/\s+/g, ' ').slice(0, 40), start: round(c.t + at), dur: Math.max(0.04, round(c.d)), caption: true,
    text: { ...TEXT_DEFAULT, size: 5.2, ...o.style, text: c.text, words: c.words?.map(w => ({ ...w, t: round(w.t - c.t) })) },
  }))
}
/** Décale tout. Ce qui passerait avant zéro est raccourci, ou retiré s'il n'en reste rien. */
export function shiftCues(cues: Cue[], d: number): Cue[] {
  return cues.flatMap(c => {
    const t = c.t + d, cutoff = Math.max(0, -t)
    if (c.d - cutoff < 0.05) return []
    return [{ ...c, t: round(Math.max(0, t)), d: round(c.d - cutoff), ...(c.words ? { words: c.words.map(w => ({ ...w, t: round(Math.max(0, w.t + d)) })) } : {}) }]
  })
}
/** Même décalage, sur les clips de sous-titres. Les mots sont relatifs au début du clip. */
export function shiftClips(clips: Clip[], d: number): Clip[] {
  return clips.flatMap(c => {
    if (!c.caption) return [c]
    const cutoff = Math.max(0, -(c.start + d))
    if (c.dur - cutoff < 0.05) return []
    return [{ ...c, start: round(Math.max(0, c.start + d)), dur: round(c.dur - cutoff), text: cutoff && c.text?.words ? { ...c.text, words: c.text.words.filter(w => w.t + w.d > cutoff).map(w => ({ ...w, t: round(Math.max(0, w.t - cutoff)) })) } : c.text }]
  })
}
export interface FindOptions { case?: boolean; word?: boolean }
/** Expression de recherche ; une espace trouve aussi un retour à la ligne ou une espace insécable. */
export function finder(find: string, o: FindOptions = {}): RegExp | null {
  if (!find.trim()) return null
  const s = find.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/['’]/g, "['’]")
  return new RegExp(o.word ? `(?<![\\p{L}\\p{N}])${s}(?![\\p{L}\\p{N}])` : s, o.case ? 'gu' : 'giu')
}
const swap = (text: string, re: RegExp, by: string) => { let n = 0; const s = text.replace(re, () => { n++; return by }); return { s, n } }
/** Cherche et remplace dans tous les sous-titres ; les mots horodatés suivent. */
export function replaceInCues(cues: Cue[], find: string, by: string, o: FindOptions = {}): { cues: Cue[]; count: number } {
  const re = finder(find, o)
  let count = 0
  if (!re) return { cues, count }
  return { cues: cues.map(c => { const r = swap(c.text, re, by); if (!r.n) return c; count += r.n; return { ...c, text: r.s, ...(c.words ? { words: refitWords(r.s, c.words) } : {}) } }).filter(c => c.text.trim()), count }
}
export function replaceInClips(clips: Clip[], find: string, by: string, o: FindOptions & { all?: boolean } = {}): { clips: Clip[]; count: number } {
  const re = finder(find, o)
  let count = 0
  if (!re) return { clips, count }
  return { clips: clips.map(c => { if (!c.text || !(c.caption || o.all)) return c; const r = swap(c.text.text, re, by); if (!r.n) return c; count += r.n; return { ...c, text: { ...c.text, text: r.s, ...(c.text.words?.length ? { words: refitWords(r.s, c.text.words) } : {}) } } }), count }
}
/** Durée couverte par une liste de clips de sous-titres. */
export const captionsEnd = (clips: Clip[]) => clips.reduce((m, c) => (c.caption ? Math.max(m, end(c)) : m), 0)
