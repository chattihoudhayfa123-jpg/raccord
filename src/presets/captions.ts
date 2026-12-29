/**
 * Styles de sous-titres. Chacun est complet : passer de l'un à l'autre ne laisse rien du précédent.
 * Tous tiennent sur une image claire comme sur une image sombre : contour, ombre ou fond, jamais de blanc nu.
 */
import type { Clip, Project, TextStyle } from '../model.ts'

export interface CaptionStyle {
  id: string; fr: string; en: string
  /** Vrai si le style suit la voix mot à mot. */
  live?: boolean
  /** Pensé pour deux ou trois mots à la fois (vidéos verticales). */
  short?: boolean
  style: Partial<TextStyle>
  clip?: Partial<Clip>
}
const INK = '#141312', PALE = '#f6f1e7', ORANGE = '#f0803c', YELLOW = '#ffd23f', RED = '#e2482d', GREEN = '#7ee081', BLUE = '#8fd0ff'
type Mode = NonNullable<TextStyle['karaoke']>['mode']
const base: Omit<TextStyle, 'text' | 'words'> = {
  font: 'Instrument Sans Variable', size: 5.2, weight: 600, italic: false, underline: false, color: '#ffffff', align: 'center', lineHeight: 1.2, letterSpacing: 0, upper: false, width: 0.86,
  stroke: null, shadow: null, box: null, gradient: null, curve: 0, karaoke: { mode: 'none', color: YELLOW },
}
const st = (o: Partial<TextStyle>, mode: Mode = 'none', color = YELLOW): Partial<TextStyle> => ({ ...base, ...o, karaoke: { mode, color } })
const soft = { color: '#000000', blur: 0.3, x: 0, y: 0.04, opacity: 0.8 }
const box = (color: string, opacity = 0.82, pad = 0.32, radius = 0.18, perLine = true) => ({ color, opacity, pad, radius, perLine })
const line = (width: number, color = INK) => ({ color, width })
/** Bas de l'image ; un peu plus haut pour les formats verticaux courts. */
const low: Partial<Clip> = { x: 0, y: 0.38 }, mid: Partial<Clip> = { x: 0, y: 0.17 }
const pop = (dur = 0.18): Partial<Clip> => ({ ...mid, animIn: { id: 't-words-pop', dur } })

export const CAPTION_STYLES: CaptionStyle[] = [
  { id: 'cinema', fr: 'Cinéma', en: 'Cinema', style: st({ stroke: line(0.045), shadow: { ...soft, blur: 0.2, opacity: 0.7 } }), clip: low },
  { id: 'plate', fr: 'Fond sombre', en: 'Dark plate', style: st({ size: 4.8, weight: 500, lineHeight: 1.36, box: box(INK, 0.84) }), clip: low },
  { id: 'paper', fr: 'Papier', en: 'Paper', style: st({ size: 4.8, color: INK, lineHeight: 1.36, box: box(PALE, 1, 0.34, 0.2) }), clip: low },
  { id: 'classic', fr: 'Jaune classique', en: 'Classic yellow', style: st({ font: 'Inter Variable', color: '#ffe14d', weight: 700, stroke: line(0.05, '#000000') }), clip: low },
  { id: 'serif', fr: 'Récit', en: 'Story', style: st({ font: 'Fraunces Variable', size: 5.6, weight: 500, italic: true, stroke: line(0.032, '#1c1714'), shadow: { ...soft, blur: 0.35, opacity: 0.9 } }), clip: { ...low, animIn: { id: 't-fade', dur: 0.3 } } },
  { id: 'typed', fr: 'Machine à écrire', en: 'Typewriter', style: st({ font: 'Courier Prime', size: 5, weight: 700, color: INK, lineHeight: 1.34, box: box(PALE, 0.96, 0.3, 0.04) }), clip: { ...low, animIn: { id: 't-type', dur: 0.8 } } },
  { id: 'follow', fr: 'Mot en couleur', en: 'Coloured word', live: true, style: st({ font: 'Montserrat Variable', size: 5.6, weight: 800, stroke: line(0.07) }, 'color', YELLOW), clip: low },
  { id: 'glide', fr: 'Mot encadré', en: 'Boxed word', live: true, style: st({ font: 'Montserrat Variable', size: 5.6, weight: 800, lineHeight: 1.3, stroke: line(0.055) }, 'box', '#c9421f'), clip: low },
  { id: 'plate-live', fr: 'Fond sombre suivi', en: 'Dark plate, live', live: true, style: st({ size: 5, lineHeight: 1.42, color: '#ffffff', box: box(INK, 0.9, 0.36, 0.22, false) }, 'color', ORANGE), clip: low },
  { id: 'unroll', fr: 'Mots qui arrivent', en: 'Words arrive', live: true, style: st({ size: 5.6, weight: 700, stroke: line(0.045), shadow: { ...soft, blur: 0.25 } }, 'reveal', YELLOW), clip: low },
  { id: 'punch', fr: 'Percutant', en: 'Punchy', live: true, short: true, style: st({ font: 'Anton', size: 10.5, weight: 400, upper: true, lineHeight: 1.14, letterSpacing: 0.01, stroke: line(0.075) }, 'pop', YELLOW), clip: mid },
  { id: 'bounce', fr: 'Rebond vert', en: 'Green bounce', live: true, short: true, style: st({ font: 'Archivo Black', size: 7.6, weight: 400, stroke: line(0.09) }, 'pop', GREEN), clip: pop() },
  { id: 'sticker', fr: 'Autocollant', en: 'Sticker', live: true, short: true, style: st({ font: 'Montserrat Variable', size: 7.4, weight: 900, color: INK, lineHeight: 1.36, box: box('#ffffff', 1, 0.36, 0.3) }, 'box', YELLOW), clip: pop() },
  { id: 'comic', fr: 'Bande dessinée', en: 'Comic', live: true, short: true, style: st({ font: 'Bangers', size: 9.6, weight: 400, letterSpacing: 0.02, color: YELLOW, stroke: line(0.07), shadow: { color: RED, blur: 0, x: 0.07, y: 0.09, opacity: 1 } }, 'pop', '#ffffff'), clip: { ...mid, rot: -3 } },
  { id: 'grease', fr: 'Crayon gras', en: 'Grease pencil', live: true, short: true, style: st({ font: 'Permanent Marker', size: 7.6, weight: 400, stroke: line(0.06), shadow: { ...soft, blur: 0.2 } }, 'color', '#ff9a5c'), clip: mid },
  { id: 'arcade', fr: 'Arcade', en: 'Arcade', live: true, short: true, style: st({ font: 'Press Start 2P', size: 4.6, weight: 400, lineHeight: 1.6, stroke: line(0.12, '#10131c') }, 'color', BLUE), clip: { ...mid, animIn: { id: 't-type', dur: 0.25 } } },
  { id: 'one-word', fr: 'Un mot à la fois', en: 'One word at a time', live: true, short: true, style: st({ font: 'Oswald Variable', size: 11, weight: 700, upper: true, stroke: line(0.05), shadow: { ...soft, blur: 0.3, opacity: 0.9 } }, 'reveal', ORANGE), clip: { x: 0, y: 0.05 } },
]
export const captionStyleById = new Map(CAPTION_STYLES.map(s => [s.id, s]))
/** Hauteur conseillée : en vertical, le bas de l'image est couvert par les boutons des réseaux. */
export const captionY = (p: Pick<Project, 'w' | 'h'>, s?: CaptionStyle) => { const y = typeof s?.clip?.y === 'number' ? s.clip.y : 0.38; return p.h > p.w * 1.2 ? Math.min(y, 0.24) : y > 0.3 ? y : 0.32 }
/** Pose un style sur un sous-titre, sans toucher au texte ni aux temps. */
export function applyCaptionStyle(c: Clip, s: CaptionStyle, p?: Pick<Project, 'w' | 'h'>): Clip {
  return { ...c, rot: 0, animIn: undefined, animOut: undefined, animLoop: undefined, ...s.clip, ...(p ? { y: captionY(p, s) } : {}), text: { ...c.text!, ...s.style, text: c.text!.text, words: c.text!.words } }
}
