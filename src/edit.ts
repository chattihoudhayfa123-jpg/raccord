/** Opérations de montage. Elles modifient le projet reçu (brouillon immer) ; aucune ne touche à l'interface. */
import { ANIMATED, EPS, type Anim, type Asset, type Clip, type Project, type Track, clamp, clipsOf, end, isVisual, mainTrack, makeClip, shiftKeys, sliceKeys, snapFrame, sourceAdvance, sourceSpan, uid } from './model.ts'

export const MIN = (p: Project) => 1 / p.fps
export const find = (p: Project, id: string) => p.clips.find(c => c.id === id)
export const track = (p: Project, id: string) => p.tracks.find(t => t.id === id)
const locked = (p: Project, c: Clip) => !!track(p, c.track)?.locked
const overlaps = (a: { start: number; dur: number }, s: number, d: number) => a.start < s + d - EPS && end(a) > s + EPS
export const isFree = (p: Project, t: string, s: number, d: number, except: string[] = []) =>
  !p.clips.some(c => c.track === t && !except.includes(c.id) && overlaps(c, s, d))
/** Une piste visuelle n'accepte que des images, une piste audio que du son. */
export const accepts = (t: Track, c: Pick<Clip, 'kind'>) => (t.type === 'visual') === isVisual(c) && !t.locked

export function addTrack(p: Project, type: Track['type'], o: Partial<Track> = {}): Track {
  const t: Track = { id: uid(), type, ...o }
  if (type === 'visual') p.tracks.splice(0, 0, t)
  else p.tracks.push(t)
  return t
}
/** Trouve (ou crée) une piste libre à cet endroit, en partant de celle qui est demandée. */
export function placeFor(p: Project, c: Pick<Clip, 'kind' | 'dur'>, start: number, prefer?: string, except: string[] = []): string {
  const list = p.tracks.filter(t => accepts(t, c) && !t.caption)
  const from = prefer ? list.findIndex(t => t.id === prefer) : -1
  const order = isVisual(c)
    ? from >= 0 ? [...list.slice(0, from + 1).reverse()] : list.filter(t => !t.main).reverse()
    : from >= 0 ? list.slice(from) : list
  return (order.find(t => isFree(p, t.id, start, c.dur, except)) ?? addTrack(p, isVisual(c) ? 'visual' : 'audio')).id
}
/** Supprime les pistes vides (sauf la principale). */
export function tidy(p: Project) {
  p.tracks = p.tracks.filter(t => t.main || t.name || p.clips.some(c => c.track === t.id))
}
/** Longueur maximale jouable d'un clip, d'après la source. */
export function maxDur(p: Project, c: Clip) {
  const a = p.assets.find(x => x.id === c.asset)
  return !a || a.kind === 'image' || c.freeze || !a.duration ? Infinity : c.ramp ? c.dur : (a.duration - c.in) / c.speed
}

/** Aimant : colle les clips de la piste principale les uns aux autres. Les clips posés au-dessus suivent leur plan. */
export function pack(p: Project, before?: Map<string, { start: number; dur: number }>) {
  const main = mainTrack(p)
  if (main.locked) return
  const moves: { a: number; b: number; d: number }[] = []
  let t = 0
  for (const c of clipsOf(p, main.id)) {
    const old = before?.get(c.id)
    if (old && Math.abs(old.start - t) > EPS) moves.push({ a: old.start, b: old.start + old.dur, d: t - old.start })
    if (Math.abs(c.start - t) > EPS) c.start = t
    t = end(c)
  }
  if (!before) return
  const moved = new Set<string>()
  for (const c of p.clips) {
    if (c.track === main.id || locked(p, c)) continue
    const old = before.get(c.id)
    if (!old || Math.abs(old.start - c.start) > EPS) continue // déplacé à la main : on n'y touche pas
    const m = moves.find(m => c.start >= m.a - EPS && c.start < m.b - EPS)
    if (m) { c.start = Math.max(0, c.start + m.d); moved.add(c.id) }
  }
  // Un clip entraîné peut en recouvrir un autre : on le monte d'une piste.
  for (const id of moved) {
    const c = find(p, id)!
    if (!isFree(p, c.track, c.start, c.dur, [id])) c.track = track(p, c.track)?.caption ? c.track : placeFor(p, c, c.start, c.track, [id])
  }
}
export const positions = (p: Project) => new Map(p.clips.map(c => [c.id, { start: c.start, dur: c.dur }]))

export function clipFromAsset(p: Project, a: Asset, o: Partial<Clip> = {}): Clip {
  return makeClip(a.kind, { asset: a.id, name: a.name, dur: a.kind === 'image' ? 4 : Math.max(MIN(p), snapFrame(a.duration - 0.5 / p.fps, p.fps)), ...o })
}
/** Ajoute un clip : à la suite sur la piste principale (insertion au point donné), ou sur une piste libre. */
export function addClip(p: Project, c: Clip, at: number, where: { track?: string; insert?: boolean; magnet?: boolean } = {}) {
  const main = mainTrack(p), t = where.track ? track(p, where.track) : undefined
  if (where.insert && isVisual(c) && !main.locked) {
    const before = positions(p), list = clipsOf(p, main.id)
    const host = list.find(x => at > x.start + EPS && at < end(x) - EPS)
    // Au milieu d'un plan : on se cale sur le bord le plus proche.
    const pos = host ? (at - host.start < host.dur / 2 ? host.start : end(host)) : list.length ? Math.min(at, Math.max(...list.map(end))) : at
    c.track = main.id
    if (where.magnet !== false) {
      for (const x of list) if (x.start >= pos - EPS) x.start += c.dur
      c.start = pos
      p.clips.push(c)
      pack(p, before)
    } else {
      c.start = snapFrame(at, p.fps)
      if (!isFree(p, main.id, c.start, c.dur)) c.track = placeFor(p, c, c.start)
      p.clips.push(c)
    }
    return c
  }
  c.start = Math.max(0, snapFrame(at, p.fps))
  c.track = t && accepts(t, c) && isFree(p, t.id, c.start, c.dur) ? t.id : placeFor(p, c, c.start, t && accepts(t, c) ? t.id : undefined)
  p.clips.push(c)
  return c
}

const groupOf = (p: Project, ids: string[]) => {
  const g = new Set(p.clips.filter(c => ids.includes(c.id) && c.group).map(c => c.group))
  return p.clips.filter(c => ids.includes(c.id) || (c.group && g.has(c.group)))
}
export const withGroup = (p: Project, ids: string[]) => groupOf(p, ids).map(c => c.id)

/** Coupe les clips sous la tête de lecture. Renvoie les identifiants des moitiés droites. */
export function split(p: Project, t: number, ids?: string[]): string[] {
  t = snapFrame(t, p.fps)
  const out: string[] = [], groups = new Map<string, string>()
  for (const c of [...p.clips]) {
    if ((ids && !ids.includes(c.id)) || locked(p, c)) continue
    const local = t - c.start
    if (local < MIN(p) - EPS || c.dur - local < MIN(p) - EPS) continue
    const right: Clip = structuredClone(plain(c))
    const span = sourceSpan(c), adv = sourceAdvance(c, local)
    right.id = uid(); right.start = t; right.dur = c.dur - local
    if (!c.freeze) { if (c.reverse) c.in += span - adv; else right.in = c.in + adv }
    if (c.ramp) {
      const u = local / c.dur, at = (x: number) => { const r = c.ramp!; let i = r.findIndex(k => k.u >= x); if (i < 0) return r[r.length - 1].s; if (i === 0) return r[0].s; const a = r[i - 1], b = r[i]; return a.s + (b.s - a.s) * (x - a.u) / (b.u - a.u || 1) }
      right.ramp = [{ u: 0, s: at(u) }, ...c.ramp.filter(k => k.u > u).map(k => ({ u: (k.u - u) / (1 - u), s: k.s }))]
      c.ramp = [...c.ramp.filter(k => k.u < u).map(k => ({ u: k.u / u, s: k.s })), { u: 1, s: at(u) }]
    }
    for (const k of ANIMATED) { const a = c[k] as Anim; if (typeof a !== 'number') { (right[k] as Anim) = sliceKeys(a, local, c.dur)!; (c[k] as Anim) = sliceKeys(a, 0, local)! } }
    c.fx?.forEach((f, i) => { if (typeof f.amount !== 'number') { right.fx![i].amount = sliceKeys(f.amount, local, c.dur)!; f.amount = sliceKeys(f.amount, 0, local)! } })
    if (c.text?.words) { right.text!.words = c.text.words.filter(w => w.t >= local - EPS).map(w => ({ ...w, t: w.t - local })); c.text.words = c.text.words.filter(w => w.t < local - EPS); if (right.text!.words.length && c.text.words.length) { right.text!.text = right.text!.words.map(w => w.w).join(' '); c.text.text = c.text.words.map(w => w.w).join(' ') } }
    c.dur = local
    // Les effets de bord restent du bon côté.
    delete c.animOut; delete right.animIn; delete right.trans; delete c.fadeOut; delete right.fadeIn
    if (c.group) { if (!groups.has(c.group)) groups.set(c.group, uid()); right.group = groups.get(c.group) }
    p.clips.push(right); out.push(right.id)
  }
  return out
}
/** Copie profonde qui accepte un brouillon immer. */
export const plain = <T>(o: T): T => JSON.parse(JSON.stringify(o))

/** Rogne un bord. edge 'l' : `t` est le nouveau début ; 'r' : la nouvelle fin. */
export function trim(p: Project, id: string, edge: 'l' | 'r', t: number, magnet = false) {
  const c = find(p, id)
  if (!c || locked(p, c)) return
  const before = positions(p), a = p.assets.find(x => x.id === c.asset)
  const bounded = !!a && a.kind !== 'image' && !c.freeze && !c.ramp
  const main = track(p, c.track)?.main && magnet
  const others = p.clips.filter(x => x.track === c.track && x.id !== id)
  t = snapFrame(t, p.fps)
  if (edge === 'l') {
    let lo = 0
    if (!main) lo = Math.max(lo, ...others.filter(x => end(x) <= c.start + EPS).map(end))
    if (bounded) lo = Math.max(lo, c.start - (c.reverse ? (a.duration - c.in - sourceSpan(c)) : c.in) / c.speed)
    if (main) lo = bounded ? c.start - (c.reverse ? a.duration - c.in - sourceSpan(c) : c.in) / c.speed : -Infinity
    if (c.ramp) lo = Math.max(lo, c.start)
    t = clamp(t, lo, end(c) - MIN(p))
    const d = t - c.start
    if (Math.abs(d) < EPS) return
    if (!c.freeze && !c.reverse) c.in = Math.max(0, c.in + (c.ramp ? sourceAdvance(c, d) : d * c.speed))
    for (const k of ANIMATED) (c[k] as Anim) = shiftKeys(c[k], -d)!
    c.fx?.forEach(f => { f.amount = shiftKeys(f.amount, -d)! })
    if (c.text?.words) c.text.words = c.text.words.map(w => ({ ...w, t: w.t - d }))
    c.start = t; c.dur -= d
    if (main) { c.start = before.get(id)!.start; pack(p, before) }
  } else {
    let hi = Infinity
    if (!main) hi = Math.min(hi, ...others.filter(x => x.start >= end(c) - EPS).map(x => x.start))
    if (bounded) hi = Math.min(hi, end(c) + (c.reverse ? c.in : a.duration - c.in - sourceSpan(c)) / c.speed)
    if (c.ramp) hi = Math.min(hi, end(c))
    t = clamp(t, c.start + MIN(p), hi)
    const d = t - end(c)
    if (Math.abs(d) < EPS) return
    if (c.reverse && !c.freeze) c.in = Math.max(0, c.in - d * c.speed)
    c.dur += d
    if (main) pack(p, before)
  }
  clampEdges(c)
}
/** Garde fondus, animations et transition à l'intérieur du clip. */
export function clampEdges(c: Clip) {
  if (c.fadeIn) c.fadeIn = Math.min(c.fadeIn, c.dur)
  if (c.fadeOut) c.fadeOut = Math.min(c.fadeOut, c.dur)
  if (c.animIn) c.animIn.dur = Math.min(c.animIn.dur, c.dur)
  if (c.animOut) c.animOut.dur = Math.min(c.animOut.dur, c.dur)
}

/** Supprime des clips. ripple : referme le trou sur leur piste. */
export function remove(p: Project, ids: string[], o: { magnet?: boolean; ripple?: boolean } = {}) {
  const gone = p.clips.filter(c => ids.includes(c.id) && !locked(p, c)), before = positions(p)
  p.clips = p.clips.filter(c => !gone.includes(c))
  if (o.ripple) for (const g of [...gone].sort((a, b) => b.start - a.start)) for (const c of p.clips) if (c.track === g.track && c.start >= end(g) - EPS) c.start -= g.dur
  if (o.magnet) pack(p, before)
  dropOrphans(p); tidy(p)
}
/** Une transition n'a de sens qu'entre deux clips qui se touchent. */
export function dropOrphans(p: Project) { for (const c of p.clips) if (c.trans && !neighbour(p, c)) delete c.trans }
export const neighbour = (p: Project, c: Clip) => p.clips.find(x => x.track === c.track && x.id !== c.id && Math.abs(end(x) - c.start) < 0.5 / p.fps)

/** Déplace des clips (glisser-déposer). `lead` est celui que l'on tient. */
export function move(p: Project, ids: string[], lead: string, start: number, toTrack: string | 'new-top' | 'new-audio' | undefined, o: { magnet?: boolean } = {}) {
  const set = groupOf(p, ids).filter(c => !locked(p, c)), l = find(p, lead)
  if (!l || !set.length) return
  const before = positions(p), main = mainTrack(p), idsAll = set.map(c => c.id)
  let d = snapFrame(start, p.fps) - l.start
  d = Math.max(d, -Math.min(...set.map(c => c.start)))
  let dest = toTrack && toTrack !== 'new-top' && toTrack !== 'new-audio' ? track(p, toTrack) : undefined
  if (toTrack === 'new-top' && isVisual(l)) dest = addTrack(p, 'visual')
  if (toTrack === 'new-audio' && !isVisual(l)) dest = addTrack(p, 'audio')
  if (dest && !accepts(dest, l)) dest = undefined
  const target = dest ?? track(p, l.track)!
  if (o.magnet && target.main && set.length === 1) {
    // Piste principale aimantée : on change l'ordre des plans.
    const wasMain = l.track === main.id, at = l.start + d, mid = wasMain && d > 0 ? at + l.dur : at
    const others = clipsOf(p, main.id).filter(c => c.id !== l.id)
    let i = others.findIndex(c => mid < c.start + c.dur / 2)
    if (i < 0) i = others.length
    l.track = main.id
    let t = 0
    others.splice(i, 0, l)
    for (const c of others) { c.start = t; t += c.dur }
    follow(p, before, main.id)
    dropOrphans(p); tidy(p)
    return
  }
  const shiftTrack = new Map<string, string>()
  if (dest && dest.id !== l.track) {
    const same = p.tracks.filter(t => t.type === dest!.type), delta = same.indexOf(dest) - same.findIndex(t => t.id === l.track)
    for (const c of set) if (isVisual(c) === isVisual(l)) { const t = same[same.findIndex(x => x.id === c.track) + delta]; shiftTrack.set(c.id, (t && accepts(t, c) ? t : dest).id) }
  }
  for (const c of set) c.start = Math.max(0, snapFrame(c.start + d, p.fps))
  for (const c of set) {
    const t = shiftTrack.get(c.id) ?? c.track
    const rest = idsAll.filter(x => x !== c.id && (shiftTrack.get(x) ?? find(p, x)!.track) !== t)
    c.track = isFree(p, t, c.start, c.dur, [c.id, ...rest]) ? t : placeFor(p, c, c.start, t, [c.id])
  }
  if (o.magnet) pack(p, before)
  dropOrphans(p); tidy(p)
}
export function follow(p: Project, before: Map<string, { start: number; dur: number }>, mainId: string) {
  const mains = clipsOf(p, mainId).filter(c => before.has(c.id)).map(c => ({ a: before.get(c.id)!.start, b: before.get(c.id)!.start + before.get(c.id)!.dur, d: c.start - before.get(c.id)!.start }))
  for (const c of p.clips) {
    if (c.track === mainId || locked(p, c)) continue
    const m = mains.find(m => c.start >= m.a - EPS && c.start < m.b - EPS)
    if (!m || Math.abs(m.d) < EPS) continue
    c.start = Math.max(0, c.start + m.d)
    if (!isFree(p, c.track, c.start, c.dur, [c.id]) && !track(p, c.track)?.caption) c.track = placeFor(p, c, c.start, c.track, [c.id])
  }
}

/** Durée à l'image près, arrondie vers le bas si l'arrondi au plus proche sortait de la source. */
function fit(p: Project, c: Clip, span: number, speed: number) {
  const a = p.assets.find(x => x.id === c.asset), n = (span / speed) * p.fps
  let f = Math.round(n)
  if (a?.duration && c.in + (f / p.fps) * speed > a.duration + EPS) f = Math.floor(n + EPS)
  const d = Math.max(1, f) / p.fps
  // Un clip d'une seule image accéléré au bout de la source : on recule son entrée.
  if (a?.duration && c.in + d * speed > a.duration) c.in = Math.max(0, a.duration - d * speed)
  return d
}
/** Change la vitesse en gardant le même passage de la source. */
export function setSpeed(p: Project, id: string, speed: number, o: { magnet?: boolean } = {}) {
  const c = find(p, id)
  if (!c || c.freeze) return
  const before = positions(p), span = sourceSpan(c), old = c.dur
  delete c.ramp
  c.speed = clamp(speed, 0.05, 20)
  c.dur = fit(p, c, span, c.speed)
  rescale(c, old); settle(p, c, before, o.magnet)
}
export function setRamp(p: Project, id: string, ramp: { u: number; s: number }[] | undefined, o: { magnet?: boolean } = {}) {
  const c = find(p, id)
  if (!c || c.freeze) return
  const before = positions(p), span = sourceSpan(c), old = c.dur
  if (ramp) c.ramp = ramp.map(k => ({ u: clamp(k.u, 0, 1), s: clamp(k.s, 0.1, 10) })).sort((a, b) => a.u - b.u)
  else delete c.ramp
  c.dur = fit(p, c, span, c.ramp ? sourceAdvance({ ...c, dur: 1 }, 1) : c.speed)
  rescale(c, old); settle(p, c, before, o.magnet)
}
function rescale(c: Clip, old: number) {
  const k = c.dur / old
  for (const n of ANIMATED) if (typeof c[n] !== 'number') (c[n] as Anim) = (c[n] as { t: number; v: number }[]).map(x => ({ ...x, t: x.t * k }))
  clampEdges(c)
}
/** Après un changement de durée : pousse ce qui suit au lieu de le recouvrir. */
function settle(p: Project, c: Clip, before: Map<string, { start: number; dur: number }>, magnet?: boolean) {
  if (magnet && track(p, c.track)?.main) return pack(p, before)
  const next = clipsOf(p, c.track).filter(x => x.id !== c.id && x.start > c.start)
  let t = end(c)
  for (const n of next) { if (n.start < t - EPS) n.start = snapFrame(t, p.fps); t = end(n) }
}

export function duplicate(p: Project, ids: string[], o: { magnet?: boolean } = {}): string[] {
  const src = p.clips.filter(c => ids.includes(c.id)).sort((a, b) => a.start - b.start)
  if (!src.length) return []
  const off = Math.max(...src.map(end)) - src[0].start
  return paste(p, src.map(plain), src[0].start + off, o)
}
/** Colle des clips copiés, le premier à l'instant `at`. */
export function paste(p: Project, clips: Clip[], at: number, o: { magnet?: boolean } = {}): string[] {
  const first = Math.min(...clips.map(c => c.start)), groups = new Map<string, string>(), out: string[] = []
  for (const s of [...clips].sort((a, b) => a.start - b.start)) {
    const c = { ...plain(s), id: uid() }
    if (c.group) { if (!groups.has(c.group)) groups.set(c.group, uid()); c.group = groups.get(c.group) }
    delete c.trans
    const t = track(p, c.track)
    if (o.magnet && t?.main) addClip(p, c, at + s.start - first, { insert: true, magnet: true })
    else if (t?.caption) { c.start = snapFrame(at + s.start - first, p.fps); if (isFree(p, t.id, c.start, c.dur)) p.clips.push(c); else { c.track = placeFor(p, c, c.start); p.clips.push(c) } }
    else addClip(p, c, at + s.start - first, { track: c.track })
    out.push(c.id)
  }
  return out
}

/** Arrêt sur image : coupe et insère l'image figée. */
export function freeze(p: Project, id: string, t: number, dur = 2, o: { magnet?: boolean } = {}) {
  const c = find(p, id)
  if (!c || c.kind !== 'video') return
  t = snapFrame(t, p.fps)
  const local = clamp(t - c.start, 0, c.dur), src = c.reverse ? c.in + sourceSpan(c) - sourceAdvance(c, local) : c.in + sourceAdvance(c, local)
  // Trop près d'un bord pour couper : l'image figée se place juste avant ou juste après.
  if (local < MIN(p) - EPS) t = c.start
  else if (c.dur - local < MIN(p) - EPS) t = end(c)
  else split(p, t, [id])
  const first = Math.abs(t - c.start) < EPS
  const f: Clip = { ...plain(c), id: uid(), start: t, dur, in: src, speed: 1, freeze: true, name: c.name }
  for (const k of ['ramp', 'reverse', 'animIn', 'animOut', 'trans', 'fadeIn', 'fadeOut'] as const) delete f[k]
  for (const k of ANIMATED) if (typeof f[k] !== 'number') (f[k] as Anim) = (f[k] as { v: number }[]).at(-1)!.v
  for (const x of p.clips) if (x.track === c.track && (first || x.id !== c.id) && x.start >= t - EPS) x.start += dur
  p.clips.push(f)
  if (o.magnet) pack(p)
  return f.id
}
/** Sépare le son d'une vidéo sur une piste audio. */
export function detachAudio(p: Project, id: string) {
  const c = find(p, id)
  if (!c || c.kind !== 'video') return
  const a: Clip = { ...makeClip('audio'), asset: c.asset, name: c.name, start: c.start, dur: c.dur, in: c.in, speed: c.speed, volume: plain(c.volume) }
  for (const k of ['ramp', 'reverse', 'fadeIn', 'fadeOut', 'pan', 'keepPitch', 'denoise', 'eq', 'voice', 'pitch', 'duck'] as const) if (c[k] !== undefined) (a as unknown as Record<string, unknown>)[k] = plain(c[k])
  a.track = placeFor(p, a, a.start)
  p.clips.push(a)
  c.muted = true
  return a.id
}
/** Coupe tout ce qui est à gauche ou à droite de la tête, sur les clips visés. */
export function trimTo(p: Project, ids: string[], t: number, side: 'l' | 'r', o: { magnet?: boolean } = {}) {
  for (const id of ids) { const c = find(p, id); if (c && t > c.start + EPS && t < end(c) - EPS) trim(p, id, side, t, o.magnet) }
}
/** Retire des passages (silences) d'un clip et recolle le reste. Intervalles en temps du projet. */
export function cutRanges(p: Project, id: string, ranges: { a: number; b: number }[], o: { magnet?: boolean } = {}) {
  const c = find(p, id)
  if (!c) return
  const tr = c.track, before = positions(p), others = new Set(p.clips.filter(x => x.id !== id).map(x => x.id))
  const mine = () => p.clips.filter(x => x.track === tr && !others.has(x.id))
  for (const r of ranges) { split(p, r.a, mine().map(x => x.id)); split(p, r.b, mine().map(x => x.id)) }
  const dead = mine().filter(x => ranges.some(r => x.start >= r.a - 0.5 / p.fps && end(x) <= r.b + 0.5 / p.fps))
  const lost = dead.reduce((s, x) => s + x.dur, 0), last = Math.max(...mine().map(end))
  p.clips = p.clips.filter(x => !dead.includes(x))
  let t = before.get(id)!.start
  for (const x of mine().sort((a, b) => a.start - b.start)) { x.start = snapFrame(t, p.fps); t = end(x) }
  if (!o.magnet || !track(p, tr)?.main) for (const x of p.clips) { if (others.has(x.id) && x.track === tr && x.start >= last - EPS) x.start -= lost }
  else pack(p, before)
  dropOrphans(p)
}
/** Points d'accroche de la timeline. */
export function snapPoints(p: Project, except: string[], playhead: number) {
  const s = new Set<number>([0, playhead])
  for (const c of p.clips) if (!except.includes(c.id)) { s.add(c.start); s.add(end(c)) }
  for (const m of p.markers) s.add(m.t)
  return [...s]
}
/** Décale la valeur d'accroche : renvoie le décalage à appliquer et le point touché. */
export function snap(points: number[], candidates: number[], tol: number): { d: number; at: number } | null {
  let best: { d: number; at: number } | null = null
  for (const c of candidates) for (const p of points) { const d = p - c; if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: p } }
  return best
}
