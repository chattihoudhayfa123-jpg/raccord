/** Outils automatiques qui regardent l'image. Tout se calcule sur l'appareil. */
import { useEffect, useState } from 'react'
import { Crosshair, Crop, Scissors, Waves } from 'lucide-react'
import { type Clip, type Project, end, sourceTime, val } from '../model.ts'
import { cutoutState, onCutoutState } from '../engine/cutout.ts'
import type * as V from '../engine/vision.ts'
import { edit, ops, task, toast } from '../store.ts'
import { L, plural } from '../i18n.ts'
import { Btn, Section } from './kit.tsx'

const vision = () => import('../engine/vision.ts')
const job = (signal: AbortSignal, report: (x: number) => void): V.Job => ({ signal, onProgress: report })
const asset = (p: Project, c: Clip) => p.assets.find(a => a.id === c.asset)!
const put = (label: string, id: string, fn: (c: Clip) => void) => edit(label, p => { const c = ops.find(p, id); if (c) fn(c) })

/** Chaque outil fait son travail et rend une phrase pour la personne. Servent aux boutons et à Claude. */
type Tool = (p: Project, c: Clip, o: V.Job) => Promise<string>
export const reframe: Tool = async (p, c, o) => {
  const k = await (await vision()).autoReframe(asset(p, c), c, p.w / p.h, { ...o, fps: p.fps })
  put(L('Recadrage automatique', 'Auto reframe'), c.id, x => { x.fit = k.fit; x.x = k.x; x.y = k.y; x.scale = k.scale })
  return k.faces > 0.2 ? L('Le cadre suit le visage', 'The frame follows the face') : L('Aucun visage net : le cadre suit la zone la plus marquante', 'No clear face: the frame follows the most striking area')
}
export const steady: Tool = async (p, c, o) => {
  const k = await (await vision()).stabilize(asset(p, c), c, { ...o, fps: p.fps, frame: { w: p.w, h: p.h } })
  if (k.shake < 0.05) return L('Ce plan est déjà stable.', 'This clip is already steady.')
  put(L('Stabiliser', 'Stabilise'), c.id, x => { x.x = k.x; x.y = k.y; x.rot = k.rot; x.scale = k.scale })
  return L(`Plan stabilisé, avec un zoom de ${Math.round((k.zoom - 1) * 100)} %`, `Clip steadied, with a ${Math.round((k.zoom - 1) * 100)}% zoom`)
}
/** Changements de plan d'un clip, en secondes du montage. */
export async function sceneTimes(p: Project, c: Clip, o: V.Job) {
  const v = await vision(), a = sourceTime(c, 0), b = sourceTime(c, c.dur), l = await v.detectScenes(asset(p, c), { ...o, from: Math.min(a, b), to: Math.max(a, b) })
  return l.map(t => c.start + v.localOf(c, t, p.fps)).filter(t => t > c.start + 0.1 && t < end(c) - 0.1).sort((x, y) => x - y)
}
const scenes: Tool = async (p, c, o) => {
  const at = await sceneTimes(p, c, o)
  if (!at.length) return L('Aucun changement de plan trouvé.', 'No scene change found.')
  edit(L('Couper aux changements de plan', 'Split at scene changes'), q => { for (const t of at) { const x = q.clips.find(x => x.track === c.track && t > x.start && t < end(x)); if (x) ops.split(q, t, [x.id]) } })
  return plural(at.length, L('coupe posée', 'cut added'), L('coupes posées', 'cuts added'))
}
/** Vidéo qui se trouve sous un texte ou une forme. */
export const under = (p: Project, c: Clip): Clip | undefined => { const o = (id: string) => p.tracks.findIndex(t => t.id === id); return p.clips.filter(h => h.kind === 'video' && !h.off && o(h.track) > o(c.track) && h.start < c.start + 0.05 && end(h) > c.start + 0.2).sort((a, b) => o(a.track) - o(b.track))[0] }
export const follow: Tool = async (p, c, job) => {
  const host = under(p, c)
  if (!host) return L('Il faut une vidéo sous ce clip.', 'There must be a video under this clip.')
  const v = await vision(), a = asset(p, host), h0 = Math.max(0, c.start - host.start), at = (x: number, y: number) => v.placeOf(host, h0, a, p, x, y), o = at(0, 0), i = at(1, 0), j = at(0, 1)
  // La pose du plan est affine : on l'inverse pour retrouver le point de la source sous le texte.
  const A = i.x - o.x, B = j.x - o.x, C = i.y - o.y, D = j.y - o.y, det = A * D - B * C, X = val(c.x, 0) - o.x, Y = val(c.y, 0) - o.y, x = (X * D - B * Y) / det, y = (A * Y - C * X) / det
  if (!(x > 0 && x < 1 && y > 0 && y < 1)) return L('Placez d’abord le clip sur l’objet à suivre.', 'Place the clip on the object to follow first.')
  const t = [sourceTime(host, h0), sourceTime(host, Math.min(host.dur, end(c) - host.start))], tr = await v.trackPoint(a, Math.min(...t), Math.max(...t), { x, y }, job), k = v.followKeys(tr, host, a, p, c)
  if (k.x.length < 2) return L('Cette zone est trop unie pour être suivie. Essayez un endroit avec plus de détails.', 'This area is too plain to track. Try a spot with more detail.')
  put(L('Suivre un objet', 'Track object'), c.id, q => { q.x = k.x; q.y = k.y })
  return tr.lostAt === null ? L('Le clip suit l’objet', 'The clip follows the object') : L('L’objet a été suivi jusqu’à sa disparition', 'The object was tracked until it disappeared')
}
const press = (label: string, tool: Tool, p: Project, c: Clip) => void task(label, async (r, s) => toast(await tool(p, c, job(s, r))))
export function MagicSection({ c, p }: { c: Clip; p: Project }) {
  if (c.kind === 'text' || c.kind === 'shape') { const h = under(p, c); return h ? <Section title={L('Suivi', 'Tracking')}><p className="hint">{L('Placez ce clip sur un objet de la vidéo : il le suivra.', 'Place this clip on an object in the video: it will follow it.')}</p><Btn icon={<Crosshair size={16} />} onClick={() => press(L('Suivi de l’objet', 'Tracking the object'), follow, p, c)}>{L('Suivre l’objet', 'Track object')}</Btn></Section> : null }
  if (c.kind !== 'video' || c.freeze) return null
  const a = asset(p, c), differ = a && Math.abs(a.width / a.height - p.w / p.h) > 0.02
  return <Section title={L('Automatique', 'Automatic')}><div className="stack" style={{ margin: 0 }}><Btn icon={<Crop size={16} />} disabled={!differ} title={differ ? undefined : L('Le plan a déjà le format du projet', 'The clip already matches the project format')} onClick={() => press(L('Recherche du sujet', 'Finding the subject'), reframe, p, c)}>{L('Recadrer en suivant le sujet', 'Reframe on subject')}</Btn><Btn icon={<Waves size={16} />} onClick={() => press(L('Analyse du mouvement', 'Analysing motion'), steady, p, c)}>{L('Stabiliser', 'Stabilise')}</Btn><Btn icon={<Scissors size={16} />} onClick={() => press(L('Recherche des changements de plan', 'Finding scene changes'), scenes, p, c)}>{L('Couper aux changements de plan', 'Split at scene changes')}</Btn></div></Section>
}
export function CutoutStatus() {
  const [s, setS] = useState(cutoutState)
  useEffect(() => onCutoutState(setS), [])
  return s.phase === 'loading' ? <p className="hint" role="status">{L('Chargement du détourage…', 'Loading cutout…')}</p> : s.phase === 'error' ? <p className="err" role="alert">{s.message}</p> : null
}
