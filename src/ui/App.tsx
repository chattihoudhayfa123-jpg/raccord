import { goOffline, onLaunchFile } from '../pwa.ts'
import { useEffect, useState } from 'react'
import { ArrowLeft, Keyboard, MessageSquareText, Settings2, SlidersHorizontal, Upload, X } from 'lucide-react'
import { cmd, dismiss, edit, fail, get, importFiles, leave, player, redo, save, seek, set, step, time, undo, useProject, useStore, type Panel } from '../store.ts'
import { droppedFiles, native, pickFiles } from '../files.ts'
import { L } from '../i18n.ts'
import { chooseProject, openProjectFile, saveProjectFile } from './Tools.tsx'
import { Btn, K, Logo, MenuBtn, cx } from './kit.tsx'
import { Home } from './Home.tsx'
import { Viewer } from './Viewer.tsx'
import { Timeline, fitTimeline } from './Timeline.tsx'
import { Inspector } from './Inspector.tsx'
import { MediaPanel, PANELS, Rail } from './Library.tsx'
import { AudioPanel, EffectsPanel, FiltersPanel, ShapesPanel, TransitionsPanel } from './Panels.tsx'
import { CaptionsPanel, TextPanel } from './Words.tsx'
import { ClaudePanel } from './Claude.tsx'
import { resume } from '../claude/link.ts'
import { Dialogs } from './Dialogs.tsx'
import { track, useMobile } from './hooks.ts'

export function App() {
  const view = useStore(s => s.view), [, relang] = useState(0)
  useEffect(() => { const f = () => relang(n => n + 1); addEventListener('raccord:lang', f); return () => removeEventListener('raccord:lang', f) }, [])
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    const drop = async (e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); const f = await droppedFiles(e.dataTransfer); if (!f.length) return; const pr = f.find(x => /\.raccord$/i.test(x.file.name)); if (pr) return void openProjectFile(pr.file).catch(fail); const s = get(); if (!s.project) { const { create } = await import('../store.ts'); create() } await importFiles(f, { place: !get().project!.clips.length }) }
    resume()
    const hide = () => { if (document.visibilityState === 'hidden') void save() }
    addEventListener('dragover', over); addEventListener('drop', drop); addEventListener('keydown', keys); document.addEventListener('visibilitychange', hide)
    const opened = async (f: File[]) => { const pr = f.find(x => /\.raccord$/i.test(x.name)); if (pr) return void openProjectFile(pr).catch(fail); if (!get().project) { const { create } = await import('../store.ts'); create() } await importFiles(f.map(file => ({ file })), { place: true }) }
    native?.onOpen?.(f => void opened(f)); if (!native) onLaunchFile(f => void opened([f])); goOffline()
    return () => { removeEventListener('dragover', over); removeEventListener('drop', drop); removeEventListener('keydown', keys); document.removeEventListener('visibilitychange', hide) }
  }, [])
  return <>{view === 'home' ? <Home /> : <Editor />}<Dialogs /><Toasts /></>
}
function Editor() {
  const p = useProject(), panel = useStore(s => s.panel), sheet = useStore(s => s.sheet), saved = useStore(s => s.saved), sel = useStore(s => s.sel.length), mobile = useMobile(), [tl, setTl] = useState(() => +(localStorage.getItem('raccord.tl') ?? 0) || Math.round(innerHeight * 0.36))
  const [side, setSide] = useState<'panel' | 'insp'>('panel')
  const grip = (e: React.PointerEvent) => { e.preventDefault(); const y = e.clientY, h = tl; let v = h; track(e, m => { v = Math.max(140, Math.min(innerHeight - 280, h + y - m.clientY)); setTl(v) }, () => localStorage.setItem('raccord.tl', String(v))) }
  useEffect(() => { if (p.clips.length === 1) fitTimeline() }, [p.id, p.clips.length === 1])
  const showPanel = !mobile || (sheet && side === 'panel'), showInsp = !mobile || (sheet && side === 'insp')
  return <div className="editor" style={{ '--tl': `${tl}px` } as React.CSSProperties}>
    <header className="top">
      <Btn kind="quiet" label={L('Retour aux projets', 'Back to projects')} icon={<ArrowLeft size={18} />} onClick={() => void leave()} /><span className="hide-m" style={{ display: 'flex', margin: '0 4px' }}><Logo size={18} /></span>
      <input className="name" aria-label={L('Nom du projet', 'Project name')} value={p.name} onFocus={e => e.target.select()} onChange={e => edit(L('Renommer', 'Rename'), q => { q.name = e.target.value })} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); e.stopPropagation() }} />
      <span className="state hide-m" role="status">{saved === 'saved' ? L('Enregistré', 'Saved') : saved === 'saving' ? L('Enregistrement…', 'Saving…') : L('Non enregistré : espace insuffisant', 'Not saved: out of space')}</span><span className="gap" />
      <Btn kind="quiet" className="hide-m" active={panel === 'claude'} icon={<MessageSquareText size={16} />} title={L('Monter avec Claude', 'Edit with Claude')} onClick={() => set({ panel: panel === 'claude' ? 'media' : 'claude' })}>Claude</Btn><Btn kind="quiet" className="hide-m" label={`${L('Raccourcis clavier', 'Keyboard shortcuts')} (?)`} icon={<Keyboard size={18} />} onClick={() => set({ dialog: { type: 'shortcuts' } })} /><MenuBtn kind="quiet" label={L('Projet et réglages', 'Project and settings')} icon={<Settings2 size={18} />} items={() => [{ label: L('Enregistrer le projet et ses médias', 'Save project with media'), key: K('Ctrl+Maj+S'), run: () => void saveProjectFile().catch(fail) }, { label: L('Ouvrir un projet', 'Open project'), run: () => void chooseProject().catch(fail) }, { label: '', sep: true }, { label: L('Réglages', 'Settings'), run: () => set({ dialog: { type: 'settings' } }) }]} />
      <Btn kind="primary" icon={<Upload size={16} />} title={K('Ctrl+E')} disabled={!p.clips.length} onClick={() => set({ dialog: { type: 'export' } })}>{L('Exporter', 'Export')}</Btn>
    </header>
    <Rail />
    {showPanel && <aside className="panel" aria-label={L('Bibliothèque', 'Library')}><PanelBody panel={panel} /></aside>}
    <Viewer />
    {showInsp && <Inspector />}
    <div className="grip" onPointerDown={grip} role="separator" aria-orientation="horizontal" aria-label={L('Hauteur de la timeline', 'Timeline height')} />
    <Timeline />
    {mobile && <nav className="bottombar">{sel > 0 && <button type="button" onClick={() => { setSide('insp'); set({ sheet: true }) }}><SlidersHorizontal size={20} />{L('Régler', 'Adjust')}</button>}{PANELS.map(x => <button key={x.id} type="button" className={cx(sheet && side === 'panel' && panel === x.id && 'on')} onClick={() => { setSide('panel'); set({ panel: x.id, sheet: !(sheet && side === 'panel' && panel === x.id) }) }}>{x.icon}{x.name()}</button>)}</nav>}
  </div>
}
const BODY: Record<Panel, () => React.ReactNode> = { media: MediaPanel, transitions: TransitionsPanel, filters: FiltersPanel, effects: EffectsPanel, shapes: ShapesPanel, audio: AudioPanel, text: TextPanel, captions: CaptionsPanel, claude: ClaudePanel }
function PanelBody({ panel }: { panel: Panel }) {
  const B = BODY[panel]
  return <B key={panel} />
}
function Toasts() {
  const t = useStore(s => s.toasts), k = useStore(s => s.tasks)
  return <div className="toasts" role="status" aria-live="polite">
    {k.map(x => <div key={'k' + x.id} className="toast"><span>{x.label}</span><span className="bar"><i style={{ transform: `scaleX(${x.value ?? 0.15})` }} /></span>{x.value !== null && <span className="mono hint">{Math.round(x.value * 100)} %</span>}{x.cancel && <Btn kind="quiet" onClick={x.cancel}>{L('Annuler', 'Cancel')}</Btn>}</div>)}
    {t.map(x => <div key={x.id} className={cx('toast', x.kind)}><span>{x.text}</span>{x.action && <Btn kind="quiet" onClick={() => { dismiss(x.id); x.action!.run() }}>{x.action.label}</Btn>}<Btn kind="quiet" label={L('Fermer', 'Close')} icon={<X size={16} />} onClick={() => dismiss(x.id)} /></div>)}
  </div>
}
/** Raccourcis clavier, inactifs quand on tape du texte. */
function keys(e: KeyboardEvent) {
  const s = get(), el = e.target as HTMLElement
  if (s.view !== 'editor' || s.dialog || /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes((el as HTMLInputElement).type)) || el.isContentEditable) return
  const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), sh = e.shiftKey, p = s.project!
  const run = (f: () => unknown) => { e.preventDefault(); void f() }
  if (c) {
    if (k === 'z') return run(sh ? redo : undo)
    if (k === 'y') return run(redo)
    if (k === 'v') return run(e.altKey ? cmd.pasteLook : cmd.paste)
    const m: Record<string, () => unknown> = { c: cmd.copy, x: cmd.cut, d: cmd.duplicate, a: cmd.selectAll, g: sh ? cmd.ungroup : cmd.group, e: () => p.clips.length && set({ dialog: { type: 'export' } }), i: async () => importFiles(await pickFiles()), s: sh ? () => saveProjectFile().catch(fail) : async () => { await save() }, b: cmd.split }
    if (m[k]) run(m[k])
    return
  }
  if (e.altKey) return
  if (k === ' ') { if (el.tagName === 'BUTTON') el.blur(); return run(cmd.play) }
  if (el.tagName === 'INPUT' && k.startsWith('arrow')) return
  const speed = player?.playing ? Math.abs(player.rate) : 0
  const m: Record<string, () => unknown> = {
    s: cmd.split, q: () => cmd.trimTo('l'), w: () => cmd.trimTo('r'), a: () => set({ blade: false }), b: () => set({ blade: true }), f: cmd.freeze, m: cmd.marker, v: cmd.toggleOff, t: () => cmd.addText(),
    delete: () => cmd.remove(sh), backspace: () => cmd.remove(sh), arrowleft: () => (sh ? seek(time() - 1) : step(-1)), arrowright: () => (sh ? seek(time() + 1) : step(1)), arrowup: () => cmd.jump(-1), arrowdown: () => cmd.jump(1), home: () => seek(0), end: () => seek(1e9),
    k: () => player?.pause(), l: () => player?.play(player.playing && player.rate > 0 ? Math.min(4, speed * 2) : 1), j: () => player?.play(player.playing && player.rate < 0 ? Math.max(-4, -speed * 2) : -1), z: () => { if (sh) fitTimeline() }, '?': () => set({ dialog: { type: 'shortcuts' } }), escape: () => set({ sel: [], cut: null, blade: false, sheet: false }),
  }
  if (m[k]) run(m[k])
}
