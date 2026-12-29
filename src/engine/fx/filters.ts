/**
 * Filtres de couleur : fonctions pures décrites par quelques réglages d'étalonnage.
 * Tout est continu et ancré aux deux bouts, pour ne jamais créer de bandes dans un ciel ni de voile dans les noirs.
 */
import type { Filter } from './types.ts'

export const FILTER_CATS = [
  { id: 'naturel', fr: 'Naturel', en: 'Natural' },
  { id: 'portrait', fr: 'Portrait', en: 'Portrait' },
  { id: 'paysage', fr: 'Paysage', en: 'Landscape' },
  { id: 'cinema', fr: 'Cinéma', en: 'Cinema' },
  { id: 'argentique', fr: 'Argentique', en: 'Analog film' },
  { id: 'mono', fr: 'Noir et blanc', en: 'Black and white' },
  { id: 'retro', fr: 'Rétro', en: 'Retro' },
  { id: 'nuit', fr: 'Nuit', en: 'Night' },
  { id: 'ambiance', fr: 'Ambiance', en: 'Mood' },
]

type V = [number, number, number]
interface Look {
  /** Clarté des tons moyens, en diaphragmes. */
  exp?: number
  /** Poids des canaux pour un rendu monochrome. */
  mono?: V
  /** Retouches par teinte : centre et demi-largeur (degrés), rotation (degrés), saturation, densité ajoutée. */
  hue?: [number, number, number, number, number][]
  sat?: number
  /** Saturation des couleurs ternes surtout. */
  vib?: number
  /** Les couleurs vives foncent, comme sur un tirage. */
  dens?: number
  /** Contraste en S autour de `piv` ; négatif : adouci. */
  con?: number; piv?: number
  /** Teintes ajoutées dans les ombres, les tons moyens et les lumières (nulles au noir et au blanc). */
  sh?: V; mi?: V; hi?: V
  /** Couleur du noir et du blanc en sortie. */
  black?: V; white?: V
}
const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const sat01 = (x: number) => Math.min(1, Math.max(0, x))
const curve = (x: number, k: number, p: number) => k < 0 ? p + (x - p) * (1 + k) : x < p ? p * (x / p) ** (1 + k) : 1 - (1 - p) * ((1 - x) / (1 - p)) ** (1 + k)
const Q3 = Math.sqrt(3)

/** Construit la fonction de couleur d'un rendu. */
const look = (o: Look): Filter['map'] => (r0, g0, b0) => {
  let c: V = [sat01(r0), sat01(g0), sat01(b0)]
  if (o.exp) { const e = 2 ** -o.exp; c = c.map(v => v ** e) as V }
  if (o.mono) { const m = sat01(c[0] * o.mono[0] + c[1] * o.mono[1] + c[2] * o.mono[2]); c = [m, m, m] }
  for (const [mid, width, turn, s, dark] of o.hue ?? []) {
    // Plan rouge / vert-bleu : la rotation y reste continue, même près du gris.
    const y = lum(...c), i = (c[0] + c[1] + c[2]) / 3, a = c[0] - (c[1] + c[2]) / 2, b = (Q3 / 2) * (c[1] - c[2]), k = Math.hypot(a, b)
    if (k < 1e-6) continue
    const d = Math.abs(((((Math.atan2(b, a) * 180) / Math.PI - mid) % 360) + 540) % 360 - 180)
    if (d >= width) continue
    const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / width), t = (turn * w * Math.PI) / 180, f = 1 + (s - 1) * w
    const x = (a * Math.cos(t) - b * Math.sin(t)) * f, z = (a * Math.sin(t) + b * Math.cos(t)) * f
    c = [i + (2 * x) / 3, i - x / 3 + z / Q3, i - x / 3 - z / Q3]
    const fix = y * (1 - dark * w * k) - lum(...c)
    c = c.map(v => v + fix) as V
  }
  const hi = Math.max(...c), k = hi - Math.min(...c), y = lum(...c), s = (o.sat ?? 1) * (1 + (o.vib ?? 0) * (1 - k)), den = 1 - (o.dens ?? 0) * k
  c = c.map(v => curve(sat01((y + (v - y) * s) * den), o.con ?? 0, o.piv ?? 0.42)) as V
  const l = sat01(lum(...c)), ws = 6.75 * l * (1 - l) ** 2, wm = 4 * l * (1 - l), wh = 6.75 * l * l * (1 - l), bk = o.black ?? [0, 0, 0], wt = o.white ?? [1, 1, 1]
  return c.map((v, i) => sat01(bk[i] + sat01(v + (o.sh?.[i] ?? 0) * ws + (o.mi?.[i] ?? 0) * wm + (o.hi?.[i] ?? 0) * wh) * (wt[i] - bk[i]))) as V
}
const F = (id: string, fr: string, en: string, cat: string, o: Look): Filter => ({ id, fr, en, cat, map: look(o) })

export const FILTERS: Filter[] = [
  // --- Naturel ---------------------------------------------------------------
  F('clair', 'Clair', 'Bright', 'naturel', { exp: 0.3, con: 0.08, vib: 0.12 }),
  F('net', 'Net', 'Crisp', 'naturel', { con: 0.28, vib: 0.18, dens: 0.05 }),
  F('doux', 'Doux', 'Soft', 'naturel', { exp: 0.16, con: -0.1, sat: 0.94, black: [0.03, 0.03, 0.034], white: [0.99, 0.985, 0.97] }),
  F('tiede', 'Tiède', 'Warm', 'naturel', { con: 0.08, sh: [0.012, 0, -0.018], mi: [0.03, 0.006, -0.035], hi: [0.02, 0.006, -0.03], white: [1, 0.99, 0.955] }),
  F('frais', 'Frais', 'Cool', 'naturel', { con: 0.08, sh: [-0.015, 0, 0.02], mi: [-0.028, 0.002, 0.03], white: [0.97, 0.99, 1] }),

  // --- Portrait --------------------------------------------------------------
  F('peau', 'Peau nette', 'Clean skin', 'portrait', { exp: 0.14, hue: [[24, 42, 3, 0.88, -0.16], [350, 30, 8, 0.86, 0], [110, 60, 0, 0.82, 0]], con: 0.1 }),
  F('peche', 'Pêche', 'Peach', 'portrait', { exp: 0.2, hue: [[24, 45, -4, 1.04, -0.12], [120, 65, -10, 0.7, 0], [220, 60, -6, 0.75, 0]], con: 0.05, mi: [0.03, 0.002, 0.004], hi: [0.02, 0.002, -0.008], black: [0.03, 0.022, 0.026], white: [1, 0.985, 0.965] }),
  F('hale', 'Hâle', 'Sun-kissed', 'portrait', { hue: [[26, 42, 4, 1.18, 0.16], [215, 60, 0, 0.85, 0.1]], con: 0.16, mi: [0.028, 0.008, -0.022], white: [1, 0.985, 0.945] }),
  F('porcelaine', 'Porcelaine', 'Porcelain', 'portrait', { exp: 0.26, sat: 0.8, hue: [[24, 42, 0, 0.84, -0.18]], con: 0.08, hi: [-0.008, 0, 0.012], black: [0.024, 0.026, 0.034] }),
  F('studio', 'Studio', 'Studio', 'portrait', { hue: [[24, 40, 0, 0.95, -0.08], [240, 80, 0, 0.7, 0.1], [120, 60, 0, 0.7, 0.1]], con: 0.34, piv: 0.36, sh: [-0.008, -0.002, 0.012] }),

  // --- Paysage ---------------------------------------------------------------
  F('foret', 'Forêt', 'Forest', 'paysage', { hue: [[105, 70, 22, 0.86, 0.36], [215, 50, -8, 0.9, 0.1]], con: 0.2, sh: [-0.014, 0.008, 0.008], black: [0.012, 0.02, 0.02] }),
  F('azur', 'Azur', 'Azure', 'paysage', { exp: 0.08, hue: [[212, 62, -9, 1.32, 0.18], [110, 50, 6, 1.05, 0]], con: 0.16, vib: 0.1 }),
  F('alpage', 'Alpage', 'Meadow', 'paysage', { exp: 0.12, hue: [[110, 60, -14, 1.28, -0.06], [210, 50, 0, 1.12, 0.06]], con: 0.14, mi: [0.01, 0.008, -0.01] }),
  F('doree', 'Heure dorée', 'Golden hour', 'paysage', { hue: [[215, 60, -10, 0.7, 0], [110, 60, -22, 0.9, 0]], con: 0.12, sh: [0.03, 0.004, -0.02], mi: [0.065, 0.022, -0.055], hi: [0.035, 0.012, -0.05], white: [1, 0.965, 0.86] }),
  F('desert', 'Désert', 'Desert', 'paysage', { hue: [[215, 70, -26, 0.75, 0.05], [110, 60, -40, 0.65, 0.06]], sat: 0.92, con: 0.18, mi: [0.045, 0.012, -0.03], black: [0.035, 0.022, 0.018], white: [1, 0.975, 0.92] }),
  F('automne', 'Automne', 'Autumn', 'paysage', { hue: [[100, 62, -58, 1.12, 0.14], [215, 50, -6, 0.82, 0.05]], con: 0.16, mi: [0.022, 0.002, -0.016], white: [1, 0.985, 0.95] }),

  // --- Cinéma ----------------------------------------------------------------
  F('sarcelle', 'Sarcelle et orange', 'Teal and orange', 'cinema', { hue: [[215, 75, -20, 0.95, 0.12], [110, 55, 24, 0.72, 0.12], [26, 40, 0, 1.1, 0]], con: 0.22, sh: [-0.036, 0.008, 0.026], hi: [0.026, 0.006, -0.022] }),
  F('ecran', 'Grand écran', 'Big screen', 'cinema', { hue: [[215, 60, -8, 1.05, 0.2]], dens: 0.14, con: 0.36, piv: 0.4, sh: [-0.016, 0, 0.018], hi: [0.018, 0.008, -0.012], white: [0.985, 0.975, 0.945] }),
  F('polar', 'Polar', 'Crime story', 'cinema', { sat: 0.66, hue: [[24, 40, 0, 1.12, 0]], con: 0.3, piv: 0.46, sh: [-0.026, 0.008, 0.012], mi: [-0.026, 0.008, 0.006], white: [0.955, 0.985, 0.955] }),
  F('blanchi', 'Sans blanchiment', 'Bleach bypass', 'cinema', { sat: 0.48, con: 0.5, piv: 0.44, dens: 0.06, hi: [0.004, 0.004, 0.002], white: [0.985, 0.985, 0.97] }),
  F('drame', 'Drame', 'Drama', 'cinema', { exp: -0.22, sat: 0.84, hue: [[24, 42, 0, 1.12, -0.05]], con: 0.3, piv: 0.38, sh: [-0.01, -0.004, 0.022], mi: [0.012, 0, -0.008], black: [0.012, 0.012, 0.02] }),
  F('conte', 'Conte', 'Storybook', 'cinema', { hue: [[215, 70, -34, 0.72, 0.1], [110, 60, -8, 1.12, 0.08], [5, 34, 0, 1.24, 0.04]], con: 0.2, sh: [0.004, 0.014, -0.022], mi: [0.03, 0.026, -0.05], white: [1, 0.98, 0.88] }),

  // --- Argentique ------------------------------------------------------------
  F('negatif', 'Négatif clair', 'Light negative', 'argentique', { exp: 0.24, hue: [[110, 60, 10, 0.78, -0.04], [215, 60, -10, 0.84, 0], [24, 42, 0, 1.02, -0.08]], con: 0.1, mi: [0.016, 0.004, -0.008], sh: [0.002, 0.008, 0.012], black: [0.04, 0.036, 0.04], white: [1, 0.985, 0.955] }),
  F('diapo', 'Diapositive', 'Slide film', 'argentique', { sat: 1.14, hue: [[222, 60, 6, 1.14, 0.24], [110, 55, 5, 1.05, 0.16]], dens: 0.14, con: 0.36, piv: 0.44, sh: [0.002, -0.004, 0.012] }),
  F('tungstene', 'Tungstène', 'Tungsten', 'argentique', { hue: [[215, 70, -14, 1.02, 0.08], [15, 40, -4, 1.14, 0]], con: 0.16, sh: [-0.032, 0.006, 0.036], mi: [-0.024, 0.004, 0.022], hi: [0.02, 0, -0.012], black: [0.018, 0.024, 0.04] }),
  F('tirage', 'Tirage', 'Film print', 'argentique', { sat: 0.96, dens: 0.2, hue: [[215, 60, -8, 0.9, 0.1]], con: 0.32, piv: 0.4, sh: [-0.012, 0.004, 0.006], hi: [0.022, 0.01, -0.02], black: [0.022, 0.024, 0.026], white: [0.98, 0.965, 0.92] }),
  F('perime', 'Périmé', 'Expired', 'argentique', { sat: 0.78, con: -0.06, sh: [0.026, -0.022, 0.034], mi: [0.012, 0.012, -0.022], hi: [0.02, 0.018, -0.045], black: [0.085, 0.06, 0.095], white: [0.98, 0.965, 0.87] }),

  // --- Noir et blanc ---------------------------------------------------------
  { id: 'nb', fr: 'Noir et blanc', en: 'Black and white', cat: 'mono', map: (r, g, b) => { const l = lum(r, g, b); return [l, l, l] } },
  F('perle', 'Gris perle', 'Pearl grey', 'mono', { mono: [0.34, 0.5, 0.16], exp: 0.18, con: -0.06, black: [0.05, 0.05, 0.052], white: [0.97, 0.97, 0.965] }),
  // Filtre rouge : ciel sombre, peau claire.
  F('charbon', 'Charbon', 'Charcoal', 'mono', { mono: [0.72, 0.34, -0.06], con: 0.62, piv: 0.44 }),
  F('argent', 'Sels d’argent', 'Silver', 'mono', { mono: [0.4, 0.46, 0.14], con: 0.3, sh: [0.012, 0.002, -0.008], hi: [0.008, 0.003, -0.012], black: [0.022, 0.018, 0.018], white: [0.985, 0.975, 0.95] }),
  F('sepia', 'Sépia', 'Sepia', 'mono', { mono: [0.38, 0.5, 0.12], con: 0.12, sh: [0.045, 0.002, -0.036], mi: [0.05, 0.008, -0.06], black: [0.045, 0.03, 0.02], white: [0.99, 0.95, 0.86] }),
  F('cyano', 'Cyanotype', 'Cyanotype', 'mono', { mono: [0.4, 0.46, 0.14], con: 0.22, sh: [-0.1, 0.004, 0.13], mi: [-0.085, 0.006, 0.09], black: [0.02, 0.055, 0.15], white: [0.955, 0.97, 0.965] }),

  // --- Rétro -----------------------------------------------------------------
  F('soixante', 'Années 70', 'Seventies', 'retro', { sat: 0.86, hue: [[215, 70, -30, 0.62, 0], [110, 60, -26, 0.85, 0.04]], con: 0.04, sh: [0.03, 0.006, -0.018], mi: [0.045, 0.012, -0.045], black: [0.075, 0.05, 0.036], white: [0.985, 0.945, 0.83] }),
  F('carte', 'Carte postale', 'Postcard', 'retro', { sat: 1.08, hue: [[205, 60, -18, 1.12, -0.04], [5, 40, 8, 1.06, 0]], con: 0.08, mi: [0.018, 0.01, -0.02], black: [0.05, 0.045, 0.07], white: [0.99, 0.97, 0.9] }),
  F('instantane', 'Instantané', 'Instant photo', 'retro', { sat: 0.82, exp: 0.12, con: 0.1, sh: [-0.02, 0.014, 0.034], hi: [0.03, 0.02, -0.035], black: [0.06, 0.075, 0.095], white: [0.985, 0.97, 0.9] }),
  F('camescope', 'Caméscope', 'Camcorder', 'retro', { sat: 0.9, con: -0.08, hue: [[24, 40, -8, 1.12, 0]], sh: [0.006, -0.006, 0.026], hi: [-0.012, 0.01, 0.014], black: [0.055, 0.05, 0.07], white: [0.97, 0.985, 0.975] }),

  // --- Nuit ------------------------------------------------------------------
  F('americaine', 'Nuit américaine', 'Day for night', 'nuit', { exp: -0.95, sat: 0.56, con: 0.2, piv: 0.34, sh: [-0.03, -0.004, 0.045], mi: [-0.06, -0.012, 0.055], black: [0.006, 0.012, 0.028], white: [0.7, 0.8, 0.96] }),
  F('lune', 'Clair de lune', 'Moonlight', 'nuit', { exp: -0.4, sat: 0.62, con: 0.14, sh: [-0.026, 0.004, 0.028], mi: [-0.04, 0.002, 0.03], black: [0.012, 0.02, 0.04], white: [0.86, 0.94, 1] }),
  F('neon', 'Néon', 'Neon', 'nuit', { sat: 1.1, hue: [[225, 60, -14, 1.24, 0.05], [320, 60, 0, 1.3, 0], [45, 40, -18, 1.08, 0]], con: 0.3, sh: [0.012, -0.022, 0.034], hi: [0.012, -0.006, 0.02], black: [0.02, 0.008, 0.045] }),
  F('reverbere', 'Réverbère', 'Streetlight', 'nuit', { sat: 0.76, hue: [[215, 70, 0, 0.55, 0.05]], con: 0.24, sh: [0.018, 0.004, -0.012], mi: [0.07, 0.02, -0.06], hi: [0.04, 0.012, -0.06], white: [1, 0.94, 0.78] }),

  // --- Ambiance --------------------------------------------------------------
  F('braise', 'Braise', 'Ember', 'ambiance', { con: 0.26, hue: [[215, 80, 0, 0.55, 0.12], [110, 60, -30, 0.7, 0.12]], sh: [0.04, -0.008, -0.018], mi: [0.06, -0.004, -0.045], black: [0.03, 0.01, 0.012], white: [1, 0.955, 0.86] }),
  F('brume', 'Brume', 'Haze', 'ambiance', { exp: 0.2, sat: 0.74, con: -0.1, piv: 0.5, mi: [-0.008, 0.002, 0.01], black: [0.04, 0.048, 0.06], white: [0.965, 0.97, 0.975] }),
  F('menthe', 'Menthe', 'Mint', 'ambiance', { exp: 0.1, sat: 0.86, hue: [[110, 60, 24, 0.9, -0.05]], con: 0.04, sh: [-0.03, 0.022, 0.016], hi: [-0.01, 0.014, 0.002], black: [0.03, 0.055, 0.055], white: [0.97, 1, 0.98] }),
  F('lavande', 'Lavande', 'Lavender', 'ambiance', { exp: 0.1, sat: 0.84, hue: [[215, 60, 16, 1, -0.05]], con: 0.02, sh: [0.014, -0.01, 0.018], mi: [0.012, -0.01, 0.014], black: [0.052, 0.046, 0.07], white: [1, 0.98, 1] }),
  F('aube', 'Aube', 'Dawn', 'ambiance', { exp: 0.12, sat: 0.92, con: 0.02, sh: [-0.012, -0.008, 0.045], mi: [0.02, -0.01, 0.012], hi: [0.045, 0.004, -0.02], black: [0.04, 0.04, 0.07], white: [1, 0.972, 0.94] }),
]
