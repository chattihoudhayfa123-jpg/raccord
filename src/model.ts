/**
 * Le projet : un objet JSON pur, seule source de vérité de l'aperçu et de l'export.
 * Temps en secondes. Positions en fraction du cadre (0,0 = centre). Couleurs en #rrggbb.
 */
export type Ease = 'linear' | 'in' | 'out' | 'inout' | 'hold' | 'back' | 'bounce'
export interface Key { t: number; v: number; e?: Ease }
/** Valeur fixe, ou suite d'images clés (t = secondes depuis le début du clip). */
export type Anim = number | Key[]

export type ClipKind = 'video' | 'audio' | 'image' | 'text' | 'shape' | 'adjust'
export type AssetKind = 'video' | 'audio' | 'image'
export type Blend = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'add' | 'difference' | 'softlight' | 'hardlight' | 'exclusion' | 'dodge' | 'burn'

export interface Asset {
  id: string; kind: AssetKind; name: string; mime: string; size: number
  duration: number; width: number; height: number; fps: number
  hasAudio: boolean; addedAt: number
  /** Fichier fourni par l'appli (son, sticker) : adresse relative. */
  url?: string
}

export const COLOR_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'saturation', 'vibrance', 'hue', 'fade', 'sharpen', 'clarity', 'vignette', 'grain'] as const
export type ColorKey = (typeof COLOR_KEYS)[number]
/** Chaque réglage va de -100 à 100 (0 = neutre) ; fade, sharpen, clarity et grain de 0 à 100. */
export type ColorAdjust = Partial<Record<ColorKey, number>>

export interface FxRef { id: string; uid: string; amount: Anim; params?: Record<string, number | string>; off?: boolean }
export interface Mask { type: 'none' | 'rect' | 'ellipse' | 'linear' | 'mirror' | 'heart' | 'star'; x: number; y: number; w: number; h: number; rot: number; feather: number; radius: number; invert: boolean }
export interface Chroma { color: string; similarity: number; smooth: number; spill: number }
export interface Cutout { mode: 'remove' | 'blur' | 'color'; feather: number; color: string; blur: number }

export interface TextStyle {
  text: string; font: string; size: number /* % de la hauteur du cadre */; weight: number; italic: boolean; underline: boolean
  color: string; align: 'left' | 'center' | 'right'; lineHeight: number; letterSpacing: number; upper: boolean
  /** Largeur maximale en fraction du cadre avant retour à la ligne. */
  width: number
  stroke: { color: string; width: number } | null
  shadow: { color: string; blur: number; x: number; y: number; opacity: number } | null
  box: { color: string; opacity: number; pad: number; radius: number; perLine: boolean } | null
  gradient: { from: string; to: string; angle: number } | null
  curve: number
  /** Mise en valeur mot à mot (sous-titres). */
  words?: { t: number; d: number; w: string }[]
  karaoke?: { mode: 'none' | 'color' | 'box' | 'pop' | 'reveal'; color: string }
}
export interface ShapeStyle { type: string; fill: string; stroke: string; strokeWidth: number; radius: number; w: number; h: number }

export interface Clip {
  id: string; track: string; kind: ClipKind; name: string; asset?: string
  start: number; dur: number
  /** Point d'entrée dans la source. */
  in: number; speed: number; reverse?: boolean; freeze?: boolean
  /** Rampe de vitesse : points (u de 0 à 1 le long du clip, s = vitesse). */
  ramp?: { u: number; s: number }[]
  group?: string; off?: boolean; color?: string
  x: Anim; y: Anim; scale: Anim; rot: Anim; opacity: Anim
  fit: 'contain' | 'cover' | 'stretch'; flipH?: boolean; flipV?: boolean
  crop?: { l: number; t: number; r: number; b: number }
  blend: Blend; radius?: number
  border?: { color: string; width: number }
  shadow?: { color: string; blur: number; x: number; y: number; opacity: number }
  adjust?: ColorAdjust
  filter?: { id: string; amount: number }
  fx?: FxRef[]
  chroma?: Chroma; cutout?: Cutout; mask?: Mask
  animIn?: { id: string; dur: number }; animOut?: { id: string; dur: number }; animLoop?: { id: string; speed: number }
  /** Transition depuis le clip voisin de gauche, centrée sur la coupe. */
  trans?: { id: string; dur: number; params?: Record<string, number | string> }
  volume: Anim; muted?: boolean; pan?: number; fadeIn?: number; fadeOut?: number
  keepPitch?: boolean; denoise?: number; eq?: { low: number; mid: number; high: number }; voice?: number; pitch?: number; duck?: boolean
  text?: TextStyle; shape?: ShapeStyle; caption?: boolean
}
export interface Track { id: string; type: 'visual' | 'audio'; main?: boolean; name?: string; hidden?: boolean; muted?: boolean; locked?: boolean; volume?: number; caption?: boolean }
export interface Marker { id: string; t: number; name: string; color: string }
export interface Project {
  v: 1; id: string; name: string; w: number; h: number; fps: number
  bg: { type: 'color' | 'blur'; color: string; blur: number }
  /** Du haut vers le bas de l'écran : la première piste visuelle est au premier plan. */
  tracks: Track[]
  clips: Clip[]; assets: Asset[]; markers: Marker[]
  /** Filtres .cube importés (33³, 16 bits, base64). */
  luts?: { id: string; name: string; data: string }[]
  /** Format choisi par la personne : le premier plan importé ne le change plus. */
  fixed?: boolean
  createdAt: number; updatedAt: number
}

export const uid = () => Math.random().toString(36).slice(2, 10)
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const EPS = 1e-4
export const snapFrame = (t: number, fps: number) => Math.round(t * fps) / fps
export const end = (c: { start: number; dur: number }) => c.start + c.dur

const bounceOut = (x: number) => {
  const n = 7.5625, d = 2.75
  if (x < 1 / d) return n * x * x
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375
  return n * (x -= 2.625 / d) * x + 0.984375
}
export function ease(e: Ease | undefined, x: number) {
  switch (e) {
    case 'in': return x * x * x
    case 'out': return 1 - (1 - x) ** 3
    case 'inout': return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2
    case 'hold': return x < 1 ? 0 : 1
    case 'back': return 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2
    case 'bounce': return bounceOut(x)
    default: return x
  }
}
/** Valeur d'une propriété animée à l'instant local t. L'accélération est portée par la clé de départ. */
export function val(a: Anim | undefined, t: number, fallback = 0): number {
  if (a === undefined) return fallback
  if (typeof a === 'number') return a
  if (!a.length) return fallback
  if (t <= a[0].t) return a[0].v
  const last = a[a.length - 1]
  if (t >= last.t) return last.v
  let i = 1
  while (a[i].t < t) i++
  const p = a[i - 1], q = a[i]
  return lerp(p.v, q.v, ease(p.e ?? 'inout', (t - p.t) / Math.max(1e-6, q.t - p.t)))
}
export const isKeyed = (a: Anim | undefined): a is Key[] => Array.isArray(a)
/** Pose une valeur : sur la clé de cet instant si la propriété est animée, sinon valeur fixe. */
export function setAnim(a: Anim | undefined, t: number, v: number, fps = 30): Anim {
  if (!isKeyed(a)) return v
  const near = a.findIndex(k => Math.abs(k.t - t) < 0.5 / fps)
  if (near >= 0) return a.map((k, i) => (i === near ? { ...k, v } : k))
  return [...a, { t, v, e: 'inout' as Ease }].sort((p, q) => p.t - q.t)
}
export const shiftKeys = (a: Anim | undefined, d: number): Anim | undefined => (isKeyed(a) ? a.map(k => ({ ...k, t: k.t + d })) : a)
/** Garde la partie [a,b] d'une animation, en posant des clés aux bords. */
export function sliceKeys(an: Anim | undefined, a: number, b: number): Anim | undefined {
  if (!isKeyed(an)) return an
  const inside = an.filter(k => k.t > a + EPS && k.t < b - EPS)
  return [{ t: 0, v: val(an, a), e: an.findLast(k => k.t <= a)?.e }, ...inside.map(k => ({ ...k, t: k.t - a })), { t: b - a, v: val(an, b) }]
}
export const ANIMATED = ['x', 'y', 'scale', 'rot', 'opacity', 'volume'] as const
export type Animated = (typeof ANIMATED)[number]

/** Avancée dans la source (toujours positive) après `local` secondes de clip. */
export function sourceAdvance(c: Pick<Clip, 'dur' | 'speed' | 'ramp' | 'freeze'>, local: number) {
  if (c.freeze) return 0
  if (!c.ramp?.length) return local * c.speed
  const r = c.ramp, u = clamp(local / c.dur, 0, 1)
  let s = 0, pu = 0, ps = r[0].s
  for (const k of [...r, { u: 1, s: r[r.length - 1].s }]) {
    if (k.u >= u) {
      const w = k.u - pu || 1
      s += (u - pu) * (ps + lerp(ps, k.s, (u - pu) / w)) / 2
      return s * c.dur
    }
    s += (k.u - pu) * (ps + k.s) / 2
    pu = k.u; ps = k.s
  }
  return s * c.dur
}
/** Longueur de source consommée par le clip. */
export const sourceSpan = (c: Pick<Clip, 'dur' | 'speed' | 'ramp' | 'freeze'>) => sourceAdvance(c, c.dur)
/** Instant de la source affiché au temps local. */
export function sourceTime(c: Clip, local: number, fps = 30) {
  if (c.freeze) return c.in
  if (c.reverse) return Math.max(0, c.in + sourceSpan(c) - sourceAdvance(c, local) - 0.5 / fps)
  return c.in + sourceAdvance(c, local)
}

export const isVisual = (c: Pick<Clip, 'kind'>) => c.kind !== 'audio'
export const hasSource = (c: Pick<Clip, 'kind'>) => c.kind === 'video' || c.kind === 'audio'
export const hasSound = (p: Project, c: Clip) => c.kind === 'audio' || (c.kind === 'video' && !c.freeze && !!p.assets.find(a => a.id === c.asset)?.hasAudio)
export const duration = (p: Project) => p.clips.reduce((m, c) => Math.max(m, end(c)), 0)
export const mainTrack = (p: Project) => p.tracks.find(t => t.main)!
export const clipsOf = (p: Project, track: string) => p.clips.filter(c => c.track === track).sort((a, b) => a.start - b.start)

export const TEXT_DEFAULT: TextStyle = {
  text: '', font: 'Instrument Sans Variable', size: 8, weight: 600, italic: false, underline: false, color: '#ffffff', align: 'center', lineHeight: 1.15, letterSpacing: 0, upper: false, width: 0.86,
  stroke: null, shadow: null, box: null, gradient: null, curve: 0,
}
export function makeClip(kind: ClipKind, o: Partial<Clip> = {}): Clip {
  return {
    id: uid(), track: '', kind, name: '', start: 0, dur: 5, in: 0, speed: 1, x: 0, y: 0, scale: 1, rot: 0, opacity: 1, fit: 'contain', blend: 'normal', volume: 1,
    ...(kind === 'text' ? { text: { ...TEXT_DEFAULT } } : {}), ...o,
  }
}
export function newProject(o: Partial<Project> = {}): Project {
  return {
    v: 1, id: uid(), name: '', w: 1920, h: 1080, fps: 30, bg: { type: 'color', color: '#000000', blur: 40 },
    tracks: [{ id: 'main', type: 'visual', main: true }], clips: [], assets: [], markers: [], createdAt: Date.now(), updatedAt: Date.now(), ...o,
  }
}
export const RATIOS: { id: string; w: number; h: number; fr: string; en: string }[] = [
  { id: '16:9', w: 1920, h: 1080, fr: 'YouTube, écran', en: 'YouTube, screen' },
  { id: '9:16', w: 1080, h: 1920, fr: 'TikTok, Reels, Shorts', en: 'TikTok, Reels, Shorts' },
  { id: '1:1', w: 1080, h: 1080, fr: 'Carré', en: 'Square' },
  { id: '4:5', w: 1080, h: 1350, fr: 'Publication Instagram', en: 'Instagram post' },
  { id: '4:3', w: 1440, h: 1080, fr: 'Classique', en: 'Classic' },
  { id: '21:9', w: 2520, h: 1080, fr: 'Cinéma', en: 'Cinema' },
]
