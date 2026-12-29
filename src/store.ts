/** État de l'application : projet, historique, sélection, panneaux. */
import { onFonts } from './engine/fonts.ts'
import { produce, setAutoFreeze } from 'immer'
import { useSyncExternalStore } from 'react'
import { type Animated, type Asset, type Clip, type Project, type TextStyle, clamp, duration, end, isKeyed, isVisual, mainTrack, makeClip, newProject, setAnim, snapFrame, uid, val } from './model.ts'
import * as E from './edit.ts'
import { Player } from './engine/player.ts'
import { MediaError, closeMedia, library, loadPeaks, openMedia, peaksOf, setPeaks } from './engine/media.ts'
import { kvGet, kvSet, listProjects, loadProject, restoreFile, saveProject, storeFile, unlock, type ProjectCard } from './storage.ts'
import { L, lang } from './i18n.ts'

setAutoFreeze(false)
export type Panel = 'media' | 'text' | 'audio' | 'captions' | 'shapes' | 'transitions' | 'effects' | 'filters' | 'claude'
export type Tab = 'image' | 'text' | 'style' | 'color' | 'cutout' | 'motion' | 'speed' | 'sound' | 'effects' | 'captions'
export type Dialog = null | { type: 'export' } | { type: 'settings' } | { type: 'shortcuts' } | { type: 'record'; mode: 'screen' | 'camera' | 'voice' } | { type: 'about' } | { type: 'silences'; clip: string } | { type: 'autocaptions' } | { type: 'confirm'; title: string; body: string; ok: string; danger?: boolean; run: () => void }
export interface Toast { id: number; text: string; kind: 'info' | 'error'; action?: { label: string; run: () => void } }
export interface Task { id: number; label: string; value: number | null; cancel?: () => void }
export interface Settings { theme: 'dark' | 'light'; previewHeight: number; volume: number; magnet: boolean; snap: boolean; captionStyle?: string; whisper?: 'tiny' | 'base' | 'small' }
interface Entry { p: Project; label: string }
export interface State {
  view: 'home' | 'editor'; project: Project | null; past: Entry[]; future: Entry[]
  sel: string[]; playing: boolean; panel: Panel; sheet: boolean; tab: Tab; blade: boolean
  pps: number; dialog: Dialog; toasts: Toast[]; tasks: Task[]; settings: Settings; clipboard: Clip[]
  /** Médias dont le fichier manque (à redonner) ou attend une autorisation. */
  missing: string[]; locked: { id: string; handle: FileSystemFileHandle }[]
  saved: 'saved' | 'saving' | 'error'; cards: ProjectCard[]; stamp: number; compare: boolean; guides: boolean; loop: boolean
  /** Raccord choisi dans la timeline : identifiant du clip de droite. */
  cut: string | null
}
const DEFAULTS: Settings = { theme: 'dark', previewHeight: 720, volume: 1, magnet: true, snap: true }
const readSettings = (): Settings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('raccord.settings') ?? '{}') } } catch { return DEFAULTS } }
let state: State = {
  view: 'home', project: null, past: [], future: [], sel: [], playing: false, panel: 'media', sheet: false, tab: 'image', blade: false, pps: 40, dialog: null, toasts: [], tasks: [],
  settings: readSettings(), clipboard: [], missing: [], locked: [], saved: 'saved', cards: [], stamp: 0, compare: false, guides: false, loop: false, cut: null,
}
const subs = new Set<() => void>()
export const get = () => state
export function set(patch: Partial<State> | ((s: State) => Partial<State>)) { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; subs.forEach(f => f()) }
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export function useStore<T>(pick: (s: State) => T): T { return useSyncExternalStore(sub, () => pick(state)) }
export const useProject = () => useStore(s => s.project)!

// --- Horloge : hors de React, elle change 60 fois par seconde. ---------------
let now = 0
const ticks = new Set<(t: number) => void>()
export const time = () => now
export const onTick = (f: (t: number) => void) => { ticks.add(f); return () => { ticks.delete(f) } }
/** Instant courant arrondi à l'image, pour les panneaux (se met à jour à l'arrêt, 10 fois par seconde en lecture). */
export function useTime() { return useSyncExternalStore(f => { let last = 0; return onTick(() => { const n = performance.now(); if (!state.playing || n - last > 100) { last = n; f() } }) }, () => (state.project ? snapFrame(now, state.project.fps) : 0)) }

export let player: Player | null = null
export function attach(canvas: HTMLCanvasElement) {
  if (player) { player.destroy(); player = null }
  player = new Player(canvas, state.project!)
  player.scene.onError = e => console.error(e)
  player.onTime = t => { now = t; ticks.forEach(f => f(t)) }
  player.onState = playing => set({ playing })
  player.setVolume(state.settings.volume)
  player.seek(now)
  const off = onFonts(() => { if (player && !player.playing) player.refresh() })
  return () => { off(); player?.destroy(); player = null }
}
export const seek = (t: number) => { const p = state.project; if (!p) return; t = clamp(snapFrame(t, p.fps), 0, duration(p)); if (player) player.seek(t); else { now = t; ticks.forEach(f => f(t)) } }
export const step = (frames: number) => { player?.pause(); seek(now + frames / state.project!.fps) }

// --- Messages ----------------------------------------------------------------
let n = 0
export function toast(text: string, o: { kind?: Toast['kind']; action?: Toast['action']; ms?: number } = {}) {
  const t: Toast = { id: ++n, text, kind: o.kind ?? 'info', action: o.action }
  set(s => ({ toasts: [...s.toasts.filter(x => x.text !== text).slice(-2), t] }))
  setTimeout(() => dismiss(t.id), o.ms ?? (o.action || t.kind === 'error' ? 8000 : 3500))
}
export const dismiss = (id: number) => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }))
export function fail(e: unknown, what = L('Une erreur est survenue.', 'Something went wrong.')) {
  if (e instanceof DOMException && e.name === 'AbortError') return
  console.error(e)
  toast(e instanceof MediaError || (e instanceof Error && /^[«“A-ZÀ-Ý].*[.»”]$/.test(e.message)) ? e.message : what, { kind: 'error' })
}
/** Tâche longue affichée en bas de l'écran, avec progression et annulation. */
export async function task<T>(label: string, run: (report: (x: number | null, label?: string) => void, signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
  const id = ++n, ctl = new AbortController(), up = (p: Partial<Task>) => set(s => ({ tasks: s.tasks.map(t => (t.id === id ? { ...t, ...p } : t)) }))
  set(s => ({ tasks: [...s.tasks, { id, label, value: null, cancel: () => ctl.abort() }] }))
  let last = 0
  try { return await run((v, l) => { const t = performance.now(); if (t - last > 80 || v === 1 || l) { last = t; up({ value: v, ...(l ? { label: l } : {}) }) } }, ctl.signal) } catch (e) { fail(e) } finally { set(s => ({ tasks: s.tasks.filter(t => t.id !== id) })) }
}

// --- Modifications -----------------------------------------------------------
let live: { base: Project; label: string } | null = null
function commit(p: Project, sel?: string[]) {
  state = { ...state, project: p, sel: (sel ?? state.sel).filter(id => p.clips.some(c => c.id === id)) }
  player?.setProject(p)
  if (now > duration(p)) seek(duration(p))
  subs.forEach(f => f())
  scheduleSave()
}
const remember = (p: Project, label: string) => { state = { ...state, past: [...state.past.slice(-199), { p, label }], future: [] } }
/** Applique une modification et l'ajoute à l'historique. */
export function edit<T>(label: string, fn: (p: Project) => T, sel?: (r: T) => string[] | undefined): T {
  endLive()
  let r!: T
  const old = state.project!, p = produce(old, d => { r = E.plain(fn(d) ?? null) as T; d.updatedAt = Date.now() })
  remember(old, label)
  commit(p, sel?.(r))
  return r
}
/** Modification continue (curseur, glisser) : repart toujours du même point, une seule entrée d'historique. */
export function editLive(label: string, fn: (p: Project) => void) {
  if (!live) live = { base: state.project!, label }
  commit(produce(live.base, d => { fn(d); d.updatedAt = Date.now() }))
}
export function endLive() { if (live) { if (live.base !== state.project) remember(live.base, live.label); live = null; subs.forEach(f => f()) } }
export function cancelLive() { if (live) { const b = live.base; live = null; commit(b) } }
export function undo() { cancelLive(); const e = state.past.at(-1); if (!e) return; state = { ...state, past: state.past.slice(0, -1), future: [...state.future, { p: state.project!, label: e.label }] }; commit(e.p) }
export function redo() { cancelLive(); const e = state.future.at(-1); if (!e) return; state = { ...state, future: state.future.slice(0, -1), past: [...state.past, { p: state.project!, label: e.label }] }; commit(e.p) }

export const selected = (s = state) => (s.project ? s.project.clips.filter(c => s.sel.includes(c.id)) : [])
export const useSelected = () => { const p = useProject(), sel = useStore(s => s.sel); return p.clips.filter(c => sel.includes(c.id)) }
export function select(ids: string[], add = false) {
  const p = state.project!, all = E.withGroup(p, ids), sel = add ? (ids.every(i => state.sel.includes(i)) ? state.sel.filter(i => !all.includes(i)) : [...new Set([...state.sel, ...all])]) : all
  const c = p.clips.find(x => x.id === sel[0]), tabs = c ? tabsFor(c) : []
  set({ sel, cut: null, tab: tabs.includes(state.tab) ? state.tab : (tabs[0] ?? state.tab) })
}
export function tabsFor(c: Clip): Tab[] {
  if (c.kind === 'audio') return ['sound', 'speed']
  if (c.kind === 'text') return c.caption ? ['captions', 'text', 'image', 'motion'] : ['text', 'image', 'motion', 'effects']
  if (c.kind === 'shape') return ['style', 'image', 'motion', 'effects']
  if (c.kind === 'adjust') return ['color', 'effects', 'image']
  return ['image', 'color', 'cutout', 'motion', ...(c.kind === 'video' ? (['speed', 'sound'] as Tab[]) : []), 'effects']
}
/** Règle une propriété animable à l'instant courant, sur toute la sélection. */
export function setProp(label: string, key: Animated, v: number | ((old: number) => number), ids = state.sel, isLive = true) {
  const t = now, fn = (p: Project) => { for (const c of p.clips) if (ids.includes(c.id)) { const local = clamp(t - c.start, 0, c.dur), old = val(c[key], local, 1); c[key] = setAnim(c[key], local, typeof v === 'function' ? v(old) : v, p.fps) } }
  if (isLive) editLive(label, fn); else edit(label, fn)
}
export function patch(label: string, fn: (c: Clip, p: Project) => void, ids = state.sel, isLive = false) {
  const f = (p: Project) => { for (const c of p.clips) if (ids.includes(c.id)) fn(c, p) }
  if (isLive) editLive(label, f); else edit(label, f)
}
/** Active ou retire l'image clé à la tête de lecture. */
export function toggleKey(key: Animated, id = state.sel[0]) {
  const t = now
  edit(L('Image clé', 'Keyframe'), p => {
    const c = E.find(p, id)!, local = clamp(snapFrame(t - c.start, p.fps), 0, c.dur), a = c[key]
    if (!isKeyed(a)) { c[key] = [{ t: local, v: a, e: 'inout' }]; return }
    const i = a.findIndex(k => Math.abs(k.t - local) < 0.5 / p.fps)
    if (i < 0) c[key] = setAnim(a, local, val(a, local), p.fps)
    else { const rest = a.filter((_, j) => j !== i); c[key] = rest.length ? rest : a[i].v }
  })
}

// --- Commandes ---------------------------------------------------------------
const opt = () => ({ magnet: state.settings.magnet })
export const cmd = {
  split() { const ids = state.sel.filter(id => { const c = E.find(state.project!, id); return c && now > c.start && now < end(c) }); const r = edit(L('Couper', 'Split'), p => E.split(p, now, ids.length ? ids : undefined), r => (ids.length && r.length ? r : undefined)); if (!r.length) { undo(); toast(L('Placez la tête de lecture au milieu d’un clip.', 'Move the playhead inside a clip.')) } },
  remove(ripple = false) { if (!state.sel.length) return; edit(L('Supprimer', 'Delete'), p => E.remove(p, state.sel, { ...opt(), ripple }), () => []) },
  duplicate() { if (state.sel.length) edit(L('Dupliquer', 'Duplicate'), p => E.duplicate(p, state.sel, opt()), r => r) },
  copy() { const c = selected(); if (c.length) { set({ clipboard: c.map(E.plain) }); toast(c.length > 1 ? L(`${c.length} clips copiés`, `${c.length} clips copied`) : L('Clip copié', 'Clip copied')) } },
  cut() { cmd.copy(); cmd.remove() },
  paste() { const c = state.clipboard.filter(c => !c.asset || state.project!.assets.some(a => a.id === c.asset)); if (c.length) edit(L('Coller', 'Paste'), p => E.paste(p, c, now, opt()), r => r) },
  /** Colle seulement l'apparence : couleurs, effets, animations, son. */
  pasteLook() {
    const s = state.clipboard[0]
    if (!s || !state.sel.length) return
    patch(L('Coller les réglages', 'Paste attributes'), c => {
      if (isVisual(s) && isVisual(c)) for (const k of ['x', 'y', 'scale', 'rot', 'opacity', 'blend', 'radius', 'border', 'shadow', 'adjust', 'filter', 'fx', 'mask', 'animIn', 'animOut', 'animLoop', 'fit'] as const) { const v = s[k]; if (v === undefined) delete (c as unknown as Record<string, unknown>)[k]; else (c as unknown as Record<string, unknown>)[k] = E.plain(v) }
      if (s.text && c.text) { const { text: _t, words: _w, ...look } = E.plain(s.text); Object.assign(c.text, look) }
      if (!isVisual(s) || c.kind === 'video') for (const k of ['volume', 'eq', 'voice', 'denoise', 'pan'] as const) if (s[k] !== undefined) (c as unknown as Record<string, unknown>)[k] = E.plain(s[k])
      E.clampEdges(c)
    })
  },
  selectAll() { set({ sel: state.project!.clips.map(c => c.id) }) },
  trimTo(side: 'l' | 'r') { const ids = state.sel.length ? state.sel : state.project!.clips.filter(c => now > c.start && now < end(c)).map(c => c.id); const p0 = state.project!, at = side === 'l' && state.settings.magnet ? Math.min(...ids.map(i => E.find(p0, i)!.start)) : null; edit(L('Rogner', 'Trim'), p => E.trimTo(p, ids, now, side, opt())); if (at !== null && Number.isFinite(at)) seek(at) },
  freeze() { const c = selected().find(c => c.kind === 'video') ?? state.project!.clips.find(c => c.kind === 'video' && now >= c.start && now < end(c)); if (c) edit(L('Arrêt sur image', 'Freeze frame'), p => E.freeze(p, c.id, now, 2, opt()), r => (r ? [r] : undefined)) },
  detach() { for (const c of selected()) if (c.kind === 'video') edit(L('Séparer le son', 'Detach audio'), p => E.detachAudio(p, c.id), r => (r ? [r] : undefined)) },
  group() { const id = uid(); patch(L('Grouper', 'Group'), c => { c.group = id }) },
  ungroup() { patch(L('Dégrouper', 'Ungroup'), c => { delete c.group }) },
  reverse() { patch(L('Inverser', 'Reverse'), c => { if (c.kind === 'video' || c.kind === 'audio') c.reverse = !c.reverse }) },
  toggleOff() { patch(L('Activer ou désactiver', 'Enable or disable'), c => { c.off = !c.off }) },
  marker() { edit(L('Repère', 'Marker'), p => { const i = p.markers.findIndex(m => Math.abs(m.t - now) < 0.5 / p.fps); if (i >= 0) p.markers.splice(i, 1); else p.markers.push({ id: uid(), t: snapFrame(now, p.fps), name: '', color: '#f0803c' }) }) },
  jump(dir: 1 | -1) { const p = state.project!, pts = [...new Set([0, duration(p), ...p.clips.flatMap(c => [c.start, end(c)]), ...p.markers.map(m => m.t)])].sort((a, b) => a - b); const t = dir > 0 ? pts.find(x => x > now + 1e-3) : pts.findLast(x => x < now - 1e-3); if (t !== undefined) seek(t) },
  play() { void player?.toggle() },
  addText(style: Partial<TextStyle> = {}) { const c = makeClip('text', { name: L('Titre', 'Title'), dur: 3 }); c.text = { ...c.text!, text: L('Votre texte', 'Your text'), ...style }; addClips([c], L('Ajouter un titre', 'Add title')); set({ tab: 'text' }) },
  addAdjust() { addClips([makeClip('adjust', { name: L('Réglage global', 'Adjustment layer'), dur: 5 })], L('Ajouter un calque de réglage', 'Add adjustment layer')) },
}
/** Pose des clips préparés, à la tête de lecture, au premier plan. */
export function addClips(clips: Clip[], label: string, at = now) {
  const first = Math.min(...clips.map(c => c.start)), g = clips.length > 1 ? uid() : undefined
  edit(label, p => { for (const c of [...clips].sort((a, b) => a.start - b.start)) E.addClip(p, { ...E.plain(c), ...(g ? { group: g } : {}) }, at + c.start - first); return null }, () => clips.map(c => c.id))
  select(clips.map(c => c.id))
}
/** Ajoute un média au montage : sur la piste principale s'il est visuel, sinon sur une piste son. */
export function addAsset(id: string, at?: number, where: { track?: string; insert?: boolean } = {}) {
  const a = state.project!.assets.find(x => x.id === id)
  if (!a) return
  const p0 = state.project!, first = !p0.clips.some(c => isVisual(c))
  const insert = where.insert ?? (a.kind !== 'audio' && !where.track)
  const r = edit(L('Ajouter au montage', 'Add to timeline'), p => {
    // Le premier plan donne son format au projet tant que rien n'a été choisi.
    if (first && a.width && a.kind === 'video' && !p.fixed) { adopt(p, a) }
    const t = at ?? (insert ? now : now), c = E.clipFromAsset(p, a)
    return E.addClip(p, c, t, { track: where.track, insert, magnet: state.settings.magnet }).id
  }, r => [r])
  select([r])
  return r
}
function adopt(p: Project, a: Asset) {
  const r = a.width / a.height, best = [[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350], [1440, 1080]].sort((x, y) => Math.abs(Math.log(x[0] / x[1] / r)) - Math.abs(Math.log(y[0] / y[1] / r)))[0]
  p.w = best[0]; p.h = best[1]
  if (a.fps >= 48) p.fps = a.fps > 55 ? 60 : 50; else if (Math.abs(a.fps - 25) < 0.5) p.fps = 25; else if (Math.abs(a.fps - 24) < 0.5) p.fps = 24; else p.fps = 30
}
export type Incoming = { file: File; handle?: FileSystemFileHandle }
/** Importe des fichiers dans la bibliothèque, puis éventuellement dans le montage. */
export async function importFiles(list: Incoming[], o: { place?: boolean; at?: number; track?: string } = {}): Promise<Asset[]> {
  const out: Asset[] = []
  for (const { file, handle } of list) {
    try {
      const dup = state.project!.assets.find(a => a.name === file.name && a.size === file.size && library.has(a.id))
      const a = dup ?? (await openMedia(file))
      out.push(a)
      if (!dup) {
        set(s => ({ project: produce(s.project!, d => { d.assets.push(a) }) }))
        // L'import n'est pas une étape d'annulation : le média reste dans la bibliothèque.
        state.past = state.past.map(e => ({ ...e, p: { ...e.p, assets: [...e.p.assets, a] } }))
        player?.setProject(state.project!); scheduleSave()
        void storeFile(a, file, handle).then(ok => { if (!ok) toast(L(`Plus assez de place pour garder « ${a.name} ». Il faudra le redonner à la prochaine ouverture.`, `Not enough space to keep “${a.name}”. You will need to provide it again next time.`), { kind: 'error' }) })
        if (a.hasAudio) void loadPeaks(a, bump).then(() => { const k = peaksOf(a.id); if (k) void kvSet('peaks:' + a.id, k.data).catch(() => {}) })
      }
      if (o.place) { const id = addAsset(a.id, o.at, { track: o.track }); if (id && o.at !== undefined) { const c = E.find(state.project!, id); if (c) o.at = end(c) } }
    } catch (e) { fail(e, L(`Impossible d’ouvrir « ${file.name} ».`, `Could not open “${file.name}”.`)) }
  }
  return out
}
/** Provoque un nouveau dessin des formes d'onde et vignettes. */
export const bump = () => set(s => ({ stamp: s.stamp + 1 }))

export function removeAsset(id: string) {
  edit(L('Retirer le média', 'Remove media'), p => { E.remove(p, p.clips.filter(c => c.asset === id).map(c => c.id), opt()); p.assets = p.assets.filter(a => a.id !== id) })
}

// --- Projets -----------------------------------------------------------------
let timer = 0
function scheduleSave() { if (!state.project) return; if (state.saved !== 'saving') state = { ...state, saved: 'saving' }; clearTimeout(timer); timer = window.setTimeout(() => void save(), 700) }
export async function save() {
  clearTimeout(timer)
  const p = state.project
  if (!p) return
  try { await saveProject(p, { duration: duration(p), poster: await poster() }); set({ saved: 'saved' }) } catch (e) { console.error(e); set({ saved: 'error' }) }
}
async function poster(): Promise<Blob | undefined> {
  const c = player?.scene.gl.canvas
  if (!c?.width || state.playing || !state.project?.clips.length) return
  const k = 320 / Math.max(c.width, c.height), o = new OffscreenCanvas(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k)))
  o.getContext('2d')!.drawImage(c, 0, 0, o.width, o.height)
  return o.convertToBlob({ type: 'image/jpeg', quality: 0.7 })
}
export async function refreshCards() { set({ cards: await listProjects().catch(() => []) }) }
export function open(p: Project) {
  now = 0
  set({ project: p, view: 'editor', past: [], future: [], sel: [], missing: [], locked: [], dialog: null, sheet: false, panel: 'media' })
  void reopen(p)
}
export function create(o: Partial<Project> = {}) { const p = newProject({ name: L('Sans titre', 'Untitled'), ...o }); open(p); return p }
export async function openSaved(id: string) { const p = await loadProject(id); if (p) open(p); else toast(L('Ce projet est introuvable.', 'This project could not be found.'), { kind: 'error' }) }
/** Rouvre les fichiers du projet ; signale ceux qui manquent. */
async function reopen(p: Project) {
  for (const a of p.assets) {
    if (library.has(a.id)) continue
    const r = await restoreFile(a.id)
    if (state.project?.id !== p.id) return
    if (r && 'file' in r) await relink(a, r.file)
    else if (r) set(s => ({ locked: [...s.locked, { id: a.id, handle: r.locked }] }))
    else set(s => ({ missing: [...s.missing, a.id] }))
  }
}
async function relink(a: Asset, file: Blob) {
  try {
    await openMedia(file, a.id, a)
    const k = await kvGet<Uint8Array>('peaks:' + a.id).catch(() => undefined)
    if (k) setPeaks(a.id, k); else if (a.hasAudio) void loadPeaks(a, bump)
    set(s => ({ missing: s.missing.filter(x => x !== a.id), locked: s.locked.filter(x => x.id !== a.id) }))
    player?.scene.forget(state.project!.clips.filter(c => c.asset === a.id).map(c => c.id)); player?.refresh(); bump()
  } catch (e) { set(s => ({ missing: [...new Set([...s.missing, a.id])] })); console.error(e) }
}
export async function unlockAll() { for (const { id, handle } of [...state.locked]) { const f = await unlock(handle), a = state.project!.assets.find(x => x.id === id); if (f && a) await relink(a, f); else set(s => ({ locked: s.locked.filter(x => x.id !== id), missing: [...s.missing, id] })) } }
/** Redonne un fichier manquant. */
export async function replaceFile(id: string, file: File, handle?: FileSystemFileHandle) { const a = state.project!.assets.find(x => x.id === id); if (a) { await storeFile(a, file, handle); await relink(a, file) } }
export async function leave() {
  player?.pause(); await save()
  const ids = state.project?.assets.map(a => a.id) ?? []
  set({ view: 'home', project: null, sel: [], past: [], future: [] })
  ids.forEach(closeMedia)
  void refreshCards()
}
export function setSettings(s: Partial<Settings>) {
  const settings = { ...state.settings, ...s }
  localStorage.setItem('raccord.settings', JSON.stringify(settings)); set({ settings })
  document.documentElement.dataset.theme = settings.theme
  if (s.volume !== undefined) player?.setVolume(s.volume)
}
document.documentElement.dataset.theme = state.settings.theme
document.documentElement.lang = lang
export { E as ops, mainTrack }
