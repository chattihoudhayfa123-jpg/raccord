import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Copy, KeyRound, Square, Trash2, Unplug, X } from 'lucide-react'
import { L, lang } from '../i18n.ts'
import { toast } from '../store.ts'
import { connect, off, stopJobs, useLink } from '../claude/link.ts'
import { CHAT_MODELS, ask, clear, halt, setKey, setModel, useChat, type ChatModel } from '../claude/chat.ts'
import { SKILLS } from '../claude/skills.ts'
import { native } from '../files.ts'
import { Btn, Seg, Select, cx } from './kit.tsx'
import { PanelHead } from './Library.tsx'
import { useMobile } from './hooks.ts'

const GUIDE = () => `https://raccord.onrender.com/${lang === 'fr' ? '' : 'en/'}claude.html`
const PACK = 'https://github.com/chattihoudhayfa123-jpg/raccord/releases/latest/download/Raccord-Claude.mcpb'
const phone = () => /Android|iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))

export function ClaudePanel() {
  const link = useLink(), chat = useChat(), [tab, setTab] = useState<'app' | 'key'>(phone() || (chat.key && !link.on) ? 'key' : 'app')
  return <>
    <PanelHead title="Claude">{tab === 'key' && chat.lines.length > 0 && <Btn kind="quiet" label={L('Nouvelle conversation', 'New conversation')} icon={<Trash2 size={16} />} onClick={clear} />}</PanelHead>
    {!phone() && <div className="claude-tabs"><Seg label={L('Façon de se connecter', 'How to connect')} value={tab} set={setTab} options={[{ v: 'app', label: L('Mon Claude', 'My Claude') }, { v: 'key', label: L('Clé API', 'API key') }]} /></div>}
    {tab === 'app' ? <Local /> : chat.key ? <Talk /> : <Key />}
  </>
}
function Code({ children }: { children: string }) {
  return <div className="code"><code>{children}</code><Btn kind="quiet" label={L('Copier', 'Copy')} icon={<Copy size={14} />} onClick={() => void navigator.clipboard.writeText(children).then(() => toast(L('Copié', 'Copied')))} /></div>
}
const Private = () => <p className="hint">{L('Claude reçoit les images et les paroles qu’il consulte, pas vos fichiers entiers. Sans cette connexion, rien ne quitte votre appareil. ', 'Claude receives the frames and speech it looks at, not your whole files. Without this connection, nothing leaves your device. ')}<a className="link" href={GUIDE()} target="_blank" rel="noreferrer">{L('Guide complet', 'Full guide')}</a></p>
function Local() {
  const s = useLink()
  if (s.peers.length) return <div className="scroll pad claude">
    <p className="linked"><i className="dot ok" />{L('Relié à ', 'Connected to ')}{s.peers.map(p => p.name).join(', ')}</p>
    {s.busy ? <p className="doing"><i className="dot run" /><span>{s.busy}</span><button type="button" className="link" onClick={stopJobs}>{L('Arrêter', 'Stop')}</button></p> : <p className="hint">{L('Demandez votre montage dans Claude. Les changements apparaissent ici, et Ctrl+Z les annule un par un.', 'Ask for your edit in Claude. Changes show up here, and Ctrl+Z undoes them one by one.')}</p>}
    <h3>{L('À demander, par exemple', 'Things to ask')}</h3>
    <ul className="asks">{[
      L('Importe les vidéos de mon dossier Vacances et fais un film de deux minutes', 'Import the videos in my Holiday folder and make a two-minute film'),
      L('Enlève les silences et les phrases ratées, puis ajoute des sous-titres', 'Remove the silences and failed takes, then add captions'),
      L('Trouve les trois meilleurs passages pour en faire des vidéos verticales', 'Find the three best moments for vertical videos'),
    ].map(t => <li key={t}>{t}</li>)}</ul>
    <Know />
    <Btn icon={<Unplug size={16} />} onClick={off}>{L('Déconnecter', 'Disconnect')}</Btn><Private />
  </div>
  return <div className="scroll pad claude">
    <p>{L('Reliez Claude à Raccord : vous décrivez le montage, il le fait ici, sous vos yeux.', 'Connect Claude to Raccord: you describe the edit, it makes it here in front of you.')}</p>
    <h3>{L('Avec Claude sur ordinateur', 'With Claude for desktop')}</h3>
    <ol><li><a href={PACK} target="_blank" rel="noreferrer">{L('Téléchargez l’extension Raccord', 'Download the Raccord extension')}</a></li><li>{L('Ouvrez le fichier avec Claude et acceptez l’installation', 'Open the file with Claude and accept the installation')}</li></ol>
    <h3>{L('Avec Claude Code', 'With Claude Code')}</h3>
    <Code>/plugin marketplace add chattihoudhayfa123-jpg/raccord</Code><Code>/plugin install raccord@raccord</Code>
    <Btn kind="primary" disabled={s.looking} onClick={connect}>{s.looking ? L('Recherche de Claude…', 'Looking for Claude…') : L('Connecter', 'Connect')}</Btn>
    {s.on && !s.looking && s.problem === 'absent' && <p className="hint" role="status">{L('Claude n’est pas encore là. Gardez-le ouvert avec l’extension installée : la connexion se fera toute seule. ', 'Claude is not there yet. Keep it open with the extension installed: the connection will happen by itself. ')}{!native && L('Si le navigateur demande l’accès aux applications de l’appareil, acceptez-le. Safari ne le permet pas : utilisez Chrome, Edge, Firefox ou l’application Raccord.', 'If the browser asks for access to apps on this device, allow it. Safari does not support this: use Chrome, Edge, Firefox or the Raccord app.')}</p>}
    {s.problem === 'elsewhere' && <p className="hint" role="status">{L('Claude est maintenant relié à une autre fenêtre de Raccord.', 'Claude is now connected to another Raccord window.')}</p>}
    <Private />
  </div>
}
const Know = () => <details className="know"><summary>{L(`${SKILLS.length} guides de montage inclus`, `${SKILLS.length} editing guides included`)}</summary><ul>{NAMES().filter(([id]) => SKILLS.some(s => s.name === id)).map(([id, t]) => <li key={id}>{t}</li>)}</ul></details>
const NAMES = (): [string, string][] => [
  ['raccord', L('Méthode de montage', 'Editing method')], ['talking-head', L('Personne face caméra', 'Someone speaking to camera')], ['short-vertical', L('Vidéos verticales courtes', 'Short vertical videos')], ['clips-from-long', L('Extraits d’un long enregistrement', 'Clips from a long recording')],
  ['story', L('Voyage, famille, événement', 'Travel, family, events')], ['captions', L('Sous-titres et accessibilité', 'Captions and accessibility')], ['sound', L('Voix, musique, bruitages', 'Voice, music, sound effects')], ['colour', L('Couleurs', 'Colour')], ['final-check', L('Vérification finale', 'Final check')],
]
function Key() {
  const [k, set] = useState('')
  return <div className="scroll pad claude">
    <p>{L('Avec votre propre clé API d’Anthropic, vous parlez à Claude ici. L’utilisation est facturée par Anthropic au compte de la clé.', 'With your own Anthropic API key, you talk to Claude here. Anthropic bills usage to the account that owns the key.')}</p>
    <form onSubmit={e => { e.preventDefault(); if (k.trim()) setKey(k) }}>
      <label htmlFor="ck">{L('Clé API', 'API key')}</label>
      <input id="ck" className="field mono" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={k} onChange={e => set(e.target.value)} />
      <Btn kind="primary" type="submit" disabled={k.trim().length < 20} icon={<KeyRound size={16} />}>{L('Garder sur cet appareil', 'Keep on this device')}</Btn>
    </form>
    <p className="hint">{L('La clé reste dans ce navigateur et n’est envoyée qu’à Anthropic. N’en mettez pas sur un ordinateur partagé. ', 'The key stays in this browser and is only sent to Anthropic. Do not enter one on a shared computer. ')}<a className="link" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">{L('Créer une clé', 'Create a key')}</a></p>
    <Private />
  </div>
}
/** Le texte de Claude peut contenir du gras et du code : rendus sans HTML. */
const rich = (t: string) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((s, i) => (s.startsWith('**') && s.length > 4 ? <strong key={i}>{s.slice(2, -2)}</strong> : s.startsWith('`') && s.length > 2 ? <code key={i}>{s.slice(1, -1)}</code> : s))
function Talk() {
  const c = useChat(), [t, set] = useState(''), box = useRef<HTMLDivElement>(null), mobile = useMobile(), last = c.lines.at(-1)
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [c.lines.length, last?.text])
  const send = () => { if (t.trim() && !c.busy) { void ask(t); set('') } }
  return <>
    <div className="scroll talk" ref={box} role="log" aria-label={L('Conversation avec Claude', 'Conversation with Claude')}>
      {!c.lines.length && <><p>{L('Décrivez le montage voulu : la durée, le public, ce qui doit rester.', 'Describe the edit you want: length, audience, what must stay.')}</p><Know /><Private /></>}
      {c.lines.map(l => l.who === 'step' ? <p key={l.id} className="step">{l.state === 'run' ? <i className="dot run" /> : l.state === 'ok' ? <Check size={14} /> : <X size={14} />}{l.text}</p> : <p key={l.id} className={cx('say', l.who)}>{l.who === 'claude' ? rich(l.text) : l.text}</p>)}
      {c.busy && last?.who !== 'step' && last?.who !== 'claude' && <p className="step"><i className="dot run" />{L('Claude réfléchit', 'Claude is thinking')}</p>}
    </div>
    <form className="ask" onSubmit={e => { e.preventDefault(); send() }}>
      <textarea aria-label={L('Message pour Claude', 'Message to Claude')} placeholder={L('Coupe les silences et ajoute un titre', 'Cut the silences and add a title')} rows={3} value={t} onChange={e => set(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !mobile) { e.preventDefault(); send() } }} />
      <div><Select<ChatModel> label={L('Modèle', 'Model')} value={c.model} set={setModel} options={CHAT_MODELS.map(m => ({ v: m.v, label: m.label }))} />
        {c.cost > 0 && <span className="mono hint" title={L('Estimation, facturée par Anthropic', 'Estimate, billed by Anthropic')}>≈ {c.cost < 0.01 ? '0.01' : c.cost.toFixed(2)} $</span>}<span className="gap" />
        <Btn kind="quiet" label={L('Retirer la clé', 'Remove key')} icon={<KeyRound size={16} />} onClick={() => { clear(); setKey(null) }} />
        {c.busy ? <Btn label={L('Arrêter', 'Stop')} icon={<Square size={14} />} onClick={halt} /> : <Btn kind="primary" type="submit" label={L('Envoyer', 'Send')} icon={<ArrowUp size={16} />} disabled={!t.trim()} />}</div>
    </form>
  </>
}
