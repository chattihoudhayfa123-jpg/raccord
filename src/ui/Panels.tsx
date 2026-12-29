import { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, FileUp, Import, Mic, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { type Clip, end, isVisual, mainTrack, uid } from '../model.ts'
import { EFFECTS, FILTERS, TRANSITIONS, parseCube, transitionById, type Param } from '../engine/fx/index.ts'
import * as T from '../engine/fx/transitions.ts'
import * as F from '../engine/fx/filters.ts'
import * as X from '../engine/fx/effects.ts'
import { SHAPES } from '../engine/shapes.ts'
import * as S from '../engine/shapes.ts'
import { packLut } from '../engine/luts.ts'
import { addAsset, addClips, edit, editLive, endLive, fail, get, importFiles, ops, patch, set, time, toast, useProject, useSelected, useStore } from '../store.ts'
import { pickFiles } from '../files.ts'
import { L, fmtDur, timecode } from '../i18n.ts'
import { Btn, Color, Row, Select, Slider, cx } from './kit.tsx'
import { PanelHead, SearchBox } from './Library.tsx'
import { Preview, clipsShot, effectShot, filterShot, transShot, type Maker } from './preview.tsx'

interface Named { id: string; fr: string; en: string; cat: string }
type Cat = { id: string; fr: string; en: string }
const catsOf = (m: object, k: string) => ((m as Record<string, Cat[]>)[k] ?? []) as Cat[]
const plainText = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/** Grille de vignettes par familles, avec recherche. */
export function Gallery<P extends Named>({ list, cats, shot, on, pick, search, two, before }: { list: P[]; cats: Cat[]; shot: (x: P) => Maker; on?: (x: P) => boolean; pick: (x: P) => void; search: string; two?: boolean; before?: React.ReactNode }) {
  const [q, setQ] = useState(''), s = plainText(q.trim()), hits = s ? list.filter(x => plainText(`${x.fr} ${x.en} ${cats.find(c => c.id === x.cat)?.fr ?? ''}`).includes(s)) : list
  const groups = useMemo(() => { const ids = [...new Set([...cats.map(c => c.id), ...hits.map(x => x.cat)])]; return ids.map(id => ({ id, name: cats.find(c => c.id === id), items: hits.filter(x => x.cat === id) })).filter(g => g.items.length) }, [hits, cats])
  return <><SearchBox value={q} set={setQ} label={search} /><div className="scroll">{before}
    {!hits.length && <p className="hint" style={{ padding: 8 }}>{L('Aucun résultat', 'No results')}</p>}
    {groups.map(g => <section key={g.id}>{g.name && <h3 className="cat">{L(g.name.fr, g.name.en)}</h3>}<div className={cx('grid', two && 'two')}>{g.items.map(x => <button key={x.id} type="button" className={cx('tile', on?.(x) && 'on')} aria-pressed={on ? on(x) : undefined} title={L(x.fr, x.en)} onClick={() => pick(x)}><span className="pic"><Preview id={search + x.id} make={shot(x)} /></span><span className="nm">{L(x.fr, x.en)}</span></button>)}</div></section>)}
  </div></>
}
export function ParamRows({ list, value, put }: { list: Param[]; value: Record<string, number | string> | undefined; put: (id: string, v: number | string) => void }) {
  return <>{list.map(a => { const v = value?.[a.id] ?? a.def, name = L(a.fr, a.en); return a.type === 'color' ? <Row key={a.id} label={name}><Color label={name} value={String(v)} set={x => put(a.id, x)} /></Row> : a.type === 'select' ? <Row key={a.id} label={name}><Select label={name} value={Number(v)} set={n => { put(a.id, n); endLive() }} options={a.options!.map(o => ({ v: o.v, label: L(o.fr, o.en) }))} /></Row> : <Slider key={a.id} label={name} value={Number(v)} min={a.min!} max={a.max!} step={a.step ?? 0.01} digits={(a.step ?? 0.01) >= 1 ? 0 : 2} def={Number(a.def)} set={x => put(a.id, x)} /> })}</>
}

/** Coupes où une transition est possible. */
const joints = (cs: Clip[], fps: number) => cs.filter(b => isVisual(b) && cs.some(a => a.track === b.track && a.id !== b.id && Math.abs(end(a) - b.start) < 0.5 / fps))
export function TransitionsPanel() {
  const p = useProject(), cut = useStore(s => s.cut), list = joints(p.clips, p.fps), cur = list.find(c => c.id === cut), cats = catsOf(T, 'TRANSITION_CATS'), def = cur?.trans ? transitionById.get(cur.trans.id) : undefined
  const room = cur ? Math.max(0.1, Math.min(cur.dur, p.clips.find(a => a.track === cur.track && Math.abs(end(a) - cur.start) < 0.5 / p.fps)?.dur ?? 1) * 2 - 0.1) : 1
  const apply = (id: string) => {
    const ids = get().sel, near = cur ?? list.filter(c => ids.includes(c.id)).at(0) ?? [...list].sort((a, b) => Math.abs(a.start - time()) - Math.abs(b.start - time()))[0]
    if (!near) return toast(L('Il faut deux plans côte à côte pour poser une transition.', 'Place two clips side by side to add a transition.'))
    edit(L('Transition', 'Transition'), q => { const c = ops.find(q, near.id)!; c.trans = { id, dur: c.trans?.dur ?? transitionById.get(id)?.dur ?? 0.6 } })
    set({ cut: near.id, sel: [] })
  }
  const live = (fn: (c: Clip) => void) => editLive(L('Transition', 'Transition'), q => { const c = cur && ops.find(q, cur.id); if (c) fn(c) })
  const all = () => { const t = cur?.trans; if (!t) return; edit(L('Transition partout', 'Transition everywhere'), q => { for (const c of joints(q.clips, q.fps)) if (c.track === cur!.track) c.trans = { ...t } }); toast(L('Transition posée à chaque coupe', 'Transition added at every cut')) }
  return <><PanelHead title={L('Transitions', 'Transitions')} />
    {cur?.trans && def && <div className="warn"><strong>{L(def.fr, def.en)} · <span className="mono">{timecode(cur.start, p.fps)}</span></strong><Slider label={L('Durée', 'Duration')} value={cur.trans.dur} min={0.1} max={Math.min(5, room)} step={0.05} digits={2} def={def.dur ?? 0.6} unit=" s" set={v => live(c => { c.trans!.dur = v })} />{def.params && <ParamRows list={def.params} value={cur.trans.params} put={(id, v) => live(c => { c.trans!.params = { ...c.trans!.params, [id]: v } })} />}<div className="row"><Btn onClick={all}>{L('Partout', 'Apply to all')}</Btn><Btn kind="quiet" className="danger" icon={<Trash2 size={16} />} onClick={() => edit(L('Retirer la transition', 'Remove transition'), q => { delete ops.find(q, cur.id)!.trans })}>{L('Retirer', 'Remove')}</Btn></div></div>}
    <Gallery list={TRANSITIONS} cats={cats} shot={transShot} on={x => cur?.trans?.id === x.id} pick={x => apply(x.id)} search={L('Rechercher une transition', 'Search transitions')} /></>
}

/** Clips visés par un filtre ou un effet : la sélection, sinon le plan sous la tête de lecture. */
function aim(): string[] {
  const s = get(), p = s.project!, vis = p.clips.filter(c => s.sel.includes(c.id) && isVisual(c))
  if (vis.length) return vis.map(c => c.id)
  const t = time(), under = p.clips.filter(c => isVisual(c) && c.asset && t >= c.start - 1e-6 && t < end(c) + 1e-6), c = under.find(c => c.track !== mainTrack(p).id) ?? under[0]
  if (c) { set({ sel: [c.id] }); return [c.id] }
  toast(L('Choisissez d’abord un plan.', 'Select a clip first.'))
  return []
}
export function FiltersPanel() {
  const p = useProject(), sel = useSelected()[0], cats = catsOf(F, 'FILTER_CATS'), file = async () => {
    for (const f of await pickFiles({ accept: '.cube' })) { const c = parseCube(await f.file.text()); if (!c) { toast(L(`« ${f.file.name} » n’est pas un fichier LUT 3D valide.`, `“${f.file.name}” is not a valid 3D LUT.`), { kind: 'error' }); continue } const id = 'lut-' + uid(); edit(L('Importer un filtre', 'Import LUT'), q => { (q.luts ??= []).push({ id, name: f.file.name.replace(/\.cube$/i, ''), data: packLut(c.data, c.n) }) }); const ids = aim(); if (ids.length) put(id, ids) }
  }
  const put = (id: string, ids = aim()) => { if (ids.length) patch(L('Filtre', 'Filter'), c => { if (c.filter?.id === id) delete c.filter; else c.filter = { id, amount: c.filter?.amount ?? 1 } }, ids) }
  return <><PanelHead title={L('Filtres', 'Filters')}><Btn icon={<FileUp size={16} />} title={L('Importer un fichier LUT (.cube)', 'Import a LUT file (.cube)')} onClick={() => void file().catch(fail)}>LUT</Btn></PanelHead>
    {sel?.filter && <div className="warn"><Slider label={L('Intensité', 'Intensity')} value={sel.filter.amount * 100} min={0} max={100} def={100} unit=" %" set={v => patch(L('Filtre', 'Filter'), c => { if (c.filter) c.filter.amount = v / 100 }, undefined, true)} /></div>}
    <Gallery list={FILTERS} cats={cats} shot={filterShot} on={x => sel?.filter?.id === x.id} pick={x => put(x.id)} search={L('Rechercher un filtre', 'Search filters')}
      before={!!p.luts?.length && <section><h3 className="cat">{L('Mes filtres', 'My filters')}</h3><div className="list">{p.luts.map(l => <button key={l.id} type="button" className={cx('item', sel?.filter?.id === l.id && 'on')} onClick={() => put(l.id)}><span className="grow">{l.name}</span></button>)}</div></section>} /></>
}
export function EffectsPanel() {
  const sel = useSelected()[0]
  const put = (id: string) => { const ids = aim(); if (!ids.length) return; patch(L('Effet', 'Effect'), c => { (c.fx ??= []).push({ uid: uid(), id, amount: 1 }) }, ids); set({ tab: 'effects' }) }
  return <><PanelHead title={L('Effets', 'Effects')} /><Gallery list={EFFECTS} cats={catsOf(X, 'EFFECT_CATS')} shot={effectShot} on={x => !!sel?.fx?.some(f => f.id === x.id)} pick={x => put(x.id)} search={L('Rechercher un effet', 'Search effects')} /></>
}
export function ShapesPanel() {
  const make = (x: (typeof SHAPES)[number]) => S.shapeClip(x.id)
  return <><PanelHead title={L('Formes', 'Shapes')} /><Gallery list={SHAPES} cats={catsOf(S, 'SHAPE_CATS')} shot={x => clipsShot(() => { const c = make(x), k = 0.62 / Math.max(c.shape!.w, c.shape!.h); return [{ ...c, id: 'f' + x.id, scale: k }] })} pick={x => addClips([make(x)], L('Ajouter une forme', 'Add shape'))} search={L('Rechercher une forme', 'Search shapes')} /></>
}

// --- Sons ---------------------------------------------------------------------
type Sfx = Named & { dur: number; bpm?: number; make(): Float32Array[] }
let bank: { SFX: Sfx[]; SFX_CATS?: Cat[]; toWav(ch: Float32Array[]): Blob } | null = null
let ctx: AudioContext | null = null
const made = new Map<string, Promise<Float32Array[]>>()
/** Sons fabriqués dans un worker, un seul à la fois, et gardés pour la séance. */
export function makeSound(id: string) {
  const old = made.get(id)
  if (old) return old
  const job = new Promise<Float32Array[]>((ok, no) => { const w = new Worker(new URL('../engine/sfx.worker.ts', import.meta.url), { type: 'module', name: 'bruitage' }); w.onmessage = e => { w.terminate(); if (e.data.d) ok(e.data.d); else no(new Error(e.data.error)) }; w.onerror = e => { w.terminate(); no(new Error(e.message)) }; w.postMessage(id) })
  job.catch(() => made.delete(id)); made.set(id, job)
  return job
}
export function AudioPanel() {
  const p = useProject(), [, up] = useState(0), [q, setQ] = useState(''), [on, setOn] = useState(''), [wait, setWait] = useState(''), last = useRef(''), node = useRef<AudioBufferSourceNode | null>(null)
  if (!bank) void import('../engine/sfx.ts').then(m => { bank = m as unknown as typeof bank; up(n => n + 1) })
  const stop = () => { try { node.current?.stop() } catch { /* déjà fini */ } node.current = null; last.current = ''; setOn(''); setWait('') }
  useEffect(() => stop, [])
  const listen = async (s: Sfx) => { if (on === s.id || wait === s.id) return stop(); stop(); last.current = s.id; setWait(s.id); ctx ??= new AudioContext({ sampleRate: 48000 }); await ctx.resume(); const d = await makeSound(s.id); if (last.current !== s.id) return; setWait(''); const b = ctx.createBuffer(d.length, d[0].length, 48000); d.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i)); const n = ctx.createBufferSource(); n.buffer = b; n.connect(ctx.destination); n.onended = () => { if (node.current === n) stop() }; node.current = n; n.start(); setOn(s.id) }
  const add = async (s: Sfx) => { const name = `${L(s.fr, s.en)}.wav`, had = get().project!.assets.find(a => a.name === name); if (had) addAsset(had.id); else await importFiles([{ file: new File([bank!.toWav(await makeSound(s.id))], name, { type: 'audio/wav' }) }], { place: true, at: time() }) }
  const mine = p.assets.filter(a => a.kind === 'audio'), s = plainText(q), hits = (bank?.SFX ?? []).filter(x => plainText(`${x.fr} ${x.en}`).includes(s)), cats = bank?.SFX_CATS ?? [], ids = [...new Set([...cats.map(c => c.id), ...hits.map(x => x.cat)])]
  return <><PanelHead title={L('Sons', 'Audio')}><Btn kind="quiet" label={L('Enregistrer une voix off', 'Record voice-over')} icon={<Mic size={18} />} onClick={() => set({ dialog: { type: 'record', mode: 'voice' } })} /><Btn icon={<Import size={16} />} onClick={async () => { await importFiles(await pickFiles({ accept: 'audio/*' })) }}>{L('Importer', 'Import')}</Btn></PanelHead>
    <SearchBox value={q} set={setQ} label={L('Rechercher un son', 'Search sounds')} />
    <div className="scroll">
      {!!mine.length && !q && <section><h3 className="cat">{L('Mes sons', 'My audio')}</h3><div className="list">{mine.map(a => <button key={a.id} type="button" className="item" draggable onDragStart={e => e.dataTransfer.setData('text/raccord', JSON.stringify({ asset: a.id }))} onClick={() => addAsset(a.id)}><AudioLines size={16} /><span className="grow">{a.name}</span><small>{fmtDur(a.duration)}</small></button>)}</div></section>}
      {ids.map(id => { const items = hits.filter(x => x.cat === id), c = cats.find(c => c.id === id); return items.length ? <section key={id}><h3 className="cat">{c ? L(c.fr, c.en) : id}</h3><div className="list">{items.map(x => <div key={x.id} className={cx('item', on === x.id && 'on')} aria-busy={wait === x.id || undefined}><Btn kind="quiet" label={on === x.id ? L('Arrêter', 'Stop') : `${L('Écouter', 'Listen')} : ${L(x.fr, x.en)}`} icon={on === x.id ? <Pause size={16} /> : <Play size={16} />} onClick={() => void listen(x).catch(fail)} /><span className="grow">{L(x.fr, x.en)}</span><small>{x.bpm ? `${x.bpm} BPM` : `${x.dur.toLocaleString(L('fr', 'en'), { maximumFractionDigits: 1 })} s`}</small><Btn kind="quiet" label={`${L('Ajouter', 'Add')} : ${L(x.fr, x.en)}`} icon={<Plus size={16} />} onClick={() => void add(x).catch(fail)} /></div>)}</div></section> : null })}
    </div></>
}
