/** Géométrie des calques : la même pour le rendu et pour les poignées de l'interface. */
import { type Clip, type Project, val } from '../model.ts'
import { type AnimState, animById, loopById } from './fx/index.ts'

export interface Box { cx: number; cy: number; w: number; h: number; rot: number }
export interface Pose extends Box { opacity: number; blur: number; clip: [number, number, number, number]; flipX: boolean; flipY: boolean }

export const cropOf = (c: Clip) => c.crop ?? { l: 0, t: 0, r: 0, b: 0 }
/** Taille de base du calque, à l'échelle 1. Pour texte et formes, la source est déjà à la taille du cadre. */
export function baseSize(c: Clip, W: number, H: number, sw: number, sh: number): [number, number] {
  const k = cropOf(c), w = Math.max(1, sw * (1 - k.l - k.r)), h = Math.max(1, sh * (1 - k.t - k.b))
  if (c.kind === 'text' || c.kind === 'shape') return [w, h]
  if (c.fit === 'stretch') return [W, H]
  const f = c.fit === 'cover' ? Math.max(W / w, H / h) : Math.min(W / w, H / h)
  return [w * f, h * f]
}
export function boxOf(c: Clip, local: number, W: number, H: number, sw: number, sh: number): Box {
  const [w, h] = baseSize(c, W, H, sw, sh), s = Math.max(0.001, val(c.scale, local, 1))
  return { cx: W * (0.5 + val(c.x, local)), cy: H * (0.5 + val(c.y, local)), w: w * s, h: h * s, rot: val(c.rot, local) }
}
/** Position finale, animations d'entrée, de sortie et continues comprises. */
export function poseOf(c: Clip, local: number, W: number, H: number, sw: number, sh: number): Pose {
  const b = boxOf(c, local, W, H, sw, sh)
  const p: Pose = { ...b, opacity: val(c.opacity, local, 1), blur: 0, clip: [0, 0, 1, 1], flipX: !!c.flipH, flipY: !!c.flipV }
  const add = (s: AnimState) => {
    p.cx += (s.x ?? 0) * W; p.cy += (s.y ?? 0) * H; p.w *= s.sx ?? 1; p.h *= s.sy ?? 1; p.rot += s.rot ?? 0; p.opacity *= s.opacity ?? 1; p.blur += (s.blur ?? 0) * H
    if (s.clip) p.clip = [Math.max(p.clip[0], s.clip.l ?? 0), Math.max(p.clip[1], s.clip.t ?? 0), Math.min(p.clip[2], 1 - (s.clip.r ?? 0)), Math.min(p.clip[3], 1 - (s.clip.b ?? 0))]
  }
  // Les textes gèrent leurs propres animations, lettre par lettre.
  if (c.animIn && local < c.animIn.dur) { const a = animById.get(c.animIn.id); if (a) add(a.at(Math.max(0, local / c.animIn.dur), c)) }
  if (c.animOut && local > c.dur - c.animOut.dur) { const a = animById.get(c.animOut.id); if (a) add(a.at(Math.max(0, (c.dur - local) / c.animOut.dur), c)) }
  if (c.animLoop) { const a = loopById.get(c.animLoop.id); if (a) add(a.at(local * c.animLoop.speed, c)) }
  return p
}

/** Ce qui s'affiche à l'instant t : un clip, ou deux pendant une transition. Du fond vers le premier plan. */
export interface Shown { clip: Clip; local: number; other?: { clip: Clip; local: number }; p?: number }
export function shownAt(p: Project, t: number): Shown[] {
  const out: Shown[] = []
  for (let i = p.tracks.length - 1; i >= 0; i--) {
    const tr = p.tracks[i]
    if (tr.type !== 'visual' || tr.hidden) continue
    const list = p.clips.filter(c => c.track === tr.id && !c.off)
    let done = false
    for (const b of list) {
      if (!b.trans) continue
      const h = b.trans.dur / 2
      if (t < b.start - h || t >= b.start + h) continue
      const a = list.find(x => x.id !== b.id && Math.abs(x.start + x.dur - b.start) < 0.5 / p.fps)
      if (!a) continue
      out.push({ clip: a, local: t - a.start, other: { clip: b, local: t - b.start }, p: (t - b.start + h) / b.trans.dur })
      done = true
      break
    }
    if (done) continue
    const c = list.find(c => t >= c.start - 1e-6 && t < c.start + c.dur - 1e-6)
    if (c) out.push({ clip: c, local: t - c.start })
  }
  return out
}
