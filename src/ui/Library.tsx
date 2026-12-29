import { useEffect, useState } from 'react'
import { AudioLines, Captions, Circle, Film, FileQuestion, FolderOpen, Import, Music, Palette, Plus, Search, Shapes, Sparkles, SquareSplitHorizontal, Type, Video, X, MessageSquareText } from 'lucide-react'
import type { Asset } from '../model.ts'
import { poster } from '../engine/media.ts'
import { type Panel, addAsset, importFiles, removeAsset, replaceFile, set, unlockAll, useProject, useStore } from '../store.ts'
import { pickFiles } from '../files.ts'
import { L, fmtDur, plural } from '../i18n.ts'
import { Bitmap, Btn, Empty, Menu, MenuBtn, cx } from './kit.tsx'

export const PANELS: { id: Panel; icon: React.ReactNode; name: () => string }[] = [
  { id: 'media', icon: <Film size={20} />, name: () => L('Médias', 'Media') },
  { id: 'text', icon: <Type size={20} />, name: () => L('Texte', 'Text') },
  { id: 'captions', icon: <Captions size={20} />, name: () => L('Sous-titres', 'Captions') },
  { id: 'audio', icon: <Music size={20} />, name: () => L('Sons', 'Audio') },
  { id: 'shapes', icon: <Shapes size={20} />, name: () => L('Formes', 'Shapes') },
  { id: 'transitions', icon: <SquareSplitHorizontal size={20} />, name: () => L('Transitions', 'Transitions') },
  { id: 'filters', icon: <Palette size={20} />, name: () => L('Filtres', 'Filters') },
  { id: 'effects', icon: <Sparkles size={20} />, name: () => L('Effets', 'Effects') },
  { id: 'claude', icon: <MessageSquareText size={20} />, name: () => 'Claude' },
]
export function Rail() {
  const panel = useStore(s => s.panel)
  return <nav className="rail" aria-label={L('Bibliothèque', 'Library')}>{PANELS.filter(x => x.id !== 'claude').map(x => <button key={x.id} type="button" className={cx(panel === x.id && 'on')} aria-pressed={panel === x.id} onClick={() => set({ panel: x.id })}>{x.icon}{x.name()}</button>)}</nav>
}
export function PanelHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return <header><h2>{title}</h2>{children}<span className="only-m"><Btn kind="quiet" label={L('Fermer', 'Close')} icon={<X size={18} />} onClick={() => set({ sheet: false, cut: null })} /></span></header>
}
export function SearchBox({ value, set: on, label }: { value: string; set: (v: string) => void; label: string }) {
  return <div className="search"><Search size={16} /><input className="field" type="search" placeholder={label} aria-label={label} value={value} onChange={e => on(e.target.value)} onKeyDown={e => e.stopPropagation()} /></div>
}
export function MediaPanel() {
  const p = useProject(), missing = useStore(s => s.missing), locked = useStore(s => s.locked), [q, setQ] = useState(''), used = new Set(p.clips.map(c => c.asset))
  const list = p.assets.filter(a => a.name.toLocaleLowerCase().includes(q.toLocaleLowerCase())).sort((a, b) => b.addedAt - a.addedAt)
  return <>
    <PanelHead title={L('Médias', 'Media')}>
      <MenuBtn kind="quiet" label={L('Enregistrer', 'Record')} icon={<Circle size={18} />} items={() => [
        { label: L('Écran', 'Screen'), run: () => set({ dialog: { type: 'record', mode: 'screen' } }) }, { label: L('Caméra', 'Camera'), run: () => set({ dialog: { type: 'record', mode: 'camera' } }) }, { label: L('Voix off', 'Voice-over'), run: () => set({ dialog: { type: 'record', mode: 'voice' } }) }]} />
      <Btn icon={<Import size={16} />} onClick={async () => { await importFiles(await pickFiles()) }}>{L('Importer', 'Import')}</Btn>
    </PanelHead>
    {locked.length > 0 && <div className="warn"><span>{L(`${plural(locked.length, 'fichier attend', 'fichiers attendent')} votre autorisation pour être relu${locked.length > 1 ? 's' : ''}.`, `${plural(locked.length, 'file needs', 'files need')} your permission to be read again.`)}</span><Btn kind="primary" icon={<FolderOpen size={16} />} onClick={() => void unlockAll()}>{L('Autoriser l’accès', 'Allow access')}</Btn></div>}
    {p.assets.length > 6 && <SearchBox value={q} set={setQ} label={L('Rechercher', 'Search')} />}
    <div className="scroll">
      {!p.assets.length && <Empty icon={<Video size={28} />}>{L('Importez des vidéos, des photos ou de la musique, ou déposez-les ici.', 'Import videos, photos or music, or drop them here.')}</Empty>}
      <div className="grid two">{list.map(a => <MediaTile key={a.id} a={a} used={used.has(a.id)} missing={missing.includes(a.id)} />)}</div>
    </div>
  </>
}
function MediaTile({ a, used, missing }: { a: Asset; used: boolean; missing: boolean }) {
  const [img, setImg] = useState<ImageBitmap | null>(null), stamp = useStore(s => s.stamp), [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => { if (img || a.kind === 'audio') return; let on = true; void poster(a).then(b => { if (on && b) setImg(b) }).catch(() => {}); return () => { on = false } }, [a, img, stamp, missing])
  const give = async () => { const [f] = await pickFiles({ multiple: false }); if (f) await replaceFile(a.id, f.file, f.handle) }
  return <div className="tile" draggable={!missing} onDragStart={e => { e.dataTransfer.setData('text/raccord', JSON.stringify({ asset: a.id })); e.dataTransfer.effectAllowed = 'copy' }} onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }) }}>
    <button type="button" className="pic" title={a.name} aria-label={`${L('Ajouter au montage :', 'Add to timeline:')} ${a.name}`} onClick={() => (missing ? void give() : addAsset(a.id))}>
      {missing ? <FileQuestion size={24} /> : a.kind === 'audio' ? <AudioLines size={24} /> : <Bitmap img={img} />}{a.duration > 0 && a.kind !== 'image' && <span className="dur">{fmtDur(a.duration)}</span>}{!missing && <span className="add"><Plus size={16} /></span>}
    </button>
    <span className={cx('nm', missing && 'miss')} title={a.name}>{missing ? L('À redonner : ', 'Provide: ') : ''}{a.name}</span>
    {menu && <Menu {...menu} close={() => setMenu(null)} items={[{ label: L('Ajouter au montage', 'Add to timeline'), run: () => addAsset(a.id), off: missing }, { label: L('Remplacer le fichier', 'Replace file'), run: () => void give() }, { label: '', sep: true }, { label: used ? L('Retirer du projet et du montage', 'Remove from project and timeline') : L('Retirer du projet', 'Remove from project'), danger: true, run: () => removeAsset(a.id) }]} />}
  </div>
}
