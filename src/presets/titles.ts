/**
 * Modèles de titres. Chaque modèle renvoie un ou plusieurs clips, du fond vers le premier plan, groupés.
 *
 * Tout se mesure en « points » : 1 point = 1 % de la taille de référence du texte (la hauteur, ou 1,2 × la
 * largeur en vertical), l'origine au centre du cadre. La même composition tient donc en 16:9, 1:1 et 9:16 ;
 * `k.tall` permet de réorganiser quand la place manque en largeur.
 */
import { type Anim, type Clip, type Ease, type Project, type ShapeStyle, type TextStyle, TEXT_DEFAULT, makeClip, uid } from '../model.ts'
import { L } from '../i18n.ts'
import { shapeStyle } from '../engine/shapes.ts'

export type TitleCat = 'open' | 'lower' | 'chapter' | 'quote' | 'count' | 'credits' | 'action' | 'price' | 'compare' | 'social'
export const TITLE_CATS: { id: TitleCat; fr: string; en: string }[] = [
  { id: 'open', fr: 'Ouverture', en: 'Opening' }, { id: 'lower', fr: 'Bandeau d’identité', en: 'Lower third' }, { id: 'chapter', fr: 'Chapitre', en: 'Chapter' }, { id: 'quote', fr: 'Citation', en: 'Quote' },
  { id: 'count', fr: 'Compte et chiffres', en: 'Countdown and figures' }, { id: 'credits', fr: 'Générique', en: 'Credits' }, { id: 'action', fr: 'Appel à l’action', en: 'Call to action' }, { id: 'price', fr: 'Prix', en: 'Price' },
  { id: 'compare', fr: 'Avant, après', en: 'Before and after' }, { id: 'social', fr: 'Réseaux sociaux', en: 'Social' },
]
export interface TitleDef { id: string; fr: string; en: string; cat: TitleCat; make: (p: Project, at: number) => Clip[] }

const INK = '#171614', PALE = '#f6f1e7', ORANGE = '#f0803c', YELLOW = '#ffd23f', RED = '#e2482d', GREY = '#d8d2c6'
/** Ombre douce : un texte clair reste lisible sur un ciel blanc. */
const SOFT = { color: '#000000', blur: 0.34, x: 0, y: 0.03, opacity: 0.85 }, /** Pour les lettres fines : ombre plus serrée. */ FINE = { color: '#0c0b0a', blur: 0.17, x: 0, y: 0.015, opacity: 1 }, HARD = (color: string, d = 0.06) => ({ color, blur: 0, x: d, y: d, opacity: 1 })
const plate = (color: string, pad = 0.35, radius = 0, opacity = 1, perLine = false) => ({ color, opacity, pad, radius, perLine })
/** Largeur moyenne d'une lettre, en cadratins : sert à choisir une taille qui tient avant même que la police soit là. */
const WIDE: Record<string, number> = { 'Anton': 0.46, 'Bebas Neue': 0.41, 'Archivo Black': 0.68, 'Rubik Mono One': 0.86, 'Press Start 2P': 1.02, 'Monoton': 0.82, 'Oswald Variable': 0.47, 'IBM Plex Mono': 0.61, 'Courier Prime': 0.61, 'Special Elite': 0.56, 'Montserrat Variable': 0.64, 'Permanent Marker': 0.64, 'Bangers': 0.45, 'Caveat Brush': 0.44, 'Dancing Script Variable': 0.42 }

type Move = [id: string, dur: number]
interface Put { x?: number; y?: number; /** Bord gauche ou droit au lieu du centre. */ l?: number; r?: number; w?: number; from?: number; to?: number; in?: Move; out?: Move; clip?: Partial<Clip> }
const keys = (...k: [t: number, v: number, e?: Ease][]): Anim => k.map(([t, v, e]) => ({ t, v, ...(e ? { e } : {}) }))
function kit(p: Project, at: number, dur: number) {
  const B = Math.min(p.h, p.w * 1.2), u = B / 100, side = Math.min(p.w, p.h), hw = p.w / u / 2, hh = p.h / u / 2, tall = p.h > p.w * 1.2, square = !tall && p.w < p.h * 1.3
  const out: Clip[] = [], group = uid(), mx = tall ? 7 : 9, room = 2 * hw - 2 * mx
  const place = (o: Put, w: number): Partial<Clip> => ({ x: (o.l !== undefined ? o.l + w / 2 : o.r !== undefined ? o.r - w / 2 : o.x ?? 0) * u / p.w, y: (o.y ?? 0) * u / p.h, start: at + (o.from ?? 0), dur: (o.to ?? dur) - (o.from ?? 0), group })
  const moves = (o: Put): Partial<Clip> => ({ ...(o.in ? { animIn: { id: o.in[0], dur: o.in[1] } } : {}), ...(o.out ? { animOut: { id: o.out[0], dur: o.out[1] } } : {}) })
  return {
    p, hw, hh, tall, square, mx, room, out,
    /** Ligne de base des bandeaux : au-dessus des boutons des réseaux en vertical. */
    low: tall ? 36 : 31,
    X: (x: number) => (x * u) / p.w, Y: (y: number) => (y * u) / p.h,
    /** Taille voulue, réduite pour que le texte tienne en `lines` lignes. */
    fit: (text: string, size: number, font: string, lines = 1, w = room) => { const n = Math.max(...text.split('\n').map(l => Math.max(l.length / (text.includes('\n') ? 1 : lines), ...l.split(' ').map(x => x.length)))); return Math.round(Math.min(size, w / (n * (WIDE[font] ?? 0.55))) * 10) / 10 },
    text(text: string, s: Partial<TextStyle>, o: Put = {}) {
      const w = o.w ?? room, c = makeClip('text', { name: text.replace(/\s+/g, ' ').slice(0, 40), ...place(o, w), ...moves(o), ...o.clip })
      c.text = { ...TEXT_DEFAULT, ...s, text, width: Math.round((w * u / p.w) * 1000) / 1000 }
      out.push(c)
      return c
    },
    shape(type: string, w: number, h: number, s: Partial<ShapeStyle> = {}, o: Put = {}) {
      const c = makeClip('shape', { name: '', ...place(o, w), ...moves(o), ...o.clip }), d = shapeStyle(type)
      c.shape = { ...d, ...s, strokeWidth: s.strokeWidth !== undefined ? (s.strokeWidth * u) / side : d.strokeWidth, w: (w * u) / side, h: (h * u) / side }
      out.push(c)
      return c
    },
  }
}
type Kit = ReturnType<typeof kit>
const title = (id: string, cat: TitleCat, fr: string, en: string, dur: number, fn: (k: Kit) => void): TitleDef => ({
  id, fr, en, cat, make: (p, at) => { const k = kit(p, at, dur); fn(k); if (k.out.length === 1) delete k.out[0].group; for (const c of k.out) if (!c.name) c.name = L(fr, en); return k.out },
})
const FADE: Move = ['fade', 0.35]
/** Apparition d'une forme : elle grandit avec un léger dépassement. */
const grow = (t = 0, d = 0.45): Partial<Clip> => ({ scale: keys([t, 0.001, 'back'], [t + d, 1]) })
const who = () => L('Prénom Nom', 'First Last'), role = () => L('Métier ou fonction', 'Job or role')

export const TITLES: TitleDef[] = [
  // --- Ouverture ---------------------------------------------------------------
  title('open-poster', 'open', 'Grand titre', 'Big title', 4, k => {
    const t = L('La coupe\nfranche', 'The clean\ncut'), s = k.fit(t, 25, 'Anton')
    k.text(t, { font: 'Anton', weight: 400, size: s, upper: true, lineHeight: 1.08, shadow: SOFT }, { y: -3, in: ['t-rise', 0.9], out: ['t-o-rise', 0.6] })
    k.text(L('Une journée à l’atelier', 'A day at the workshop'), { size: 3.8, weight: 500, shadow: SOFT }, { y: s * 1.08 + 3, from: 0.4, in: ['t-fade', 0.7], out: FADE })
  }),
  title('open-film', 'open', 'Titre de film', 'Film title', 5, k => {
    const t = L('Le dernier été', 'The last summer'), s = k.fit(t, 14, 'Fraunces Variable', k.tall ? 2 : 1), two = k.tall ? s * 0.55 : 0
    k.text(L('un film de Prénom Nom', 'a film by First Last'), { font: 'Fraunces Variable', size: 4, weight: 500, italic: true, shadow: FINE }, { y: -s * 0.75 - two - 2.5, in: ['t-fade', 1], out: FADE })
    k.text(t, { font: 'Fraunces Variable', size: s, weight: 400, lineHeight: 1.05, letterSpacing: -0.02, shadow: FINE }, { from: 0.5, in: ['t-words-blur', 1.6], out: ['t-o-blur', 0.9] })
  }),
  title('open-place', 'open', 'Lieu et heure', 'Place and time', 4.5, k => {
    k.text(L('Lyon, quai de Saône\nMardi, 6 h 12', 'Lyon, by the river\nTuesday, 6:12 am'), { font: 'Special Elite', size: k.tall ? 5.4 : 5.8, weight: 400, color: INK, align: 'left', lineHeight: 1.62, box: plate(PALE, 0.34, 0.03, 1, true) }, { l: -k.hw + k.mx + 2, y: k.tall ? 30 : 30, w: Math.min(k.room - 4, 74), in: ['t-type', 1.6], out: ['t-o-type', 0.6] })
  }),
  title('open-tape', 'open', 'Rubans adhésifs', 'Masking tape', 4.5, k => {
    const a = L('Deux semaines', 'Two weeks'), b = L('en Bretagne', 'in Brittany'), s = k.fit(a, 13, 'Permanent Marker', 1, k.room - 14), w1 = a.length * s * 0.64 + 10, w2 = b.length * s * 0.64 + 9, st = { font: 'Permanent Marker', size: s, weight: 400, color: INK }
    k.shape('tape', w1, s * 1.45, {}, { x: -2, y: -s * 0.72, out: FADE, clip: { rot: -2.5, ...grow(0, 0.35) } })
    k.shape('tape', w2, s * 1.4, { fill: '#f2e8cc' }, { x: 5, y: s * 0.78, out: FADE, clip: { rot: 1.6, ...grow(0.25, 0.35) } })
    k.text(a, st, { x: -2, y: -s * 0.72, from: 0.2, in: ['t-type', 0.6], out: FADE, clip: { rot: -2.5 } })
    k.text(b, st, { x: 5, y: s * 0.78, from: 0.55, in: ['t-type', 0.6], out: FADE, clip: { rot: 1.6 } })
  }),
  title('open-sun', 'open', 'Affiche au soleil', 'Sun poster', 4.5, k => {
    const t = L('Plein sud', 'Due south'), s = k.fit(t, 25, 'Abril Fatface', 1), d = Math.min(k.room * 0.82, 62)
    k.shape('ellipse', d, d, { fill: ORANGE }, { y: -4, out: FADE, clip: { scale: keys([0, 0.6, 'out'], [0.9, 1, 'linear'], [4.5, 1.04]), opacity: keys([0, 0], [0.3, 1]) } })
    k.text(t, { font: 'Abril Fatface', size: s, weight: 400, color: PALE, letterSpacing: -0.01, shadow: { ...SOFT, blur: 0.3, opacity: 0.55 } }, { y: -2, from: 0.25, in: ['t-rise', 0.9], out: ['t-o-drop', 0.6] })
    k.text(L('Carnet de route, première étape', 'Travel log, first stop'), { size: 3.6, weight: 600, color: INK, box: plate(PALE, 0.5, 0.12) }, { y: d / 2 + 3, from: 0.7, in: ['t-fade', 0.6], out: FADE })
  }),
  title('open-road', 'open', 'Enseigne en arc', 'Arched sign', 4.5, k => {
    const t = L('Bonne route', 'Safe travels'), s = k.fit(t, 20, 'Lobster', 1, k.room * 0.95)
    k.text(t, { font: 'Lobster', size: s, weight: 400, color: YELLOW, curve: 24, stroke: { color: INK, width: 0.05 }, shadow: HARD(RED, 0.075) }, { y: -3, in: ['t-words-pop', 0.7], out: ['t-o-words-pop', 0.4] })
    k.shape('underline', Math.min(44, k.room * 0.6), 6, { stroke: ORANGE, strokeWidth: 1.8 }, { y: s * 0.72, from: 0.6, in: FADE, out: FADE })
  }),
  title('open-neon', 'open', 'Enseigne au néon', 'Neon sign', 5, k => {
    const t = L('Nuit blanche', 'Up all night'), n = k.tall ? 2 : 1, s = k.fit(t, 15, 'Monoton', n, k.room - 12)
    k.text(t, { font: 'Monoton', size: s, weight: 400, color: '#ffa06b', lineHeight: 1.2, box: plate('#150f0d', 0.55, 0.16, 0.88), shadow: { color: '#ff4d12', blur: 0.5, x: 0, y: 0, opacity: 1 } }, { in: ['t-neon', 1.6], out: ['t-o-neon', 0.8] })
  }),
  title('open-outline', 'open', 'Contour tracé', 'Drawn outline', 4.5, k => {
    const t = L('Sans filtre', 'No filter'), s = k.fit(t, 20, 'Archivo Black', k.tall ? 2 : 1)
    k.text(t, { font: 'Archivo Black', size: s, weight: 400, lineHeight: 1.02, letterSpacing: -0.02, shadow: SOFT }, { in: ['t-draw', 1.8], out: ['t-o-draw', 1] })
  }),
  title('open-game', 'open', 'Jeu vidéo', 'Video game', 4, k => {
    const t = L('Niveau 1', 'Level 1'), s = k.fit(t, 12, 'Press Start 2P')
    k.text(t, { font: 'Press Start 2P', size: s, weight: 400, color: YELLOW, stroke: { color: '#10131c', width: 0.07 }, shadow: HARD('#c9421f', 0.13) }, { y: -3, in: ['t-decode', 0.9], out: ['t-o-decode', 0.6] })
    k.text(L('Appuyez sur lecture', 'Press play'), { font: 'Press Start 2P', size: k.fit(L('Appuyez sur lecture', 'Press play'), 3, 'Press Start 2P'), weight: 400, stroke: { color: '#10131c', width: 0.12 } }, { y: s * 0.95 + 2, from: 0.9, out: FADE, clip: { opacity: keys([0, 1, 'hold'], [0.45, 0, 'hold'], [0.75, 1, 'hold'], [1.2, 0, 'hold'], [1.5, 1, 'hold'], [1.95, 0, 'hold'], [2.25, 1]) } })
  }),
  title('open-clap', 'open', 'Clap de début', 'Clapperboard', 3.5, k => {
    const d = Math.min(46, k.room * 0.62)
    k.shape('clap', d, d * 0.94, {}, { y: -7, out: FADE, clip: { ...grow(0, 0.4), rot: keys([0.55, 0, 'out'], [0.65, -5, 'bounce'], [1.1, 0]) } })
    k.text(L('Scène 1, prise 1', 'Scene 1, take 1'), { font: 'IBM Plex Mono', size: 5, weight: 600, shadow: SOFT }, { y: d * 0.47, from: 0.6, in: ['t-type', 0.7], out: FADE })
  }),

  // --- Bandeau d'identité ---------------------------------------------------------
  title('low-bar', 'lower', 'Filet orange', 'Orange rule', 5, k => {
    const l = -k.hw + k.mx, y = k.low
    k.shape('rect', 0.9, 13, { fill: ORANGE }, { l, y, out: FADE, clip: { ...grow(0, 0.4) } })
    k.text(who(), { size: 6.4, weight: 700, align: 'left', shadow: SOFT }, { l: l + 3.6, y: y - 2.9, w: Math.min(k.room - 4, 90), from: 0.15, in: ['t-lines', 0.7], out: ['t-o-lines', 0.5] })
    k.text(role(), { size: 3.8, weight: 500, align: 'left', shadow: SOFT }, { l: l + 3.6, y: y + 3.8, w: Math.min(k.room - 4, 90), from: 0.3, in: ['t-lines', 0.7], out: ['t-o-lines', 0.4] })
  }),
  title('low-stack', 'lower', 'Deux plaques', 'Two plates', 5, k => {
    const l = -k.hw + k.mx, y = k.low, a = 6, b = 3.7, w = Math.min(k.room - 6, 90)
    k.text(role(), { size: b, weight: 500, align: 'left', color: PALE, box: plate(INK, 0.58) }, { l: l + b * 0.58, y: y + 6.55, w, from: 0.25, in: ['t-lines', 0.6], out: ['t-o-lines', 0.45] })
    k.text(who(), { size: a, weight: 700, align: 'left', color: INK, box: plate(ORANGE, 0.36) }, { l: l + a * 0.36, y, w, in: ['t-lines', 0.6], out: ['t-o-lines', 0.55] })
  }),
  title('low-paper', 'lower', 'Étiquette papier', 'Paper label', 5, k => {
    const l = -k.hw + k.mx, y = k.low, w = Math.min(k.room - 6, 90)
    k.text(who(), { font: 'Fraunces Variable', size: 6.6, weight: 500, italic: true, align: 'left', color: INK, box: plate(PALE, 0.42, 0.04) }, { l: l + 2.8, y: y - 1, w, in: ['t-words-up', 0.7], out: ['t-o-fade', 0.5], clip: { rot: -1.2 } })
    k.text(role(), { font: 'IBM Plex Mono', size: 2.9, weight: 500, align: 'left', color: PALE, box: plate('#8a3a1d', 0.6, 0.04) }, { l: l + 6.5, y: y + 5.6, w, from: 0.35, in: ['t-type', 0.6], out: FADE, clip: { rot: -1.2 } })
  }),
  title('low-marker', 'lower', 'Crayon gras', 'Grease pencil', 5, k => {
    const l = -k.hw + k.mx, y = k.low, w = Math.min(k.room, 80), n = who()
    k.shape('underline', n.length * 7.6 * 0.6, 4.6, { stroke: ORANGE, strokeWidth: 1.5 }, { l, y: y + 5.4, from: 0.45, in: FADE, out: FADE })
    k.text(n, { font: 'Permanent Marker', size: 7.6, weight: 400, align: 'left', shadow: SOFT }, { l, y, w, in: ['t-type', 0.6], out: ['t-o-fade', 0.5] })
    k.text(role(), { size: 3.5, weight: 600, align: 'left', shadow: SOFT }, { l: l + 0.4, y: y + 10.8, w, from: 0.5, in: ['t-fade', 0.5], out: FADE })
  }),
  title('low-mono', 'lower', 'Fiche technique', 'Data card', 5, k => {
    const l = -k.hw + k.mx, w = Math.min(k.room - 4, 80)
    k.text(`${who()}\n${role()}\n${L('Ville, 2026', 'City, 2026')}`, { font: 'IBM Plex Mono', size: 3.5, weight: 500, align: 'left', lineHeight: 1.5, color: PALE, box: plate(INK, 0.7, 0, 0.9) }, { l: l + 2.5, y: k.low, w, in: ['t-decode', 0.9], out: ['t-o-decode', 0.5] })
  }),
  title('low-center', 'lower', 'Centré, sobre', 'Centred, quiet', 5, k => {
    const y = k.low
    k.text(who(), { font: 'Playfair Display Variable', size: 7, weight: 600, shadow: FINE }, { y: y - 3.4, in: ['t-words-blur', 0.9], out: ['t-o-words-blur', 0.6] })
    k.shape('rect', 12, 0.28, { fill: PALE }, { y: y + 1.9, from: 0.2, in: FADE, out: FADE })
    k.text(role(), { size: 3.6, weight: 600, shadow: FINE }, { y: y + 5, from: 0.35, in: ['t-fade', 0.6], out: FADE })
  }),
  title('low-place', 'lower', 'Lieu', 'Location', 4.5, k => {
    const l = -k.hw + k.mx, y = k.low, w = Math.min(k.room - 10, 80)
    k.shape('pin', 6.2, 8.6, { fill: ORANGE }, { l, y: y - 0.4, out: FADE, clip: { y: keys([0, k.Y(y - 9), 'bounce'], [0.7, k.Y(y - 0.4)]), opacity: keys([0, 0], [0.12, 1]) } })
    k.text(L('Marché de la Croix-Rousse', 'Croix-Rousse market'), { font: 'Space Grotesk Variable', size: k.fit(L('Marché de la Croix-Rousse', 'Croix-Rousse market'), 5.2, 'Montserrat Variable', 1, w), weight: 700, align: 'left', lineHeight: 1.1, shadow: SOFT }, { l: l + 8.6, y: y - 1.9, w, from: 0.3, in: ['t-rise', 0.7], out: ['t-o-rise', 0.5] })
    k.text(L('Lyon, France', 'Lyon, France'), { font: 'Space Grotesk Variable', size: 3.3, weight: 500, align: 'left', shadow: SOFT }, { l: l + 8.6, y: y + 3.1, w, from: 0.5, in: ['t-fade', 0.5], out: FADE })
  }),
  title('low-news', 'lower', 'Bandeau pleine largeur', 'Full-width strip', 6, k => {
    const y = k.tall ? k.low + 6 : k.hh - 11, h = 10, tag = L('En bref', 'In brief'), tw = 21, slide = (x: number, d = 0.5): Partial<Clip> => ({ x: keys([0, x - k.X(2 * k.hw + 4), 'out'], [d, x]) })
    k.shape('rect', 2 * k.hw + 2, h, { fill: INK }, { y, out: FADE, clip: slide(0, 0.6) })
    k.shape('slant', tw + 6, h, { fill: ORANGE, radius: 0.22 }, { l: -k.hw - 5, y, out: FADE, clip: slide(k.X(-k.hw - 5 + (tw + 6) / 2), 0.7) })
    k.text(tag, { font: 'Oswald Variable', size: 5, weight: 600, upper: true, color: INK }, { x: -k.hw + tw / 2 - 0.8, y, w: tw, from: 0.4, in: ['t-fade', 0.4], out: FADE })
    k.text(L('Le festival ouvre samedi à 10 h', 'The festival opens Saturday at 10'), { size: k.tall ? 3.6 : 4.4, weight: 500, align: 'left', color: PALE, lineHeight: 1.12 }, { l: -k.hw + tw + 4, y, w: 2 * k.hw - tw - 8, from: 0.55, in: ['t-words-up', 0.8], out: FADE })
  }),

  // --- Chapitre ---------------------------------------------------------------------
  title('chap-number', 'chapter', 'Grand numéro', 'Big number', 4, k => {
    const t = L('Préparer\nla matière', 'Prepare\nthe material'), s = k.tall ? 9 : 11, n = k.tall ? 34 : 42, w = 9.5 * s * 0.52, x0 = -(n * 0.4 + 5 + w) / 2
    k.text('1', { font: 'Bebas Neue', size: n, weight: 400, upper: true, color: ORANGE, align: 'right', shadow: SOFT }, { r: x0 + n * 0.4, w: n, in: ['t-rise', 0.7], out: ['t-o-rise', 0.5] })
    k.text(t, { size: s, weight: 600, align: 'left', lineHeight: 1.08, letterSpacing: -0.02, shadow: SOFT }, { l: x0 + n * 0.4 + 4, w: w + 8, from: 0.2, in: ['t-lines', 0.8], out: ['t-o-lines', 0.5] })
  }),
  title('chap-rule', 'chapter', 'Filet et titre', 'Rule and title', 4.5, k => {
    const t = L('Au petit matin', 'Early morning'), s = k.fit(t, 13, 'Fraunces Variable', 1)
    k.text(L('Chapitre deux', 'Chapter two'), { font: 'IBM Plex Mono', size: 3.6, weight: 600, shadow: FINE }, { y: -s * 0.72 - 3, in: ['t-type', 0.7], out: FADE })
    k.shape('rect', Math.min(k.room, 40), 0.3, { fill: PALE }, { y: -s * 0.72 + 1.6, from: 0.15, in: FADE, out: FADE })
    k.text(t, { font: 'Fraunces Variable', size: s, weight: 500, letterSpacing: -0.02, shadow: FINE }, { y: 2, from: 0.35, in: ['t-rise', 1], out: ['t-o-drop', 0.6] })
  }),
  title('chap-film', 'chapter', 'Pellicule', 'Film strip', 4, k => {
    const h = 30, w = 2 * k.hw + 14, t = L('Deuxième bobine', 'Second reel')
    k.shape('film', w, h, { fill: '#1d1916' }, { out: FADE, clip: { x: keys([0, k.X(w), 'out'], [0.7, k.X(3), 'linear'], [4, k.X(-3)]) } })
    k.shape('rect', w * 0.95, h * 0.655, { fill: '#e9e1cf' }, { out: FADE, clip: { x: keys([0, k.X(w), 'out'], [0.7, k.X(3), 'linear'], [4, k.X(-3)]) } })
    k.text(t, { font: 'Courier Prime', size: k.fit(t, 9, 'Courier Prime', 1), weight: 700, color: INK }, { from: 0.5, in: ['t-type', 0.8], out: FADE })
  }),
  title('chap-card', 'chapter', 'Carton plein écran', 'Full-screen card', 3.5, k => {
    const t = L('Trois jours\nplus tard', 'Three days\nlater'), s = k.fit(t, 17, 'Fraunces Variable'), all = (fill: string) => ({ fill, radius: 0 })
    k.shape('rect', 2 * k.hw + 2, 2 * k.hh + 2, all(ORANGE), { clip: { y: keys([0, 1, 'out'], [0.55, 0, 'linear'], [2.95, 0, 'in'], [3.5, -1]) } })
    k.text(t, { font: 'Fraunces Variable', size: s, weight: 500, italic: true, color: INK, lineHeight: 1.02, letterSpacing: -0.02 }, { from: 0.35, to: 3.05, in: ['t-rise', 0.8], out: ['t-o-rise', 0.5] })
  }),
  title('chap-shutter', 'chapter', 'Volet', 'Shutter', 4, k => {
    const t = L('Montage\nson et image', 'Editing\nsound and image'), s = k.fit(t, k.tall ? 13 : 16, 'Oswald Variable')
    k.text(t, { font: 'Oswald Variable', size: s, weight: 600, upper: true, align: 'left', lineHeight: 1.22, shadow: SOFT }, { l: -k.hw + k.mx, in: ['t-shutter', 1.1], out: ['t-o-shutter', 0.9] })
  }),

  // --- Citation -----------------------------------------------------------------------
  title('quote-serif', 'quote', 'Guillemet géant', 'Giant quote mark', 6, k => {
    const t = L('On ne coupe pas pour aller vite, on coupe pour que ça respire.', 'You do not cut to go faster, you cut so it can breathe.'), w = Math.min(k.room, 118), s = k.tall ? 7.4 : 8.4, l = -w / 2, n = Math.ceil((t.length * s * 0.44) / w + (k.tall || k.square ? 0.5 : 0)), h = n * s * 1.18
    k.text('“', { font: 'Abril Fatface', size: 34, weight: 400, color: ORANGE, align: 'left', lineHeight: 1, upper: true, shadow: SOFT }, { l: l - 1.5, w: 36, y: -h / 2 + 4, in: ['t-words-pop', 0.5], out: FADE })
    k.text(t, { font: 'Playfair Display Variable', size: s, weight: 600, italic: true, align: 'left', lineHeight: 1.18, shadow: FINE }, { l, w, y: 3, from: 0.2, in: ['t-words-up', 1.4], out: ['t-o-fade', 0.6] })
    k.text(who(), { size: 3.5, weight: 600, align: 'left', shadow: SOFT }, { l, w, y: h / 2 + 8.5, from: 1.1, in: ['t-fade', 0.5], out: FADE })
  }),
  title('quote-lines', 'quote', 'Lignes sur papier', 'Lines on paper', 6, k => {
    const s = k.tall ? 6 : 7, w = Math.min(k.room - 6, 100)
    k.text(L('Le meilleur raccord est celui que personne ne remarque.', 'The best cut is the one nobody notices.'), { size: s, weight: 600, color: INK, align: 'left', lineHeight: 1.42, letterSpacing: -0.01, box: plate(PALE, 0.34, 0.1, 1, true) }, { x: 0, w, y: -2, in: ['t-lines', 0.9], out: ['t-o-lines', 0.6] })
    k.text(who(), { font: 'IBM Plex Mono', size: 3, weight: 500, color: PALE, align: 'left', box: plate(INK, 0.55, 0.1) }, { l: -w / 2 - s * 0.34 + 3 * 0.55, w, y: s * (k.tall || k.square ? 2.75 : 2.1) + 2.5, from: 0.7, in: ['t-type', 0.6], out: FADE })
  }),
  title('quote-hand', 'quote', 'Bulle au crayon', 'Pencil bubble', 5, k => {
    const w = Math.min(k.room, 74), h = w * (k.tall ? 0.72 : 0.6)
    k.shape('rect', w * 0.95, h * 0.76, { fill: INK, radius: 0.42 }, { y: -h * 0.1, in: FADE, out: FADE, clip: { opacity: 0.62 } })
    k.shape('bubble-hand', w, h, { stroke: PALE, strokeWidth: 1.5 }, { in: FADE, out: FADE })
    k.text(L('Et si on gardait la première prise ?', 'What if we kept the first take?'), { font: 'Caveat Brush', size: k.tall ? 8.6 : 9, weight: 400, lineHeight: 1.02 }, { y: -h * 0.1, w: w * 0.74, from: 0.3, in: ['t-words-pop', 1], out: FADE, clip: { animLoop: { id: 't-l-boil', speed: 0.7 } } })
  }),

  // --- Compte et chiffres ----------------------------------------------------------------
  title('count-leader', 'count', 'Amorce de projection', 'Film leader', 3, k => {
    const d = Math.min(k.room, 72)
    for (const n of [3, 2, 1]) k.shape(`leader-${n}`, d, d, {}, { from: 3 - n, to: 4 - n, clip: { name: String(n) } })
  }),
  title('count-slam', 'count', 'Trois, deux, un', 'Three, two, one', 3, k => {
    ['3', '2', '1'].forEach((n, i) => k.text(n, { font: 'Anton', size: 58, weight: 400, upper: true, lineHeight: 1.1, color: [PALE, YELLOW, ORANGE][i], stroke: { color: INK, width: 0.03 }, shadow: { ...SOFT, blur: 0.2 } }, { from: i, to: i + 1, in: ['t-slam', 0.45], out: ['fade', 0.12] }))
  }),
  title('count-ring', 'count', 'Cadran', 'Dial', 5, k => {
    const d = 36
    k.shape('ellipse', d, d, { fill: INK }, { in: FADE, out: FADE, clip: { opacity: 0.85 } })
    for (let i = 0; i < 5; i++) {
      k.shape('gauge', d, d, { fill: ORANGE, stroke: '#4a4640', radius: (5 - i) / 5 }, { from: i, to: i + 1 })
      k.text(String(5 - i), { font: 'IBM Plex Mono', size: 17, weight: 600, upper: true }, { from: i, to: i + 1, w: 24, in: ['t-words-pop', 0.25] })
    }
  }),
  title('stat-count', 'count', 'Chiffre qui monte', 'Counting figure', 4.5, k => {
    const t = '12 480', s = k.fit(t, 30, 'Bebas Neue', 1)
    k.text(t, { font: 'Bebas Neue', size: s, weight: 400, upper: true, color: YELLOW, shadow: SOFT }, { y: -3, in: ['t-count', 1.6], out: ['t-o-rise', 0.5] })
    k.text(L('images collées à la main', 'frames spliced by hand'), { size: 4.4, weight: 500, shadow: SOFT }, { y: s * 0.44 + 2.5, from: 0.4, in: ['t-words-up', 0.7], out: FADE })
  }),

  // --- Générique ----------------------------------------------------------------------------
  title('credits-roll', 'credits', 'Générique défilant', 'Rolling credits', 12, k => {
    const R = (a: string, b: string) => `${a}\n${b}\n`, n = who(), s = 4.4, t = [R(L('Réalisation', 'Directed by'), n), R(L('Image', 'Photography'), n), R(L('Son', 'Sound'), n), R(L('Montage', 'Editing'), n), R(L('Musique', 'Music'), n), R(L('Avec', 'With'), `${n}\n${n}\n${n}`), L('Merci à toute l’équipe', 'Thanks to the whole team')].join('\n'), h = t.split('\n').length * s * 1.35 / 2 + 4
    k.text(t, { font: 'Fraunces Variable', size: s, weight: 500, lineHeight: 1.35, shadow: FINE }, { clip: { y: keys([0, k.Y(k.hh + h), 'linear'], [12, k.Y(-k.hh - h)]) } })
  }),
  title('credits-card', 'credits', 'Carton de générique', 'Credit card', 3.5, k => {
    k.text(L('Musique originale', 'Original music'), { size: 3.8, weight: 600, shadow: FINE }, { y: -8.5, in: ['t-fade', 0.6], out: FADE })
    k.text(who(), { font: 'Fraunces Variable', size: k.fit(who(), 10, 'Fraunces Variable'), weight: 500, letterSpacing: -0.01, shadow: FINE }, { y: 1.5, from: 0.2, in: ['t-track', 1.4], out: ['t-o-track', 0.7] })
  }),
  title('credits-end', 'credits', 'Fin', 'The end', 4.5, k => {
    k.text(L('Fin', 'The end'), { font: 'Playfair Display Variable', size: k.fit(L('Fin', 'The end'), 30, 'Playfair Display Variable'), weight: 400, italic: true, shadow: SOFT }, { in: ['t-blur', 1.6], out: ['t-o-blur', 1.2], clip: { scale: keys([0, 1, 'linear'], [4.5, 1.06]) } })
  }),

  // --- Appel à l'action -------------------------------------------------------------------------
  title('cta-button', 'action', 'Bouton cliqué', 'Clicked button', 4, k => {
    const y = k.tall ? 30 : 24, s = 6.4, w = L('Je m’abonne', 'Subscribe').length * s * 0.54
    k.text(L('Je m’abonne', 'Subscribe'), { size: s, weight: 700, color: '#ffffff', box: plate('#cf3f22', 0.72, 0.9) }, { y, out: FADE, clip: { scale: keys([0, 0.001, 'back'], [0.45, 1, 'linear'], [1.35, 1, 'out'], [1.45, 0.93, 'back'], [1.75, 1]) } })
    k.shape('cursor', 6.2, 8.8, { strokeWidth: 0.55 }, { from: 0.6, out: FADE, clip: { x: keys([0, k.X(w / 2 + 26), 'inout'], [0.7, k.X(w / 2 - 1)]), y: keys([0, k.Y(y + 20), 'inout'], [0.7, k.Y(y + 5.5)]), scale: keys([0.75, 1, 'out'], [0.85, 0.86, 'out'], [1.05, 1]), opacity: keys([0, 0], [0.2, 1]) } })
  }),
  title('cta-link', 'action', 'Lien plus bas', 'Link below', 4, k => {
    const s = k.tall ? 9 : 9.5, y = k.tall ? 8 : 8, down = k.Y(y + s * 1.05 + 9)
    k.text(L('Le lien est juste ici', 'The link is right here'), { font: 'Permanent Marker', size: s, weight: 400, lineHeight: 1.08, shadow: SOFT }, { y, w: Math.min(k.room, 76), in: ['t-words-pop', 0.8], out: ['t-o-fade', 0.5] })
    k.shape('arrow-hand-loop', 22, 16, { stroke: YELLOW, strokeWidth: 1.6 }, { x: 5, from: 0.6, in: FADE, out: FADE, clip: { rot: 22, y: keys([0, down - k.Y(3), 'inout'], [0.5, down, 'inout'], [1, down - k.Y(2), 'inout'], [1.5, down, 'inout'], [2, down - k.Y(2), 'inout'], [2.5, down]) } })
  }),
  title('cta-next', 'action', 'À suivre', 'Up next', 4, k => {
    const l = -k.hw + k.mx, y = k.low, t = L('La semaine prochaine', 'Next week'), s = Math.min(6.4, (k.room - 18) / (t.length * 0.6)), w = t.length * s * 0.6
    k.text(t, { font: 'Space Grotesk Variable', size: s, weight: 700, align: 'left', color: INK, box: plate(YELLOW, 0.5, 0.1) }, { l: l + s * 0.5, y, w: w + 4, in: ['t-rise', 0.6], out: ['t-o-rise', 0.5] })
    const x0 = l + w + s * 0.5 + 6.5
    k.shape('chevrons', 9, 5, { fill: PALE }, { x: x0, y, from: 0.4, in: FADE, out: FADE, clip: { x: keys([0, k.X(x0), 'inout'], [0.5, k.X(x0 + 2.5), 'inout'], [1, k.X(x0), 'inout'], [1.5, k.X(x0 + 2.5), 'inout'], [2, k.X(x0), 'inout'], [2.5, k.X(x0 + 2.5), 'inout'], [3, k.X(x0)]) } })
  }),

  // --- Prix ------------------------------------------------------------------------------------------
  title('price-burst', 'price', 'Éclat de remise', 'Discount burst', 4, k => {
    const d = Math.min(52, k.room * 0.72), s = d * 0.27
    k.shape('burst', d, d, { fill: RED, radius: 0.18 }, { out: FADE, clip: { scale: keys([0, 0.001, 'back'], [0.5, 1]), rot: keys([0, -40, 'out'], [0.6, -8, 'linear'], [4, 2]) } })
    k.text(L('−30 %', '−30%'), { font: 'Anton', size: s, weight: 400, upper: true, color: YELLOW }, { y: -d * 0.045, w: d, from: 0.25, in: ['t-slam', 0.5], out: FADE, clip: { rot: -8 } })
    k.text(L('jusqu’à dimanche', 'until Sunday'), { size: d * 0.075, weight: 700, color: '#ffffff' }, { x: d * 0.025, y: d * 0.18, w: d, from: 0.6, in: ['t-fade', 0.4], out: FADE, clip: { rot: -8 } })
  }),
  title('price-tag', 'price', 'Étiquette de prix', 'Price tag', 4, k => {
    const w = 46, h = 22
    k.shape('label', w, h, { fill: YELLOW }, { out: FADE, clip: { rot: keys([0, -26, 'out'], [0.45, 5, 'inout'], [0.8, -7, 'inout'], [1.1, -4]), ...grow(0, 0.35) } })
    k.text(L('19 €', '€19'), { font: 'Archivo Black', size: 13, weight: 400, upper: true, color: INK, letterSpacing: -0.03 }, { x: 4.5, y: -0.3, w: 34, from: 0.35, in: ['t-words-pop', 0.35], out: FADE, clip: { rot: -4 } })
  }),
  title('price-strike', 'price', 'Ancien et nouveau prix', 'Old and new price', 4.5, k => {
    const old = L('49 €', '€49'), now = L('29 €', '€29')
    k.text(old, { font: 'Montserrat Variable', size: 11, weight: 600, upper: true, color: GREY, shadow: SOFT }, { y: -13, in: ['t-fade', 0.4], out: FADE })
    k.shape('pencil', 32, 6, { stroke: RED, strokeWidth: 2 }, { y: -13, from: 0.7, in: FADE, out: FADE, clip: { rot: -7 } })
    k.text(now, { font: 'Montserrat Variable', size: 26, weight: 900, upper: true, letterSpacing: -0.03, shadow: SOFT }, { y: 7, from: 1, in: ['t-slam', 0.55], out: ['t-o-words-pop', 0.4] })
  }),

  // --- Avant, après -------------------------------------------------------------------------------------
  title('compare-split', 'compare', 'Écran partagé', 'Split screen', 5, k => {
    const st = (fill: string, color: string): Partial<TextStyle> => ({ size: 6, weight: 700, color, box: plate(fill, 0.55, 0.14) }), a = L('Avant', 'Before'), b = L('Après', 'After')
    if (k.tall) {
      k.shape('rect', 2 * k.hw + 2, 0.7, { fill: PALE }, { in: FADE, out: FADE })
      k.text(a, st(INK, PALE), { y: -8, in: ['t-words-pop', 0.45], out: FADE }); k.text(b, st(ORANGE, INK), { y: 8, from: 0.3, in: ['t-words-pop', 0.45], out: FADE })
    } else {
      const y = k.hh - 14
      k.shape('rect', 0.7, 2 * k.hh + 2, { fill: PALE }, { in: FADE, out: FADE })
      k.text(a, st(INK, PALE), { x: -k.hw / 2, y, w: k.hw - 6, in: ['t-words-pop', 0.45], out: FADE }); k.text(b, st(ORANGE, INK), { x: k.hw / 2, y, w: k.hw - 6, from: 0.3, in: ['t-words-pop', 0.45], out: FADE })
    }
  }),
  title('compare-turn', 'compare', 'Avant puis après', 'Before, then after', 6, k => {
    const l = -k.hw + k.mx, y = k.tall ? -k.hh + 26 : -k.hh + 16, st: Partial<TextStyle> = { font: 'Bebas Neue', weight: 400, upper: true, size: 15, align: 'left', shadow: SOFT }
    k.text(L('Avant', 'Before'), st, { l, y, to: 3, in: ['t-rise', 0.6], out: ['t-o-rise', 0.4] })
    k.text(L('Après', 'After'), { ...st, color: YELLOW }, { l, y, from: 3, in: ['t-rise', 0.6], out: ['t-o-rise', 0.4] })
  }),

  // --- Réseaux sociaux --------------------------------------------------------------------------------------
  title('social-handle', 'social', 'Nom de compte', 'Account handle', 4.5, k => {
    k.text(L('@votre.compte', '@your.account'), { font: 'Nunito Variable', size: 6, weight: 800, color: INK, box: plate('#ffffff', 0.62, 0.9) }, { y: k.low, in: ['t-words-pop', 0.5], out: ['t-o-words-pop', 0.4] })
  }),
  title('social-hook', 'social', 'Accroche', 'Hook', 3.5, k => {
    const t = L('Personne ne m’avait dit ça', 'Nobody told me this'), s = k.tall ? 10.5 : 11
    k.text(t, { font: 'Montserrat Variable', size: s, weight: 900, lineHeight: 1.06, letterSpacing: -0.02, stroke: { color: INK, width: 0.075 } }, { y: k.tall ? -26 : -16, w: Math.min(k.room, 92), in: ['t-words-pop', 0.9], out: ['t-o-words-pop', 0.4] })
  }),
  title('social-question', 'social', 'Question au public', 'Ask the audience', 5, k => {
    const w = Math.min(k.room - 8, 66)
    k.shape('rect', w + 8, 32, { fill: '#ffffff', radius: 0 }, { out: FADE, clip: grow(0, 0.4) })
    k.shape('rect', w + 8, 9.5, { fill: ORANGE, radius: 0 }, { y: -11.25, from: 0.25, in: FADE, out: FADE })
    k.text(L('Votre avis', 'Your take'), { size: 4, weight: 700, color: INK }, { y: -11.25, w, from: 0.3, in: ['t-fade', 0.4], out: FADE })
    k.text(L('Plutôt mer ou montagne ?', 'Beach or mountains?'), { size: 6.4, weight: 700, color: INK, lineHeight: 1.12, letterSpacing: -0.01 }, { y: 4.8, w, from: 0.45, in: ['t-words-up', 0.7], out: FADE })
  }),
  title('social-steps', 'social', 'Liste cochée', 'Checked list', 6, k => {
    const list = [L('Trier les rushes', 'Sort the footage'), L('Monter le son', 'Cut the sound'), L('Régler les couleurs', 'Grade the colours')], s = k.tall ? 6 : 6.4, w = Math.min(k.room - 14, 21 * s * 0.55), l = -(w + 9) / 2
    list.forEach((t, i) => {
      const y = (i - 1) * 12, from = 0.2 + i * 0.7
      k.shape('check-hand', 6, 5.4, { stroke: YELLOW, strokeWidth: 1.3 }, { l, y, from: from + 0.35, in: ['fade', 0.15], out: FADE })
      k.text(t, { size: s, weight: 600, align: 'left', shadow: SOFT }, { l: l + 9.5, w, y, from, in: ['t-rise', 0.6], out: FADE })
    })
  }),
]
export const titleById = new Map(TITLES.map(t => [t.id, t]))
