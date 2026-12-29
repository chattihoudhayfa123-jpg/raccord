/**
 * Ce que Claude peut faire dans Raccord. Les descriptions sont dans claude/server/tools.json, partagées avec le serveur local.
 * Tout ce qui arrive ici vient d'un modèle : chaque valeur est contrôlée et bornée avant de toucher au projet.
 */
import defs from '../../claude/server/tools.json'
import { type Anim, type Clip, type Ease, type Project, type TextStyle, RATIOS, clamp, duration, end, hasSound, mainTrack, makeClip, snapFrame, uid } from '../model.ts'
import { ANIMS, EFFECTS, FILTERS, TRANSITIONS } from '../engine/fx/index.ts'
import { TEXT_IN, TEXT_OUT } from '../engine/text-anims.ts'
import { SHAPES, shapeClip } from '../engine/shapes.ts'
import { FONTS } from '../engine/fonts.ts'
import { TITLES, titleById } from '../presets/titles.ts'
import { CAPTION_STYLES, applyCaptionStyle } from '../presets/captions.ts'
import { SHORT, optionsFor, replaceInClips, toCaptions, toClips } from '../engine/captions.ts'
import { measure } from '../engine/dsp.ts'
import { pcm } from '../engine/media.ts'
import { renderMix } from '../engine/audio.ts'
import type { Format } from '../engine/export.ts'
import { create, edit, get, importFiles, open, ops, refreshCards, save, setSettings, set, undo } from '../store.ts'
import { loadProject } from '../storage.ts'
import { sourceTime } from '../model.ts'
import { L } from '../i18n.ts'
import { follow, reframe, sceneTimes, steady } from '../ui/Magic.tsx'
import { putCaptions } from '../ui/Words.tsx'
import { makeSound } from '../ui/Panels.tsx'
import { sheet } from './look.ts'
import { lines, needModel, onTimeline, speech, type Said } from './speech.ts'
import { SKILLS, skillList } from './skills.ts'

export interface ToolDef { name: string; description: string; input_schema: { type: 'object'; [k: string]: unknown }; readOnly: boolean }
export const TOOLS = defs.shared as unknown as ToolDef[]
export interface Result { text: string; image?: string }
export interface Ctx { signal: AbortSignal; report: (x: number) => void; /** Rend le film et le range ; renvoie une phrase. */ save?: (o: ExportAsk, report: (x: number) => void, signal: AbortSignal) => Promise<string> }
export interface ExportAsk { name: string; format: Format; height: number; quality: 'low' | 'medium' | 'high' | 'max'; from?: number; to?: number }
type In = Record<string, unknown>

// --- Contrôles ---------------------------------------------------------------
class Bad extends Error {}
const no = (m: string): never => { throw new Bad(m) }
const num = (v: unknown, name: string, lo = -1e6, hi = 1e6): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : no(`${name} must be a number.`))
const opt = (v: unknown, name: string, lo?: number, hi?: number) => (v === undefined || v === null ? undefined : num(v, name, lo, hi))
const str = (v: unknown, name: string, max = 4000): string => (typeof v === 'string' ? v.slice(0, max) : no(`${name} must be text.`))
const hex = (v: unknown, name = 'color'): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : no(`${name} must look like #rrggbb.`))
const list = (v: unknown, name: string, max = 500): unknown[] => (Array.isArray(v) && v.length ? v.slice(0, max) : no(`${name} must be a non-empty list.`))
const obj = (v: unknown, name: string): In => (v && typeof v === 'object' && !Array.isArray(v) ? (v as In) : no(`${name} must be an object.`))
const one = <T extends string>(v: unknown, name: string, of: readonly T[]): T => (of.includes(v as T) ? (v as T) : no(`${name} must be one of: ${of.join(', ')}.`))
const EASES: Ease[] = ['linear', 'in', 'out', 'inout', 'hold', 'back', 'bounce']
function anim(v: unknown, name: string, lo: number, hi: number): Anim {
  if (!Array.isArray(v)) return num(v, name, lo, hi)
  const k = list(v, name).map(q => { const o = obj(q, name); return { t: num(o.t, name + '.t', 0), v: num(o.v, name + '.v', lo, hi), e: o.e === undefined ? ('inout' as Ease) : one(o.e, name + '.e', EASES) } }).sort((a, b) => a.t - b.t)
  return k.length === 1 ? k[0].v : k
}
interface Named { id: string; fr: string; en: string }
function pickId<T extends Named>(all: readonly T[], id: unknown, what: string): T {
  const q = String(id).toLowerCase(), hit = all.find(x => x.id === id) ?? all.find(x => x.en.toLowerCase() === q || x.fr.toLowerCase() === q)
  if (hit) return hit
  const near = all.filter(x => q.length > 2 && `${x.id} ${x.en} ${x.fr}`.toLowerCase().includes(q.slice(0, 4))).slice(0, 6).map(x => x.id)
  return no(`Unknown ${what} "${String(id).slice(0, 60)}".${near.length ? ` Close: ${near.join(', ')}.` : ''} Use catalog to list them.`)
}
const project = (): Project => get().project ?? no('No project is open. Use project with do: new.')
const r2 = (n: number) => Math.round(n * 100) / 100

// --- Lecture -----------------------------------------------------------------
function brief(p: Project, c: Clip) {
  const o: In = { id: c.id, kind: c.kind, name: c.name, start: r2(c.start), end: r2(end(c)) }
  if (c.asset) { o.asset = c.asset; if (c.kind !== 'image') o.source = [r2(sourceTime(c, 0)), r2(sourceTime(c, c.dur))] }
  if (c.text) o.text = c.text.text
  if (c.shape) o.shape = c.shape.type
  if (c.speed !== 1 || c.ramp) o.speed = c.ramp ? 'ramp' : r2(c.speed)
  if (c.trans) o.transition = c.trans.id
  if (c.filter) o.filter = c.filter.id
  if (c.fx?.length) o.effects = c.fx.map(f => f.id)
  if (typeof c.volume === 'number' ? c.volume !== 1 : true) o.volume = typeof c.volume === 'number' ? r2(c.volume) : 'keyframes'
  for (const k of ['off', 'muted', 'reverse', 'freeze', 'duck', 'group'] as const) if (c[k]) o[k] = c[k]
  if (hasSound(p, c)) o.sound = true
  return o
}
function state(full = false): string {
  const p = project(), caps = p.clips.filter(c => c.caption)
  return JSON.stringify({
    project: { id: p.id, name: p.name, size: `${p.w}x${p.h}`, fps: p.fps, duration: r2(duration(p)), background: p.bg.type === 'blur' ? 'blur' : p.bg.color },
    tracks: p.tracks.filter(t => !t.caption).map(t => ({ id: t.id, type: t.main ? 'main' : t.type, ...(t.locked ? { locked: true } : {}), ...(t.hidden || t.muted ? { hidden: true } : {}), clips: ops.plain(p.clips.filter(c => c.track === t.id).sort((a, b) => a.start - b.start)).map(c => (full ? { ...c, words: undefined } : brief(p, c))) })),
    ...(caps.length ? { captions: { count: caps.length, first: caps[0].text?.text, from: r2(Math.min(...caps.map(c => c.start))), to: r2(Math.max(...caps.map(end))) } } : {}),
    media: p.assets.map(a => ({ id: a.id, kind: a.kind, name: a.name, ...(a.kind !== 'image' ? { duration: r2(a.duration) } : {}), ...(a.width ? { size: `${a.width}x${a.height}` } : {}), ...(a.kind === 'video' ? { fps: r2(a.fps), sound: a.hasAudio } : {}), ...(get().missing.includes(a.id) ? { missing: true } : {}) })),
    ...(p.markers.length ? { markers: p.markers.slice(0, 200).map(m => [r2(m.t), m.name]) } : {}), selected: get().sel,
  }, null, 1)
}
async function sounds() { return (await import('../engine/sfx.ts')).SFX }
async function catalog(kind: string, query = ''): Promise<string> {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean), row = (x: Named & { cat?: string }, more = '') => `${x.id} | ${x.en}${x.cat ? ` | ${x.cat}` : ''}${more}`
  const all: Record<string, () => string[] | Promise<string[]>> = {
    titles: () => TITLES.map(t => row(t, ` | lines: ${JSON.stringify(t.make(project(), 0).filter(c => c.text).map(c => c.text!.text))}`)),
    transitions: () => TRANSITIONS.map(x => row(x)), filters: () => FILTERS.map(x => row(x)), effects: () => EFFECTS.map(x => row(x)), clip_animations: () => ANIMS.map(x => row(x)),
    text_animations: () => [...TEXT_IN.map(x => 'in: ' + row(x)), ...TEXT_OUT.map(x => 'out: ' + row(x))],
    caption_styles: () => CAPTION_STYLES.map(x => row(x, x.short ? ' | word by word, for vertical' : '')),
    sounds: async () => (await sounds()).map(x => row(x, ` | ${r2(x.dur)} s${x.bpm ? ` | loop ${x.bpm} BPM` : ''}`)),
    shapes: () => SHAPES.map(x => row(x)), fonts: () => FONTS.map(f => `${f.id} | ${f.cat}`),
  }
  const get1 = all[kind] ?? no(`kind must be one of: ${Object.keys(all).join(', ')}.`), l = (await get1()).filter(x => q.every(w => x.toLowerCase().includes(w)))
  return l.join('\n') || 'Nothing matches. Call again without query.'
}
const clipOf = (p: Project, id: unknown): Clip => p.clips.find(c => c.id === id) ?? no(`No clip "${String(id).slice(0, 40)}". Ids change after a cut: call state.`)
async function talking(p: Project) { const own = new Set((await sounds()).flatMap(s => [`${s.fr}.wav`, `${s.en}.wav`])); return p.clips.filter(c => hasSound(p, c) && !c.muted && !c.off && !c.duck && !c.reverse && !own.has(p.assets.find(a => a.id === c.asset)?.name ?? '')) }
async function timelineWords(p: Project, i: In, x: Ctx): Promise<{ words: Said[]; join: string }> {
  const src = await talking(p), lang = i.language === undefined ? 'auto' : str(i.language, 'language', 8), ids = [...new Set(src.map(c => c.asset!))], words: Said[] = []
  if (!ids.length) return { words, join: ' ' }
  await needModel(i.allow_download === true)
  let join = ' '
  for (const [n, id] of ids.entries()) { const t = await speech(p, id, lang, { signal: x.signal, report: v => x.report((n + v) / ids.length) }); if (t.words.length) join = t.join; for (const c of src) if (c.asset === id) words.push(...onTimeline(c, t.words, p.fps)) }
  return { words: words.sort((a, b) => a.t - b.t), join }
}
async function soundOf(c: Clip) { const a = sourceTime(c, 0), b = sourceTime(c, c.dur); return { lo: Math.min(a, b), data: await pcm(c.asset!, Math.min(a, b), Math.max(a, b)) } }

// --- Modifications -------------------------------------------------------------
function text(v: unknown): Partial<TextStyle> {
  const i = obj(v, 'text'), o: Partial<TextStyle> = {}
  if (i.text !== undefined) o.text = str(i.text, 'text')
  if (i.font !== undefined) { const f = String(i.font).toLowerCase(); o.font = (FONTS.find(x => x.id.toLowerCase() === f || x.name.toLowerCase() === f) ?? no(`Unknown font "${f}". Use catalog fonts.`)).id }
  if (i.size !== undefined) o.size = num(i.size, 'size', 1, 60)
  if (i.weight !== undefined) o.weight = num(i.weight, 'weight', 100, 900)
  if (i.color !== undefined) o.color = hex(i.color)
  if (i.align !== undefined) o.align = one(i.align, 'align', ['left', 'center', 'right'])
  if (i.lineHeight !== undefined) o.lineHeight = num(i.lineHeight, 'lineHeight', 0.6, 3)
  if (i.letterSpacing !== undefined) o.letterSpacing = num(i.letterSpacing, 'letterSpacing', -0.2, 1)
  if (i.width !== undefined) o.width = num(i.width, 'width', 0.05, 1)
  if (i.italic !== undefined) o.italic = !!i.italic
  if (i.upper !== undefined) o.upper = !!i.upper
  if (i.stroke !== undefined) { if (i.stroke === null) o.stroke = null; else { const s = obj(i.stroke, 'stroke'); o.stroke = { color: hex(s.color), width: num(s.width, 'stroke.width', 0, 1) } } }
  if (i.box !== undefined) { if (i.box === null) o.box = null; else { const b = obj(i.box, 'box'); o.box = { color: hex(b.color), opacity: num(b.opacity, 'box.opacity', 0, 1), pad: opt(b.pad, 'pad', 0, 1) ?? 0.3, radius: opt(b.radius, 'radius', 0, 1) ?? 0.1, perLine: !!b.perLine } } }
  return o
}
const COLORS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'saturation', 'vibrance', 'hue', 'fade', 'sharpen', 'clarity', 'vignette', 'grain'] as const
function apply(p: Project, c: Clip, i: In, magnet: boolean) {
  for (const [k, lo, hi] of [['x', -3, 3], ['y', -3, 3], ['scale', 0.01, 20], ['rot', -3600, 3600], ['opacity', 0, 1], ['volume', 0, 4]] as const) if (i[k] !== undefined) c[k] = anim(i[k], k, lo, hi)
  if (i.fit !== undefined) c.fit = one(i.fit, 'fit', ['contain', 'cover', 'stretch'])
  if (i.blend !== undefined) c.blend = one(i.blend, 'blend', ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'add', 'difference', 'softlight', 'hardlight', 'exclusion', 'dodge', 'burn'])
  for (const k of ['flipH', 'flipV', 'muted', 'off', 'reverse', 'keepPitch', 'duck'] as const) if (i[k] !== undefined) c[k] = !!i[k]
  if (i.crop !== undefined) { const q = obj(i.crop, 'crop'), s = (a: string) => num(q[a], 'crop.' + a, 0, 0.9), k = { l: s('l'), t: s('t'), r: s('r'), b: s('b') }; if (k.l + k.r > 0.95 || k.t + k.b > 0.95) no('crop leaves nothing visible.'); c.crop = k }
  if (i.radius !== undefined) c.radius = num(i.radius, 'radius', 0, 0.5)
  if (i.adjust !== undefined) { const q = obj(i.adjust, 'adjust'); c.adjust = { ...c.adjust }; for (const k of COLORS) if (q[k] !== undefined) c.adjust[k] = num(q[k], k, ['fade', 'sharpen', 'clarity', 'grain'].includes(k) ? 0 : -100, 100) }
  if (i.filter !== undefined) { if (i.filter === null) delete c.filter; else { const f = obj(i.filter, 'filter'); c.filter = { id: pickId(FILTERS, f.id, 'filter').id, amount: opt(f.amount, 'amount', 0, 1) ?? 1 } } }
  if (i.effects !== undefined) c.fx = (Array.isArray(i.effects) ? i.effects : no('effects must be a list.')).slice(0, 12).map((e: unknown) => { const f = obj(e, 'effect'); return { id: pickId(EFFECTS, f.id, 'effect').id, uid: uid(), amount: opt(f.amount, 'amount', 0, 1) ?? 0.5 } })
  if (i.cutout !== undefined) { if (i.cutout === null) delete c.cutout; else { const f = obj(i.cutout, 'cutout'); c.cutout = { mode: one(f.mode, 'mode', ['remove', 'blur', 'color']), feather: 20, color: f.color === undefined ? '#141414' : hex(f.color), blur: opt(f.blur, 'blur', 0, 100) ?? 50 } } }
  if (i.chroma !== undefined) { if (i.chroma === null) delete c.chroma; else { const f = obj(i.chroma, 'chroma'); c.chroma = { color: hex(f.color), similarity: opt(f.similarity, 'similarity', 0, 1) ?? 0.4, smooth: opt(f.smooth, 'smooth', 0, 1) ?? 0.1, spill: opt(f.spill, 'spill', 0, 1) ?? 0.5 } } }
  for (const [k, all] of [['animIn', c.kind === 'text' ? [...TEXT_IN, ...ANIMS] : ANIMS], ['animOut', c.kind === 'text' ? [...TEXT_OUT, ...ANIMS] : ANIMS]] as const) if (i[k] !== undefined) { if (i[k] === null) delete c[k]; else { const f = obj(i[k], k); c[k] = { id: pickId(all as readonly Named[], f.id, 'animation').id, dur: opt(f.dur, 'dur', 0.05, 10) ?? 0.5 } } }
  if (i.pan !== undefined) c.pan = num(i.pan, 'pan', -1, 1)
  if (i.fadeIn !== undefined) c.fadeIn = num(i.fadeIn, 'fadeIn', 0, 30)
  if (i.fadeOut !== undefined) c.fadeOut = num(i.fadeOut, 'fadeOut', 0, 30)
  if (i.denoise !== undefined) c.denoise = num(i.denoise, 'denoise', 0, 1)
  if (i.voice !== undefined) c.voice = num(i.voice, 'voice', 0, 1)
  if (i.text !== undefined) { if (!c.text) no(`Clip ${c.id} has no text.`); Object.assign(c.text!, text(i.text)) }
  if (i.speed !== undefined) { if (c.kind !== 'video' && c.kind !== 'audio') no('speed needs a video or sound clip.'); ops.setSpeed(p, c.id, num(i.speed, 'speed', 0.1, 16), { magnet }) }
  ops.clampEdges(c)
}
const isCap = (c: Clip) => !!c.caption
function run(p: Project, i: In, refs: Map<string, string>, ready: Map<string, string>): string {
  const magnet = true, at = () => snapFrame(num(i.at, 'at', 0), p.fps), id = (v: unknown) => refs.get(String(v)) ?? v, clip = (v: unknown) => { const c = clipOf(p, id(v)); if (p.tracks.find(t => t.id === c.track)?.locked) no(`Track of ${c.id} is locked by the person.`); return c }
  const clips = () => list(i.clips, 'clips').map(clip), made = (c: Clip) => { if (i.ref !== undefined) refs.set(str(i.ref, 'ref', 60), c.id); return `${i.op}: ${c.id} (${r2(c.start)}-${r2(end(c))})` }
  const above = (c: Clip, t: number) => ops.addClip(p, c, t)
  switch (i.op) {
    case 'add_media': {
      const a = p.assets.find(x => x.id === i.asset) ?? no(`No media "${String(i.asset)}". Call state for the library.`), c = ops.clipFromAsset(p, a)
      if (a.kind === 'image') { if (i.dur !== undefined) c.dur = snapFrame(num(i.dur, 'dur', 0.1, 3600), p.fps) } else {
        const s = opt(i.in, 'in', 0, a.duration) ?? 0, e = opt(i.out, 'out', 0, a.duration) ?? (i.dur !== undefined ? Math.min(a.duration, s + num(i.dur, 'dur', 0.04)) : a.duration)
        if (e - s < 1 / p.fps) no(`out must be after in (media lasts ${r2(a.duration)} s).`)
        c.in = s; c.dur = Math.max(1, Math.floor((e - s) * p.fps + 1e-4)) / p.fps
      }
      const main = a.kind !== 'audio' && i.layer !== 'over', t = i.at === undefined ? (main ? Math.max(0, ...p.clips.filter(x => x.track === mainTrack(p).id).map(end)) : 0) : at()
      if (main) return made(ops.addClip(p, c, t, { insert: true, magnet }))
      if (a.kind === 'video' && i.layer === 'over') c.muted = true
      if (a.kind === 'audio') return made(ops.addClip(p, c, t))
      const over = p.tracks.find(k => k.type === 'visual' && !k.main && !k.caption && !k.locked && ops.isFree(p, k.id, t, c.dur) && p.clips.some(x => x.track === k.id && x.kind !== 'text')) ?? ops.addTrack(p, 'visual')
      // Les plans de coupe vont juste au-dessus du plan principal, sous les titres.
      p.tracks = p.tracks.filter(k => k.id !== over.id); p.tracks.splice(p.tracks.findIndex(k => k.main), 0, over)
      return made(ops.addClip(p, c, t, { track: over.id }))
    }
    case 'add_title': {
      const def = pickId(TITLES, i.title, 'title'), l = ops.plain(titleById.get(def.id)!.make(p, 0)), t = at(), base = Math.min(...l.map(c => c.start)), len = Math.max(...l.map(end)) - base, d = opt(i.dur, 'dur', 0.3, 600), g = uid()
      const tx = i.texts === undefined ? null : list(i.texts, 'texts', 12).map(v => str(v, 'texts')), tc = l.filter(c => c.text)
      if (tx && tx.length > tc.length) no(`Title "${def.id}" has ${tc.length} line(s) of text.`)
      // Une ligne d'exemple non remplacée ne doit jamais finir dans le film.
      if (tx) tc.forEach((c, n) => { if (tx[n]?.trim()) c.text!.text = tx[n]; else l.splice(l.indexOf(c), 1) })
      if (!l.length) no('texts leaves this title empty.')
      const out = l.sort((a, b) => a.start - b.start).map(c => { const off = c.start - base; return ops.addClip(p, { ...c, group: g, dur: Math.max(0.2, d === undefined ? c.dur : c.dur + d - len) }, t + off) })
      out.forEach(ops.clampEdges); if (i.ref !== undefined) refs.set(str(i.ref, 'ref', 60), out[0].id)
      return `add_title: ${out.map(c => `${c.id}${c.text ? ` "${c.text.text.slice(0, 30)}"` : ''}`).join(', ')}`
    }
    case 'add_text': { const s = text(i.style), c = makeClip('text', { name: s.text?.slice(0, 40) || 'Titre', dur: snapFrame(opt(i.dur, 'dur', 0.1, 3600) ?? 3, p.fps), x: opt(i.x, 'x', -2, 2) ?? 0, y: opt(i.y, 'y', -2, 2) ?? 0 }); if (!s.text) no('style.text is required.'); Object.assign(c.text!, s); return made(above(c, at())) }
    case 'add_shape': { const c = shapeClip(pickId(SHAPES, i.shape, 'shape').id, { dur: snapFrame(opt(i.dur, 'dur', 0.1, 3600) ?? 3, p.fps), x: opt(i.x, 'x', -2, 2) ?? 0, y: opt(i.y, 'y', -2, 2) ?? 0 }); if (i.fill !== undefined) c.shape!.fill = hex(i.fill, 'fill'); return made(above(c, at())) }
    case 'add_sound': {
      const a = p.assets.find(x => x.id === ready.get(String(i.sound))) ?? no('Sound not ready.'), n = opt(i.repeat, 'repeat', 1, 60) ?? 1, t = at(), out: Clip[] = []
      let q = t, track: string | undefined
      for (let k = 0; k < n; k++) { const c = ops.clipFromAsset(p, a); c.volume = opt(i.volume, 'volume', 0, 4) ?? 1; const d = ops.addClip(p, c, q, { track }); track = d.track; q = end(d); out.push(d) }
      if (i.ref !== undefined) refs.set(str(i.ref, 'ref', 60), out[0].id)
      return `add_sound: ${out.map(c => c.id).join(', ')} (${r2(t)}-${r2(q)})`
    }
    case 'add_adjust': return made(above(makeClip('adjust', { name: L('Réglage global', 'Adjustment layer'), dur: snapFrame(num(i.dur, 'dur', 0.1, 36000), p.fps) }), at()))
    case 'split': { const r = ops.split(p, at(), i.clips === undefined ? undefined : clips().map(c => c.id)); return `split: ${r.length ? 'new clips ' + r.join(', ') : 'nothing to cut there'}` }
    case 'cut_ranges': {
      const c = clip(i.clip), s = c.start, e = end(c), was = new Set(p.clips.filter(x => x.id !== c.id).map(x => x.id)), tr = c.track
      const raw = list(i.ranges, 'ranges', 2000).map(v => { const o = obj(v, 'range'); return { a: Math.max(s, num(o.a, 'a')), b: Math.min(e, num(o.b, 'b')) } }).filter(o => o.b - o.a > 0.5 / p.fps).sort((x, y) => x.a - y.a)
      if (!raw.length) no(`No range falls inside clip ${c.id} (${r2(s)}-${r2(e)}).`)
      const m: { a: number; b: number }[] = []
      for (const o of raw) { const q = m.at(-1); if (q && o.a <= q.b + 0.5 / p.fps) q.b = Math.max(q.b, o.b); else m.push({ ...o }) }
      if (m.reduce((t, o) => t + o.b - o.a, 0) > e - s - 2 / p.fps) no('These ranges remove the whole clip: use remove.')
      ops.cutRanges(p, c.id, m, { magnet })
      return `cut_ranges: ${m.length} range(s) removed. Pieces: ${p.clips.filter(x => x.track === tr && !was.has(x.id)).sort((x, y) => x.start - y.start).map(x => `${x.id} ${r2(x.start)}-${r2(end(x))}`).join(', ')}`
    }
    case 'trim': { const c = clip(i.clip); if (i.start === undefined && i.end === undefined) no('trim needs start or end.'); const s = opt(i.start, 'start', 0), e = opt(i.end, 'end', 0); if (e !== undefined) ops.trim(p, c.id, 'r', e, magnet); if (s !== undefined) ops.trim(p, c.id, 'l', s, magnet); return made(c) }
    case 'move': { const c = clip(i.clip); ops.move(p, [c.id], c.id, at(), undefined, { magnet: p.tracks.find(t => t.id === c.track)?.main }); return made(c) }
    case 'order': {
      const l = clips(), main = mainTrack(p).id, cur = p.clips.filter(c => c.track === main).sort((a, b) => a.start - b.start), want = [...l, ...cur.filter(c => !l.includes(c))]
      if (l.some(c => c.track !== main)) no('order only works with clips of the main track.')
      const before = ops.positions(p); let t = 0
      for (const c of want) { c.start = snapFrame(t, p.fps); t = end(c) }
      ops.follow(p, before, main); ops.dropOrphans(p); ops.tidy(p)
      return `order: ${want.map(c => c.id).join(', ')}`
    }
    case 'remove': { const l = clips(); ops.remove(p, l.map(c => c.id), { magnet }); return `remove: ${l.length} clip(s)` }
    case 'set': { const l = clips(), q = obj(i.props, 'props'); for (const c of l) apply(p, c, q, magnet); return `set: ${Object.keys(q).join(', ')} on ${l.length} clip(s)` }
    case 'transition': {
      const l = i.clip === undefined ? p.clips.filter(c => c.track === mainTrack(p).id && c.start > 0) : [clip(i.clip)]
      if (i.id === null) { for (const c of l) delete c.trans; return 'transition: removed' }
      const def = pickId(TRANSITIONS, i.id, 'transition'), d = opt(i.dur, 'dur', 0.05, 5) ?? def.dur ?? 0.5
      let n = 0
      for (const c of l) { const b = ops.neighbour(p, c); if (!b) { if (i.clip !== undefined) no(`Clip ${c.id} touches no clip on its left.`); continue } c.trans = { id: def.id, dur: Math.min(d, c.dur * 0.9, b.dur * 0.9) }; n++ }
      return `transition: ${def.id} on ${n} cut(s)`
    }
    case 'captions': {
      const cues = list(i.cues, 'cues', 5000).map(v => { const o = obj(v, 'cue'); return { t: num(o.t, 't', 0), d: num(o.d, 'd', 0.1, 60), text: str(o.text, 'text', 400) } }), s = style(i.style)
      p.clips = p.clips.filter(c => !isCap(c)); const t = p.tracks.find(t => t.caption) ?? ops.addTrack(p, 'visual', { caption: true })
      for (const c of toClips(cues)) p.clips.push({ ...applyCaptionStyle(c, s, p), id: uid(), track: t.id })
      ops.tidy(p); return `captions: ${cues.length}`
    }
    case 'caption_style': { const s = style(i.style); if (!p.clips.some(isCap)) no('There are no captions yet: use auto_captions.'); p.clips = p.clips.map(c => (isCap(c) ? applyCaptionStyle(c, s, p) : c)); return `caption_style: ${s.id}` }
    case 'project': {
      if (i.name !== undefined) p.name = str(i.name, 'name', 120)
      if (i.ratio !== undefined) { const r = RATIOS.find(r => r.id === i.ratio) ?? no('Unknown ratio.'); p.w = r.w; p.h = r.h; p.fixed = true }
      if (i.fps !== undefined) p.fps = [24, 25, 30, 50, 60].includes(i.fps as number) ? (i.fps as number) : no('fps must be 24, 25, 30, 50 or 60.')
      if (i.background !== undefined) p.bg = i.background === 'blur' ? { ...p.bg, type: 'blur' } : { ...p.bg, type: 'color', color: hex(i.background, 'background') }
      return `project: ${p.w}x${p.h}, ${p.fps} fps`
    }
    case 'marker': p.markers.push({ id: uid(), t: at(), name: str(i.name, 'name', 80), color: '#f0803c' }); p.markers.sort((a, b) => a.t - b.t); return 'marker added'
    default: return no(`Unknown op "${String(i.op)}".`)
  }
}
const style = (id: unknown) => (id === undefined ? (CAPTION_STYLES.find(s => s.id === get().settings.captionStyle) ?? CAPTION_STYLES[0]) : pickId(CAPTION_STYLES, id, 'caption style'))
async function change(i: In): Promise<string> {
  const label = str(i.label, 'label', 60) || 'Claude', l = list(i.ops, 'ops', 200).map(o => obj(o, 'op')), ready = new Map<string, string>()
  project()
  // Les sons fournis se fabriquent d'abord : l'étape d'annulation reste unique.
  for (const o of l) if (o.op === 'add_sound' && !ready.has(String(o.sound))) {
    const s = pickId(await sounds(), o.sound, 'sound'), name = `${L(s.fr, s.en)}.wav`, old = project().assets.find(a => a.name === name)
    const { toWav } = await import('../engine/sfx.ts'), a = old ?? (await importFiles([{ file: new File([toWav(await makeSound(s.id))], name, { type: 'audio/wav' }) }]))[0] ?? no('The sound could not be made.')
    ready.set(String(o.sound), a.id)
  }
  const refs = new Map<string, string>(), out: string[] = []
  let at = 0
  try {
    edit(`Claude : ${label}`, p => { for (const o of l) { out.push(run(p, o, refs, ready)); at++ } }, () => undefined)
  } catch (e) { throw new Bad(`Nothing was changed. Op ${at + 1} (${String(l[at]?.op)}): ${e instanceof Error ? e.message : e}`) }
  const p = project()
  return `${out.join('\n')}\nTimeline: ${r2(duration(p))} s, ${p.clips.length} clips.${refs.size ? ` Refs: ${[...refs].map(([k, v]) => `${k}=${v}`).join(', ')}.` : ''}`
}

// --- Exécution --------------------------------------------------------------------
export async function runTool(name: string, input: unknown, x: Ctx): Promise<Result> {
  const i = obj(input ?? {}, 'input'), say = (text: string): Result => ({ text })
  switch (name) {
    case 'state': return say(state(i.full === true))
    case 'look': { const r = await sheet(project(), { asset: i.asset === undefined ? undefined : str(i.asset, 'asset', 40), times: i.times === undefined ? undefined : list(i.times, 'times', 12).map(t => num(t, 'times', 0)), from: opt(i.from, 'from', 0), to: opt(i.to, 'to', 0), count: opt(i.count, 'count', 1, 12) }); return { text: `Frames at ${r.times.map(t => t.toFixed(2)).join(', ')} s, left to right then down.`, image: r.data } }
    case 'transcript': {
      const p = project(), lo = opt(i.from, 'from') ?? -1, hi = opt(i.to, 'to') ?? 1e9, keep = (w: Said[]) => w.filter(w => w.t + w.d > lo && w.t < hi)
      if (i.asset === undefined) { const r = await timelineWords(p, i, x); return say(lines(keep(r.words), r.join, i.words === true) || 'No speech on the timeline.') }
      await needModel(i.allow_download === true)
      const t = await speech(p, str(i.asset, 'asset', 40), i.language === undefined ? 'auto' : str(i.language, 'language', 8), x)
      return say(lines(keep(t.words), t.join, i.words === true) || 'No speech in this media.')
    }
    case 'analyze': {
      const p = project(), what = one(i.what, 'what', ['silences', 'beats', 'loudness', 'scenes'])
      if (what === 'loudness') {
        const l = p.clips.filter(c => hasSound(p, c) && !c.muted && !c.off).slice(0, 60), out: string[] = []
        for (const [n, c] of l.entries()) { x.signal.throwIfAborted(); const m = await measure.loudness((await soundOf(c)).data); out.push(`${c.id} ${c.name}: ${m.lufs.toFixed(1)} LUFS before volume, volume ${typeof c.volume === 'number' ? r2(c.volume) : 'keyframes'}`); x.report((n + 1) / (l.length + 1)) }
        const d = Math.min(duration(p), 600)
        if (d && l.length) { const b = await renderMix(p, 0, d), m = await measure.loudness([b.getChannelData(0), b.getChannelData(1)]); out.push(`Whole mix${d < duration(p) ? ' (first 10 min)' : ''}: ${m.lufs.toFixed(1)} LUFS, peak ${(20 * Math.log10(Math.max(1e-6, m.crest))).toFixed(1)} dB`) }
        return say(out.join('\n') || 'No sound on the timeline.')
      }
      const c = clipOf(p, i.clip)
      if (what === 'scenes') { if (c.kind !== 'video') no('scenes needs a video clip.'); const l = await sceneTimes(p, c, { signal: x.signal, onProgress: x.report }); return say(l.length ? l.map(t => t.toFixed(2)).join(', ') : 'No shot change.') }
      if (!hasSound(p, c)) no('This clip has no sound.')
      if (c.ramp) no('Not available on a clip with a speed ramp.')
      const s = await soundOf(c)
      if (what === 'silences') { const l = await measure.silences(s.data, { threshold: opt(i.threshold, 'threshold', -70, -5) ?? -28, min: (opt(i.min, 'min', 0.1, 10) ?? 0.5) * c.speed, pad: (opt(i.pad, 'pad', 0, 1) ?? 0.1) * c.speed }); return say(l.length ? JSON.stringify(l.map(r => (c.reverse ? { a: r2(end(c) - r.b / c.speed), b: r2(end(c) - r.a / c.speed) } : { a: r2(c.start + r.a / c.speed), b: r2(c.start + r.b / c.speed) }))) : 'No silence with these settings.') }
      const b = await measure.beats(s.data), on = (t: number) => r2(c.start + t / c.speed)
      return say(b.beats.length ? `${Math.round(b.bpm * c.speed)} BPM, confidence ${r2(b.sure)}\nBeats: ${b.beats.map(on).join(', ')}\nBar starts: ${b.strong.map(on).join(', ')}` : 'No clear beat.')
    }
    case 'catalog': return say(await catalog(str(i.kind, 'kind', 40), i.query === undefined ? '' : str(i.query, 'query', 80)))
    case 'edit': return say(await change(i))
    case 'auto_captions': {
      const p = project(), s = i.style === undefined ? undefined : pickId(CAPTION_STYLES, i.style, 'caption style'), r = await timelineWords(p, i, x)
      if (!r.words.length) no('No speech on the timeline.')
      const cues = toCaptions(r.words, (i.short === undefined ? s?.short ?? p.h > p.w : i.short === true) ? SHORT : optionsFor(p, false))
      let clips = toClips(cues), n = 0
      if (i.fixes !== undefined) for (const f of list(i.fixes, 'fixes', 200)) { const o = obj(f, 'fix'), q = replaceInClips(clips, str(o.find, 'find', 200), str(o.by, 'by', 200), { all: true }); clips = q.clips; n += q.count }
      if (project().id !== p.id) no('The person opened another project.')
      if (s) setSettings({ captionStyle: s.id })
      putCaptions(clips, `Claude : ${L('sous-titres', 'captions')}`, true)
      return say(`${clips.length} captions${n ? `, ${n} corrections` : ''}:\n${clips.slice(0, 400).map(c => `[${r2(c.start)}-${r2(end(c))}] ${c.text!.text.replace(/\n/g, ' / ')}`).join('\n')}`)
    }
    case 'auto': {
      const what = one(i.what, 'what', ['stabilize', 'reframe', 'even_volume', 'track']), ids = list(i.clips, 'clips', 100), out: string[] = []
      if (what === 'even_volume') {
        const { evenVolume } = await import('../ui/Tools.tsx'), l = ids.map(id => clipOf(project(), id)).filter(c => hasSound(project(), c))
        if (!l.length) no('None of these clips has sound.')
        await evenVolume(l); return say(l.map(c => `${c.id}: volume ${JSON.stringify(clipOf(project(), c.id).volume)}`).join('\n'))
      }
      for (const [n, id] of ids.entries()) {
        const p = project(), c = clipOf(p, id), o = { signal: x.signal, onProgress: (v: number) => x.report((n + v) / ids.length) }
        if (what === 'track' ? c.kind !== 'text' && c.kind !== 'shape' : c.kind !== 'video' || c.freeze) no(what === 'track' ? 'track needs a text or shape clip.' : `${what} needs video clips.`)
        out.push(`${c.id}: ${await (what === 'track' ? follow : what === 'reframe' ? reframe : steady)(p, c, o)}`)
      }
      return say(out.join('\n'))
    }
    case 'undo': {
      const n = opt(i.steps, 'steps', 1, 50) ?? 1, done: string[] = []
      for (let k = 0; k < n; k++) { const e = get().past.at(-1); if (!e || !e.label.startsWith('Claude')) break; undo(); done.push(e.label) }
      return say(done.length ? `Undone: ${done.join(', ')}` : 'The last step was made by the person, or there is nothing to undo. Ask them before undoing their work.')
    }
    case 'skill': { if (i.name === undefined) return say(skillList()); const s = SKILLS.find(s => s.name === i.name) ?? no(`Unknown skill. Available:\n${skillList()}`); return say(s.body) }
    case 'project': {
      const todo = one(i.do, 'do', ['list', 'new', 'open'])
      if (get().project) await save()
      if (todo === 'list') { await refreshCards(); return say(get().cards.map(c => `${c.id} | ${c.name} | ${r2(c.duration)} s`).join('\n') || 'No project yet.') }
      if (todo === 'new') { const r = i.ratio === undefined ? undefined : RATIOS.find(r => r.id === i.ratio) ?? no('Unknown ratio.'); create({ ...(i.name === undefined ? {} : { name: str(i.name, 'name', 120) }), ...(r ? { w: r.w, h: r.h, fixed: true } : {}) }); return say(state()) }
      const p = (await loadProject(str(i.id, 'id', 40))) ?? no('No such project: use do: list.')
      open(p); return say(state())
    }
    case 'export': {
      const p = project(), o: ExportAsk = { name: i.name === undefined ? p.name || 'raccord' : str(i.name, 'name', 80), format: i.format === undefined ? 'mp4' : one(i.format, 'format', ['mp4', 'webm', 'gif', 'mp3', 'wav']), height: opt(i.height, 'height', 144, 2160) ?? 1080, quality: i.quality === undefined ? 'high' : one(i.quality, 'quality', ['low', 'medium', 'high', 'max']), from: opt(i.from, 'from', 0), to: opt(i.to, 'to', 0) }
      if (!p.clips.length) no('The timeline is empty.')
      if (x.save) return say(await x.save(o, x.report, x.signal))
      sessionStorage.setItem('raccord.export', JSON.stringify({ format: o.format, height: o.height, quality: o.quality })); set({ dialog: { type: 'export' } })
      return say('The export window is open with these settings. The person chooses where to save and presses Export.')
    }
    default: return no(`Unknown tool "${name}".`)
  }
}
