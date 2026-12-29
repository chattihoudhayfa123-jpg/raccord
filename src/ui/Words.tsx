import { useMemo, useState } from 'react'
import { Captions, Download, FileUp, Plus, Replace, Sparkles, Trash2, Type } from 'lucide-react'
import { type Clip, type Project, end, makeClip, setAnim, uid } from '../model.ts'
import { TITLES, TITLE_CATS } from '../presets/titles.ts'
import { CAPTION_STYLES, applyCaptionStyle, type CaptionStyle } from '../presets/captions.ts'
import { fromClips, parseCaptions, refitWords, replaceInClips, toClips, writeCaptions, type CaptionFormat } from '../engine/captions.ts'
import { addClips, cmd, edit, editLive, endLive, fail, get, ops, seek, select, set, setSettings, time, toast, useProject, useStore } from '../store.ts'
import { pickFiles, safeName, saveBlob } from '../files.ts'
import { L, plural, timecode } from '../i18n.ts'
import { Btn, MenuBtn, cx } from './kit.tsx'
import { PanelHead } from './Library.tsx'
import { Gallery } from './Panels.tsx'
import { Preview, clipsShot } from './preview.tsx'

export function TextPanel() {
  const p = useProject()
  const add = (id: string) => { const t = TITLES.find(t => t.id === id)!, at = time(); addClips(t.make(p, at).map(c => ({ ...c, id: uid() })), L('Ajouter un titre', 'Add title'), at) }
  return <><PanelHead title={L('Texte', 'Text')}><Btn icon={<Type size={16} />} onClick={() => cmd.addText()}>{L('Texte simple', 'Plain text')}</Btn></PanelHead>
    <Gallery two list={TITLES} cats={TITLE_CATS} shot={t => clipsShot(q => t.make(q, 0))} pick={t => add(t.id)} search={L('Rechercher un titre', 'Search titles')} /></>
}

const isCap = (c: Clip) => !!c.caption && c.kind === 'text'
/** Pose des sous-titres sur leur piste dédiée, au premier plan. */
export function putCaptions(clips: Clip[], label: string, replace: boolean) {
  const style = CAPTION_STYLES.find(s => s.id === get().settings.captionStyle) ?? CAPTION_STYLES[0]
  edit(label, p => {
    if (replace) p.clips = p.clips.filter(c => !isCap(c))
    const t = p.tracks.find(t => t.caption) ?? ops.addTrack(p, 'visual', { caption: true })
    for (const c of clips) p.clips.push({ ...applyCaptionStyle(c, style, p), id: uid(), track: t.id })
    ops.tidy(p)
  }, () => [])
}
export function CaptionsPanel() {
  const p = useProject(), sel = useStore(s => s.sel), chosen = useStore(s => s.settings.captionStyle), [tab, setTab] = useState<'list' | 'style'>('list'), [find, setFind] = useState<{ a: string; b: string } | null>(null)
  const caps = useMemo(() => p.clips.filter(isCap).sort((a, b) => a.start - b.start), [p.clips])
  const open = async () => { const [f] = await pickFiles({ accept: '.srt,.vtt,.ass,.ssa', multiple: false }); if (!f) return; const cues = parseCaptions(await f.file.arrayBuffer()); if (!cues.length) return toast(L('Aucun sous-titre lisible dans ce fichier.', 'No readable captions in this file.'), { kind: 'error' }); putCaptions(toClips(cues), L('Importer des sous-titres', 'Import captions'), false); toast(plural(cues.length, L('sous-titre importé', 'caption imported'), L('sous-titres importés', 'captions imported'))) }
  const save = (f: CaptionFormat) => void saveBlob(`${safeName(p.name)}.${f}`, new Blob([writeCaptions(fromClips(p.clips), f, { w: p.w, h: p.h })], { type: 'text/plain' })).catch(fail)
  const add = () => { const t = time(), room = caps.find(c => c.start > t)?.start ?? Infinity; if (caps.some(c => t >= c.start && t < end(c))) return toast(L('Un sous-titre est déjà affiché à cet instant.', 'A caption is already shown at this time.')); putCaptions([makeClip('text', { caption: true, start: t, dur: Math.max(0.2, Math.min(2, room - t)), name: '', text: { ...toClips([{ t: 0, d: 1, text: L('Sous-titre', 'Caption') }])[0].text! } })], L('Ajouter un sous-titre', 'Add caption'), false) }
  const style = (s: CaptionStyle) => { setSettings({ captionStyle: s.id }); if (caps.length) edit(L('Style des sous-titres', 'Caption style'), q => { q.clips = q.clips.map(c => (isCap(c) ? applyCaptionStyle(ops.plain(c), s, q) : c)) }) }
  const text = (id: string, v: string) => editLive(L('Modifier un sous-titre', 'Edit caption'), q => { const c = ops.find(q, id)!, old = p.clips.find(x => x.id === id)!; c.text!.text = v; c.name = v.replace(/\s+/g, ' ').slice(0, 40); if (old.text!.words?.length) c.text!.words = v.trim() ? refitWords(v, old.text!.words) : [] })
  const swap = () => { const r = replaceInClips(p.clips, find!.a, find!.b); if (r.count) edit(L('Rechercher et remplacer', 'Find and replace'), q => { q.clips = r.clips }); toast(r.count ? plural(r.count, L('remplacement', 'replacement'), L('remplacements', 'replacements')) : L('Aucun résultat', 'No results')) }
  return <><PanelHead title={L('Sous-titres', 'Captions')}>
    <MenuBtn kind="quiet" label={L('Enregistrer les sous-titres', 'Save captions')} icon={<Download size={18} />} disabled={!caps.length} items={() => (['srt', 'vtt', 'ass'] as const).map(f => ({ label: L(`Enregistrer en .${f}`, `Save as .${f}`), run: () => save(f) }))} />
    <Btn kind="quiet" label={L('Importer un fichier SRT, VTT ou ASS', 'Import an SRT, VTT or ASS file')} icon={<FileUp size={18} />} onClick={() => void open().catch(fail)} /></PanelHead>
    <div className="acts"><Btn kind="primary" icon={<Sparkles size={16} />} onClick={() => set({ dialog: { type: 'autocaptions' } })}>{L('Sous-titrer automatiquement', 'Auto captions')}</Btn></div>
    <div className="tabs flat" role="tablist">{(['list', 'style'] as const).map(x => <button key={x} type="button" role="tab" aria-selected={tab === x} className={cx(tab === x && 'on')} onClick={() => setTab(x)}>{x === 'list' ? L('Texte', 'Text') : L('Style', 'Style')}</button>)}<span className="gap" />{tab === 'list' && <><Btn kind="quiet" active={!!find} label={L('Rechercher et remplacer', 'Find and replace')} icon={<Replace size={16} />} onClick={() => setFind(find ? null : { a: '', b: '' })} /><Btn kind="quiet" label={L('Ajouter un sous-titre', 'Add caption')} icon={<Plus size={16} />} onClick={add} /></>}</div>
    {find && tab === 'list' && <form className="warn" onSubmit={e => { e.preventDefault(); swap() }}><input className="field" autoFocus placeholder={L('Rechercher', 'Find')} aria-label={L('Rechercher', 'Find')} value={find.a} onChange={e => setFind({ ...find, a: e.target.value })} /><input className="field" placeholder={L('Remplacer par', 'Replace with')} aria-label={L('Remplacer par', 'Replace with')} value={find.b} onChange={e => setFind({ ...find, b: e.target.value })} /><Btn type="submit" disabled={!find.a.trim()}>{L('Tout remplacer', 'Replace all')}</Btn></form>}
    <div className="scroll">{tab === 'style' ? <div className="grid two">{CAPTION_STYLES.map(s => <button key={s.id} type="button" className={cx('tile', (chosen ?? CAPTION_STYLES[0].id) === s.id && 'on')} onClick={() => style(s)}><span className="pic"><Preview id={'cap' + s.id} make={clipsShot(q => [sampleCaption(s, q)], 0.9)} /></span><span className="nm">{L(s.fr, s.en)}</span></button>)}</div>
      : !caps.length ? <div className="empty"><Captions size={28} /><p>{L('Créez-les automatiquement à partir des voix, ou importez un fichier.', 'Create them automatically from speech, or import a file.')}</p></div>
        : <div className="caps">{caps.map(c => <div key={c.id} className={cx('cap', sel.includes(c.id) && 'on')}><button type="button" className="mono" title={L('Aller à cet instant', 'Go to this time')} onClick={() => { seek(c.start); select([c.id]) }}>{timecode(c.start, p.fps)}</button><textarea rows={c.text!.text.split('\n').length} aria-label={L('Texte du sous-titre', 'Caption text')} value={c.text!.text} onFocus={() => { if (!sel.includes(c.id)) { seek(c.start + 1 / p.fps); select([c.id]) } }} onChange={e => text(c.id, e.target.value)} onBlur={endLive} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') e.currentTarget.blur() }} /><Btn kind="quiet" label={L('Supprimer', 'Delete')} icon={<Trash2 size={14} />} onClick={() => edit(L('Supprimer le sous-titre', 'Delete caption'), q => { q.clips = q.clips.filter(x => x.id !== c.id); ops.tidy(q) })} /></div>)}</div>}
    </div></>
}
function sampleCaption(s: CaptionStyle, p: Project): Clip {
  const w = L('Voici vos mots', 'Here are words').split(' '), c = toClips([{ t: 0, d: 2, text: w.join(' '), words: w.map((x, i) => ({ w: x, t: i * 0.6, d: 0.55 })) }])[0], r = applyCaptionStyle(c, s, p)
  return { ...r, id: 'cs' + s.id, y: 0, scale: setAnim(1, 0, 1.9, 30) }
}
