/**
 * Animations de clip. p = 0 : clip absent, p = 1 : en place, exactement. Jouées à l'envers pour la sortie.
 * x et y en fraction du cadre (y vers le bas), rotation en degrés, flou en fraction de la hauteur.
 */
import type { AnimState, ClipAnim, LoopAnim } from './types.ts'

export const ANIM_CATS = [
  { id: 'base', fr: 'Essentiel', en: 'Essentials' },
  { id: 'glisse', fr: 'Glissés', en: 'Slides' },
  { id: 'balayage', fr: 'Balayages', en: 'Wipes' },
  { id: 'elan', fr: 'Élan et rebond', en: 'Bouncy' },
  { id: 'rotation', fr: 'Rotation', en: 'Rotation' },
]

const out = (p: number) => 1 - (1 - p) ** 3
const out5 = (p: number) => 1 - (1 - p) ** 5
/** Dépasse un peu la cible, puis revient. */
const back = (p: number, s = 1.6) => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2
/** Oscillation amortie, exactement nulle à l'arrivée. */
const spring = (p: number, turns = 2.5) => 1 - (1 - p) ** 3 * Math.cos(p * Math.PI * 2 * turns)
const bounce = (x: number): number => {
  const n = 7.5625, d = 2.75
  if (x < 1 / d) return n * x * x
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375
  return x >= 1 ? 1 : n * (x -= 2.625 / d) * x + 0.984375
}
/** Apparition rapide, pour que rien ne surgisse d'un coup. */
const show = (p: number, k = 3) => Math.min(1, p * k)
const zoom = (s: number, opacity = 1): AnimState => ({ sx: s, sy: s, opacity })
const A = (id: string, fr: string, en: string, cat: string, at: (p: number) => AnimState): ClipAnim => ({ id, fr, en, cat, at })

export const ANIMS: ClipAnim[] = [
  A('fade', 'Fondu', 'Fade', 'base', p => ({ opacity: p })),
  A('zoom', 'Zoom avant', 'Zoom in', 'base', p => zoom(0.6 + 0.4 * out(p), show(p, 2))),
  A('zoomout', 'Zoom arrière', 'Zoom out', 'base', p => zoom(1.5 - 0.5 * out(p), show(p, 2))),
  A('blur', 'Mise au point', 'Focus in', 'base', p => ({ blur: 0.05 * (1 - out(p)), opacity: show(p, 2), sx: 1.06 - 0.06 * out(p), sy: 1.06 - 0.06 * out(p) })),
  A('flicker', 'Vacillement', 'Flicker', 'base', p => ({ opacity: p >= 0.8 ? 1 : p <= 0 ? 0 : [0.2, 0.9, 0.1, 0.75, 0.3, 1, 0.55, 0.95][Math.floor((p / 0.8) * 8)] })),

  A('up', 'Monter', 'Slide up', 'glisse', p => ({ y: (1 - out(p)) * 0.35, opacity: show(p, 2) })),
  A('down', 'Descendre', 'Slide down', 'glisse', p => ({ y: (out(p) - 1) * 0.35, opacity: show(p, 2) })),
  A('left', 'Vers la gauche', 'Slide left', 'glisse', p => ({ x: (1 - out(p)) * 0.3, opacity: show(p, 2) })),
  A('right', 'Vers la droite', 'Slide right', 'glisse', p => ({ x: (out(p) - 1) * 0.3, opacity: show(p, 2) })),
  // Traversées complètes, depuis l'extérieur du cadre.
  A('flyup', 'Entrée par le bas', 'Fly from bottom', 'glisse', p => ({ y: 1.15 * (1 - out5(p)), opacity: show(p, 12) })),
  A('flydown', 'Entrée par le haut', 'Fly from top', 'glisse', p => ({ y: -1.15 * (1 - out5(p)), opacity: show(p, 12) })),
  A('flyleft', 'Entrée par la droite', 'Fly from right', 'glisse', p => ({ x: 1.15 * (1 - out5(p)), opacity: show(p, 12) })),
  A('flyright', 'Entrée par la gauche', 'Fly from left', 'glisse', p => ({ x: -1.15 * (1 - out5(p)), opacity: show(p, 12) })),
  A('whoosh', 'Filé', 'Whoosh', 'glisse', p => ({ x: 0.7 * (1 - out5(p)), blur: 0.035 * (1 - p) ** 2, sx: 1 + 0.35 * (1 - p) ** 3, opacity: show(p, 5) })),

  A('wiperight', 'Balayage à droite', 'Wipe right', 'balayage', p => ({ clip: { r: 1 - out(p) } })),
  A('wipeleft', 'Balayage à gauche', 'Wipe left', 'balayage', p => ({ clip: { l: 1 - out(p) } })),
  A('wipedown', 'Balayage vers le bas', 'Wipe down', 'balayage', p => ({ clip: { b: 1 - out(p) } })),
  A('wipeup', 'Balayage vers le haut', 'Wipe up', 'balayage', p => ({ clip: { t: 1 - out(p) } })),
  A('open', 'Ouverture', 'Open from center', 'balayage', p => { const k = (1 - out(p)) / 2; return { clip: { l: k, r: k } } }),

  A('pop', 'Pop', 'Pop', 'elan', p => zoom(Math.max(0, back(p, 2.2)), show(p, 6))),
  A('elastic', 'Élastique', 'Elastic', 'elan', p => zoom(Math.max(0, spring(p)), show(p, 6))),
  A('bounce', 'Rebond', 'Bounce', 'elan', p => ({ y: -0.6 * (1 - bounce(p)), opacity: show(p, 6) })),
  // Tombe vers l'image, s'écrase légèrement à l'impact, puis se stabilise.
  A('drop', 'Chute', 'Drop', 'elan', p => { const c = 0.45; if (p < c) { const q = p / c; return zoom(2.4 - 1.4 * q * q * q, show(p, 4)) } const q = (p - c) / (1 - c); return zoom(1 - 0.09 * Math.sin(q * Math.PI * 2.5) * (1 - q) ** 2) }),
  A('stretch', 'Étirement', 'Stretch', 'elan', p => { const k = spring(p, 1.5); return { sx: 1.7 - 0.7 * k, sy: Math.max(0, 0.25 + 0.75 * k), opacity: show(p, 5) } }),

  A('spin', 'Rotation', 'Spin', 'rotation', p => ({ rot: -180 * (1 - out(p)), sx: 0.2 + 0.8 * out(p), sy: 0.2 + 0.8 * out(p), opacity: show(p, 3) })),
  A('tilt', 'Bascule', 'Tilt', 'rotation', p => ({ rot: -16 * (1 - back(p)), y: 0.22 * (1 - out(p)), opacity: show(p, 3) })),
  A('roll', 'Roulé', 'Roll in', 'rotation', p => ({ x: -0.8 * (1 - out(p)), rot: -220 * (1 - out(p)), opacity: show(p, 5) })),
  A('flipx', 'Retournement', 'Flip', 'rotation', p => ({ sx: p <= 0 ? 0 : Math.max(0.001, back(p, 1.2)), opacity: show(p, 6) })),
  A('swing', 'Balancier', 'Swing in', 'rotation', p => ({ rot: 24 * (1 - spring(p, 1.75)), y: -0.12 * (1 - out(p)), opacity: show(p, 4) })),
]

const wave = (t: number, period: number, phase = 0) => Math.sin(((t / period) + phase) * Math.PI * 2)
export const LOOPS: LoopAnim[] = [
  { id: 'pulse', fr: 'Pulsation', en: 'Pulse', at: t => { const k = 1 + 0.04 * wave(t, 1); return { sx: k, sy: k } } },
  { id: 'float', fr: 'Flottement', en: 'Float', at: t => ({ y: 0.018 * wave(t, 3.2), x: 0.005 * wave(t, 5.1), rot: 0.8 * wave(t, 4.3) }) },
  { id: 'swing', fr: 'Balancier', en: 'Swing', at: t => ({ rot: 6 * wave(t, 2) }) },
  { id: 'rotate', fr: 'Rotation lente', en: 'Slow spin', at: t => ({ rot: (((t * 30) % 360) + 360) % 360 }) },
  // Légèrement agrandi pour ne pas découvrir les bords d'un plan plein cadre.
  { id: 'shake', fr: 'Tremblement', en: 'Shake', at: t => ({ x: 0.006 * (wave(t, 0.113) + 0.6 * wave(t, 0.071, 0.3)), y: 0.008 * (wave(t, 0.097, 0.2) + 0.6 * wave(t, 0.061)), rot: 0.7 * wave(t, 0.131, 0.4), sx: 1.045, sy: 1.045 }) },
  { id: 'slowzoom', fr: 'Zoom lent', en: 'Slow zoom', at: t => { const k = 1.07 - 0.07 * Math.cos((t / 16) * Math.PI * 2); return { sx: k, sy: k } } },
  { id: 'blink', fr: 'Clignotement doux', en: 'Soft blink', at: t => ({ opacity: 0.675 + 0.325 * Math.cos((t / 1.6) * Math.PI * 2) }) },
  { id: 'drift', fr: 'Dérive', en: 'Drift', at: t => ({ x: 0.03 * wave(t, 13), y: 0.022 * wave(t, 17, 0.25), sx: 1.09, sy: 1.09 }) },
]
