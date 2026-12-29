import { useEffect, useState } from 'react'
import { set, setSettings, useStore, type Dialog } from '../store.ts'
import { usage } from '../storage.ts'
import { L, fmtSize, lang, setLang, type Lang } from '../i18n.ts'
import { Btn, K, Modal, Row, Seg, Select, Switch } from './kit.tsx'
import { AutoCaptionsDialog, RecordDialog, SilencesDialog } from './Tools.tsx'
import { ExportDialog } from './ExportDialog.tsx'

const close = () => set({ dialog: null })
export function Dialogs() {
  const d = useStore(s => s.dialog)
  if (!d) return null
  if (d.type === 'export') return <ExportDialog />
  if (d.type === 'settings') return <Settings />
  if (d.type === 'shortcuts') return <Shortcuts />
  if (d.type === 'confirm') return <Confirm d={d} />
  if (d.type === 'record') return <RecordDialog mode={d.mode} />
  if (d.type === 'silences') return <SilencesDialog clip={d.clip} />
  if (d.type === 'autocaptions') return <AutoCaptionsDialog />
  return null
}
function Confirm({ d }: { d: Extract<Dialog, { type: 'confirm' }> }) {
  return <Modal title={d.title} close={close} foot={<><Btn onClick={close}>{L('Annuler', 'Cancel')}</Btn><Btn kind={d.danger ? 'danger' : 'primary'} onClick={() => { close(); d.run() }}>{d.ok}</Btn></>}><p>{d.body}</p></Modal>
}
function Settings() {
  const s = useStore(s => s.settings), [u, setU] = useState({ used: 0, quota: 0 })
  useEffect(() => { void usage().then(setU) }, [])
  return <Modal title={L('Réglages', 'Settings')} close={close} foot={<Btn kind="primary" onClick={close}>{L('Terminer', 'Done')}</Btn>}>
    <Row label={L('Langue', 'Language')}><Seg<Lang> label={L('Langue', 'Language')} value={lang} set={v => { setLang(v); set({ stamp: Date.now() }); location.hash = ''; dispatchEvent(new Event('raccord:lang')) }} options={[{ v: 'fr', label: 'Français' }, { v: 'en', label: 'English' }]} /></Row>
    <Row label={L('Thème', 'Theme')}><Seg label={L('Thème', 'Theme')} value={s.theme} set={theme => setSettings({ theme })} options={[{ v: 'dark', label: L('Sombre', 'Dark') }, { v: 'light', label: L('Clair', 'Light') }]} /></Row>
    <Row label={L('Aperçu', 'Preview')}><Select label={L('Qualité de l’aperçu', 'Preview quality')} value={s.previewHeight} set={previewHeight => setSettings({ previewHeight })} options={[1080, 720, 480, 360].map(v => ({ v, label: `${v}p` }))} /></Row>
    <Switch on={s.snap} set={snap => setSettings({ snap })}>{L('Accrocher aux bords des clips', 'Snap to clip edges')}</Switch>
    <Switch on={s.magnet} set={magnet => setSettings({ magnet })}>{L('Garder les plans de la piste principale collés', 'Keep main track clips together')}</Switch>
    <p className="hint">{L(`Vos projets et fichiers occupent ${fmtSize(u.used)} sur cet appareil.`, `Your projects and files use ${fmtSize(u.used)} on this device.`)}</p>
    <p className="hint">{L('Raccord est un logiciel libre (licence MIT). Aucun fichier n’est envoyé en ligne, sauf ce que Claude consulte si vous le connectez.', 'Raccord is free software (MIT license). No file is sent online, except what Claude looks at if you connect it.')} <a className="link" href="./licences.txt" target="_blank" rel="noreferrer">{L('Licences des composants', 'Component licences')}</a></p>
  </Modal>
}
const KEYS = (): [string, [string, string][]][] => [
  [L('Lecture', 'Playback'), [[K('Espace'), L('Lire ou mettre en pause', 'Play or pause')], ['J  K  L', L('Reculer, arrêter, avancer', 'Reverse, stop, forward')], ['← →', L('Une image', 'One frame')], [K('Maj+← →'), L('Une seconde', 'One second')], ['↑ ↓', L('Coupe précédente ou suivante', 'Previous or next cut')], [L('Origine  Fin', 'Home  End'), L('Début ou fin', 'Start or end')]]],
  [L('Montage', 'Editing'), [['S', L('Couper à la tête de lecture', 'Split at playhead')], ['Q  W', L('Rogner à gauche ou à droite', 'Trim left or right')], ['A  B', L('Sélection ou lame', 'Select or blade')], ['F', L('Arrêt sur image', 'Freeze frame')], ['M', L('Repère', 'Marker')], ['V', L('Désactiver le clip', 'Disable clip')], [K('Suppr'), L('Supprimer', 'Delete')], [K('Maj+Suppr'), L('Supprimer et refermer', 'Ripple delete')], ['Alt', L('Maintenir : sans accroche', 'Hold: no snapping')]]],
  [L('Édition', 'Edit'), [[K('Ctrl+Z'), L('Annuler', 'Undo')], [K('Ctrl+Maj+Z'), L('Rétablir', 'Redo')], [K('Ctrl+C / X / V'), L('Copier, couper, coller', 'Copy, cut, paste')], [K('Ctrl+Alt+V'), L('Coller les réglages', 'Paste attributes')], [K('Ctrl+D'), L('Dupliquer', 'Duplicate')], [K('Ctrl+G'), L('Grouper', 'Group')], [K('Ctrl+A'), L('Tout sélectionner', 'Select all')]]],
  [L('Projet', 'Project'), [[K('Ctrl+I'), L('Importer', 'Import')], [K('Ctrl+E'), L('Exporter', 'Export')], ['T', L('Ajouter un titre', 'Add title')], [K('Maj+Z'), L('Tout voir', 'Zoom to fit')], ['?', L('Cette liste', 'This list')]]],
]
const Shortcuts = () => <Modal wide title={L('Raccourcis clavier', 'Keyboard shortcuts')} close={close}><div style={{ display: 'grid', gap: 24, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>{KEYS().map(([t, l]) => <section key={t}><h3 style={{ marginBottom: 8 }}>{t}</h3>{l.map(([k, d]) => <div key={k} className="row"><span className="lab" style={{ flex: 1 }}>{d}</span><kbd style={{ marginLeft: 'auto' }}>{k}</kbd></div>)}</section>)}</div></Modal>
