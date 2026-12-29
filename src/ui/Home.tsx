import { useEffect, useMemo, useState } from 'react'
import { Clapperboard, FolderOpen, Import, MoreHorizontal, Settings2 } from 'lucide-react'
import { RATIOS } from '../model.ts'
import { create, fail, importFiles, openSaved, refreshCards, set, toast, useStore } from '../store.ts'
import { deleteProject, loadProject, saveProject, type ProjectCard } from '../storage.ts'
import { pickFiles } from '../files.ts'
import { L, fmtDur } from '../i18n.ts'
import { chooseProject } from './Tools.tsx'
import { Btn, Logo, MenuBtn } from './kit.tsx'

export function Home() {
  const cards = useStore(s => s.cards)
  useEffect(() => { void refreshCards() }, [])
  const start = async () => { const f = await pickFiles(); if (f.length) { create(); await importFiles(f, { place: true }) } }
  return <main className="home"><div className="in">
    <header><Logo />Raccord<span className="gap" /><Btn kind="quiet" label={L('Réglages', 'Settings')} icon={<Settings2 size={18} />} onClick={() => set({ dialog: { type: 'settings' } })} /></header>
    <section style={{ display: 'grid', gap: 16 }}><h1>{L('Nouveau montage', 'New project')}</h1>
      <div className="start">{RATIOS.slice(0, 5).map(r => <button key={r.id} type="button" className="ratio" onClick={() => create({ w: r.w, h: r.h, fixed: true })}><i className="shape" style={{ width: 72 * Math.min(1, r.w / r.h), height: 72 * Math.min(1, r.h / r.w) }} /><span><b>{r.id}</b><small>{L(r.fr, r.en)}</small></span></button>)}</div>
      <div><Btn kind="primary" className="big" icon={<Import size={18} />} onClick={() => void start()}>{L('Commencer avec mes fichiers', 'Start with my files')}</Btn> <Btn className="big" icon={<FolderOpen size={18} />} onClick={() => void chooseProject().catch(fail)}>{L('Ouvrir un projet', 'Open project')}</Btn></div>
    </section>
    {cards.length > 0 && <section style={{ display: 'grid', gap: 16 }}><h1>{L('Projets récents', 'Recent projects')}</h1><div className="cards">{cards.map(c => <Card key={c.id} c={c} />)}</div></section>}
  </div></main>
}
function Card({ c }: { c: ProjectCard }) {
  const url = useMemo(() => (c.poster ? URL.createObjectURL(c.poster) : ''), [c.poster]), [edit, setEdit] = useState(false)
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const rename = async (name: string) => { setEdit(false); const p = await loadProject(c.id); if (p && name.trim()) { await saveProject({ ...p, name: name.trim() }, { duration: c.duration, poster: c.poster }); await refreshCards() } }
  const copy = async () => { const p = await loadProject(c.id); if (p) { await saveProject({ ...p, id: crypto.randomUUID(), name: `${p.name} ${L('(copie)', '(copy)')}`, updatedAt: Date.now() }, { duration: c.duration, poster: c.poster }); await refreshCards() } }
  return <div className="card">
    <button type="button" className="open" onClick={() => void openSaved(c.id)}><span className="pic">{url ? <img src={url} alt="" /> : <Clapperboard size={24} />}</span>{!edit && <span><b>{c.name}</b><small>{fmtDur(c.duration)} · {new Date(c.updatedAt).toLocaleDateString(L('fr', 'en'), { day: 'numeric', month: 'short' })}</small></span>}</button>
    {edit && <input className="field" autoFocus defaultValue={c.name} aria-label={L('Nom du projet', 'Project name')} onBlur={e => void rename(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />}
    <span className="more"><MenuBtn kind="quiet" label={L('Actions', 'Actions')} icon={<MoreHorizontal size={18} />} items={() => [{ label: L('Renommer', 'Rename'), run: () => setEdit(true) }, { label: L('Dupliquer', 'Duplicate'), run: () => void copy() }, { label: '', sep: true }, { label: L('Supprimer', 'Delete'), danger: true, run: () => set({ dialog: { type: 'confirm', title: L('Supprimer ce projet ?', 'Delete this project?'), body: L(`« ${c.name} » sera effacé de cet appareil. Vos fichiers d’origine ne sont pas touchés.`, `“${c.name}” will be erased from this device. Your original files are not touched.`), ok: L('Supprimer', 'Delete'), danger: true, run: () => void deleteProject(c.id).then(() => { toast(L('Projet supprimé', 'Project deleted')); return refreshCards() }) } }) }]} /></span>
  </div>
}
