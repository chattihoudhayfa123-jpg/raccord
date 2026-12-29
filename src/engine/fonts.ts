/**
 * Polices : un catalogue libre livré avec l'appli, chargé à la demande, et les polices de l'utilisateur.
 * Rien n'est téléchargé tant qu'un texte n'utilise pas la police ; seuls les jeux de caractères utiles sont lus.
 */
import type { Project } from '../model.ts'
import { L } from '../i18n.ts'
import { bumpFonts } from './scene.ts'

export type FontCat = 'sans' | 'display' | 'serif' | 'hand' | 'mono' | 'custom'
export const FONT_CATS: { id: FontCat; fr: string; en: string }[] = [
  { id: 'sans', fr: 'Sans empattement', en: 'Sans serif' }, { id: 'display', fr: 'Titrage', en: 'Display' }, { id: 'serif', fr: 'Avec empattements', en: 'Serif' },
  { id: 'hand', fr: 'Manuscrites', en: 'Handwritten' }, { id: 'mono', fr: 'Machine et chasse fixe', en: 'Typewriter and mono' }, { id: 'custom', fr: 'Mes polices', en: 'My fonts' },
]
export interface FontDef {
  /** Nom CSS, celui que porte TextStyle.font. */
  id: string
  name: string
  cat: FontCat
  /** Graisses proposées. */
  weights: number[]
  /** Vraie italique disponible (sinon le navigateur incline les lettres). */
  italic?: boolean
}
type Css = () => Promise<unknown>
interface Source { css: Css | Record<number, Css>; ital?: Css | Record<number, Css> }

export const FONTS: FontDef[] = [
  { id: 'Instrument Sans Variable', name: 'Instrument Sans', cat: 'sans', weights: [400, 500, 600, 700], italic: true },
  { id: 'Inter Variable', name: 'Inter', cat: 'sans', weights: [300, 400, 500, 600, 700, 800, 900], italic: true },
  { id: 'Montserrat Variable', name: 'Montserrat', cat: 'sans', weights: [300, 400, 500, 600, 700, 800, 900], italic: true },
  { id: 'Nunito Variable', name: 'Nunito', cat: 'sans', weights: [300, 400, 600, 700, 800, 900], italic: true },
  { id: 'Space Grotesk Variable', name: 'Space Grotesk', cat: 'sans', weights: [300, 400, 500, 600, 700] },
  { id: 'Oswald Variable', name: 'Oswald', cat: 'sans', weights: [300, 400, 500, 600, 700] },
  { id: 'Anton', name: 'Anton', cat: 'display', weights: [400] },
  { id: 'Bebas Neue', name: 'Bebas Neue', cat: 'display', weights: [400] },
  { id: 'Archivo Black', name: 'Archivo Black', cat: 'display', weights: [400] },
  { id: 'Bangers', name: 'Bangers', cat: 'display', weights: [400] },
  { id: 'Rubik Mono One', name: 'Rubik Mono One', cat: 'display', weights: [400] },
  { id: 'Monoton', name: 'Monoton', cat: 'display', weights: [400] },
  { id: 'Playfair Display Variable', name: 'Playfair Display', cat: 'serif', weights: [400, 500, 600, 700, 800, 900], italic: true },
  { id: 'Fraunces Variable', name: 'Fraunces', cat: 'serif', weights: [300, 400, 500, 600, 700, 800, 900], italic: true },
  { id: 'Abril Fatface', name: 'Abril Fatface', cat: 'serif', weights: [400] },
  { id: 'Permanent Marker', name: 'Permanent Marker', cat: 'hand', weights: [400] },
  { id: 'Caveat Brush', name: 'Caveat Brush', cat: 'hand', weights: [400] },
  { id: 'Dancing Script Variable', name: 'Dancing Script', cat: 'hand', weights: [400, 500, 600, 700] },
  { id: 'Pacifico', name: 'Pacifico', cat: 'hand', weights: [400] },
  { id: 'Lobster', name: 'Lobster', cat: 'hand', weights: [400] },
  { id: 'IBM Plex Mono', name: 'IBM Plex Mono', cat: 'mono', weights: [400, 500, 600, 700], italic: true },
  { id: 'Courier Prime', name: 'Courier Prime', cat: 'mono', weights: [400, 700], italic: true },
  { id: 'Special Elite', name: 'Special Elite', cat: 'mono', weights: [400] },
  { id: 'Press Start 2P', name: 'Press Start 2P', cat: 'mono', weights: [400] },
]
const SOURCES: Record<string, Source> = {
  'Instrument Sans Variable': { css: () => import('@fontsource-variable/instrument-sans/wght.css'), ital: () => import('@fontsource-variable/instrument-sans/wght-italic.css') },
  'Inter Variable': { css: () => import('@fontsource-variable/inter/wght.css'), ital: () => import('@fontsource-variable/inter/wght-italic.css') },
  'Montserrat Variable': { css: () => import('@fontsource-variable/montserrat/wght.css'), ital: () => import('@fontsource-variable/montserrat/wght-italic.css') },
  'Nunito Variable': { css: () => import('@fontsource-variable/nunito/wght.css'), ital: () => import('@fontsource-variable/nunito/wght-italic.css') },
  'Space Grotesk Variable': { css: () => import('@fontsource-variable/space-grotesk/wght.css') },
  'Oswald Variable': { css: () => import('@fontsource-variable/oswald/wght.css') },
  'Anton': { css: () => import('@fontsource/anton/400.css') },
  'Bebas Neue': { css: () => import('@fontsource/bebas-neue/400.css') },
  'Archivo Black': { css: () => import('@fontsource/archivo-black/400.css') },
  'Bangers': { css: () => import('@fontsource/bangers/400.css') },
  'Rubik Mono One': { css: () => import('@fontsource/rubik-mono-one/400.css') },
  'Monoton': { css: () => import('@fontsource/monoton/400.css') },
  'Playfair Display Variable': { css: () => import('@fontsource-variable/playfair-display/wght.css'), ital: () => import('@fontsource-variable/playfair-display/wght-italic.css') },
  'Fraunces Variable': { css: () => import('@fontsource-variable/fraunces/wght.css'), ital: () => import('@fontsource-variable/fraunces/wght-italic.css') },
  'Abril Fatface': { css: () => import('@fontsource/abril-fatface/400.css') },
  'Permanent Marker': { css: () => import('@fontsource/permanent-marker/400.css') },
  'Caveat Brush': { css: () => import('@fontsource/caveat-brush/400.css') },
  'Dancing Script Variable': { css: () => import('@fontsource-variable/dancing-script/wght.css') },
  'Pacifico': { css: () => import('@fontsource/pacifico/400.css') },
  'Lobster': { css: () => import('@fontsource/lobster/400.css') },
  'IBM Plex Mono': {
    css: { 400: () => import('@fontsource/ibm-plex-mono/400.css'), 500: () => import('@fontsource/ibm-plex-mono/500.css'), 600: () => import('@fontsource/ibm-plex-mono/600.css'), 700: () => import('@fontsource/ibm-plex-mono/700.css') },
    ital: { 400: () => import('@fontsource/ibm-plex-mono/400-italic.css'), 700: () => import('@fontsource/ibm-plex-mono/700-italic.css') },
  },
  'Courier Prime': {
    css: { 400: () => import('@fontsource/courier-prime/400.css'), 700: () => import('@fontsource/courier-prime/700.css') },
    ital: { 400: () => import('@fontsource/courier-prime/400-italic.css'), 700: () => import('@fontsource/courier-prime/700-italic.css') },
  },
  'Special Elite': { css: () => import('@fontsource/special-elite/400.css') },
  'Press Start 2P': { css: () => import('@fontsource/press-start-2p/400.css') },
}

const CUSTOM: FontDef[] = []
/** Catalogue complet, polices de l'utilisateur en tête. */
export const allFonts = (): FontDef[] => [...CUSTOM, ...FONTS]
export const fontById = (id: string) => CUSTOM.find(f => f.id === id) ?? FONTS.find(f => f.id === id)

/** Augmente à chaque police prête : les mises en page gardées en mémoire sont refaites. */
export let fontVersion = 0
const watchers = new Set<() => void>()
/** Prévient quand une police vient d'arriver (aperçu à l'arrêt : il faut redessiner). Renvoie la désinscription. */
export function onFonts(fn: () => void) { watchers.add(fn); return () => { watchers.delete(fn) } }
function ready() { fontVersion++; bumpFonts(); for (const f of watchers) f() }

const nearest = (list: number[], w: number) => list.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a))
const pick = (s: Css | Record<number, Css>, w: number): Css => (typeof s === 'function' ? s : s[nearest(Object.keys(s).map(Number), w)])
/** Lettres de base et accents : assez pour lire les jeux latin et latin étendu. */
const SAMPLE = 'Aaéœßłšž0€'
export interface FontUse { weight?: number; italic?: boolean; text?: string }
const pending = new Map<string, Promise<void>>()
/** Jeux de caractères demandés : évite de recharger pour chaque lettre tapée. */
const blocks = (t: string) => [...new Set([...t].map(c => { const n = c.codePointAt(0)!; return n < 0x250 ? 'l' : String(n >> 7) }))].sort().join('.')

/** Charge une police et attend qu'elle soit utilisable. Une police inconnue ne bloque rien : la police de secours sert. */
export function loadFont(id: string, use: FontUse = {}): Promise<void> {
  const weight = use.weight ?? 0, text = SAMPLE + (use.text ?? ''), key = `${id}|${weight}|${use.italic ? 1 : 0}|${blocks(text)}`
  const hit = pending.get(key)
  if (hit) return hit
  const run = (async () => {
    const def = fontById(id), src = SOURCES[id]
    if (!def) return
    const w = weight || nearest(def.weights, 400)
    if (src) await Promise.all([pick(src.css, w)(), use.italic && src.ital ? pick(src.ital, w)() : 0])
    const got = await document.fonts.load(`${use.italic ? 'italic ' : ''}${w} 48px "${id}"`, text)
    if (!got.length) throw new Error(L(`La police ${def.name} n’a pas pu être chargée.`, `The font ${def.name} could not be loaded.`))
    ready()
  })()
  pending.set(key, run)
  run.catch(() => pending.delete(key))
  return run
}
const quiet = (p: Promise<void>) => p.catch(() => {})
/** Toutes les polices d'un projet, avec leurs graisses et leurs caractères. À attendre avant un export. */
export async function loadFontsOf(p: Pick<Project, 'clips'>): Promise<void> {
  const todo = [quiet(loadFont('Instrument Sans Variable', { weight: 600 }))]
  for (const c of p.clips) if (c.text) todo.push(quiet(loadFont(c.text.font, { weight: c.text.weight, italic: c.text.italic, text: c.text.text + c.text.text.toLocaleUpperCase() })))
  await Promise.all(todo)
}
/** Appelé par le rendu : lance le chargement si le texte affiché n'a pas encore sa police. */
export function wantFont(id: string, use: FontUse) { if (typeof document !== 'undefined') void quiet(loadFont(id, use)) }

export class FontError extends Error {}
/** Ajoute une police de l'utilisateur (TTF, OTF, WOFF ou WOFF2). Renvoie sa fiche ; `id` est à mettre dans TextStyle.font. */
export async function addCustomFont(name: string, buffer: ArrayBuffer): Promise<FontDef> {
  const head = buffer.byteLength > 12 ? new DataView(buffer).getUint32(0) : 0
  // 0x00010000 et « true » : TrueType. OTTO : OpenType. wOFF et wOF2 : formats du web.
  if (![0x00010000, 0x74727565, 0x4f54544f, 0x774f4646, 0x774f4632].includes(head)) throw new FontError(L('Ce fichier n’est pas une police lisible. Formats acceptés : TTF, OTF, WOFF, WOFF2.', 'This file is not a readable font. Accepted formats: TTF, OTF, WOFF, WOFF2.'))
  const base = name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/["\\;{}]/g, '').trim() || L('Police importée', 'Imported font')
  // Jamais le même nom qu'une police livrée : elle serait remplacée en silence.
  const id = FONTS.some(f => f.id === base) ? `${base} (perso)` : base
  const face = new FontFace(id, buffer, { weight: '100 900' })
  try { await face.load() } catch { throw new FontError(L('Cette police est abîmée ou protégée, le navigateur la refuse.', 'This font is damaged or protected, the browser refuses it.')) }
  const old = CUSTOM.findIndex(f => f.id === id)
  if (old >= 0) { for (const f of [...document.fonts]) if (f.family.replace(/"/g, '') === id) document.fonts.delete(f); CUSTOM.splice(old, 1) }
  document.fonts.add(face)
  const def: FontDef = { id, name: base, cat: 'custom', weights: [400, 700] }
  CUSTOM.unshift(def)
  for (const k of [...pending.keys()]) if (k.startsWith(id + '|')) pending.delete(k)
  ready()
  return def
}
