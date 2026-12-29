import { useEffect, useMemo, useRef, useState } from 'react'
import { Circle, Pause, Play, Square } from 'lucide-react'
import { type Clip, type Project, clamp, duration, end, hasSound, sourceTime, uid } from '../model.ts'
import { pcm } from '../engine/media.ts'
import { renderMix } from '../engine/audio.ts'
import { measure } from '../engine/dsp.ts'
import { gainFor, to16k } from '../engine/analysis.ts'
import { LANGS, MODELS, modelInfo, transcribe, type WhisperSize } from '../engine/transcribe.ts'
import { SHORT, optionsFor, toCaptions, toClips } from '../engine/captions.ts'
import { RecorderError, canCamera, canScreen, canSystemAudio, devices, startRecording, type Device, type Session } from '../engine/recorder.ts'
import { edit, fail, get, importFiles, open, ops, player, set, setSettings, task, time, toast, useProject, useStore } from '../store.ts'
import { storeFile, saveProject } from '../storage.ts'
import { packProject, unpackProject } from '../projectfile.ts'
import { pickFiles, safeName, saveBlob } from '../files.ts'
import { L, fmtDur, fmtSize, plural } from '../i18n.ts'
import { Btn, Modal, Row, Seg, Select, Slider, Switch } from './kit.tsx'
import { putCaptions } from './Words.tsx'

const close = () => set({ dialog: null })

// --- Enregistrement -------------------------------------------------------------
type Mode = 'screen' | 'camera' | 'voice'
const Live = ({ s, small }: { s: MediaStream; small?: boolean }) => { const r = useRef<HTMLVideoElement>(null); useEffect(() => { r.current!.srcObject = s; void r.current!.play().catch(() => {}) }, [s]); return <video ref={r} muted playsInline className={small ? 'live small' : 'live'} /> }
export function RecordDialog({ mode }: { mode: Mode }) {
  const [o, setO] = useState({ screen: mode === 'screen' && canScreen(), camera: mode === 'camera', mic: true, system: mode === 'screen' && canSystemAudio() }), [dev, setDev] = useState<{ cameras: Device[]; mics: Device[] }>({ cameras: [], mics: [] }), [cam, setCam] = useState(''), [mic, setMic] = useState('')
  const [s, setS] = useState<Session | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [, tick] = useState(0), ref = useRef<Session | null>(null), at = useRef(0)
  useEffect(() => { void devices().then(setDev); return () => { void ref.current?.cancel(); if (mode === 'voice') player?.pause() } }, [])
  useEffect(() => { if (!s) return; const i = setInterval(() => tick(n => n + 1), 60); return () => clearInterval(i) }, [s])
  const go = async () => {
    setErr(''); setBusy(true); at.current = time()
    try {
      const r = await startRecording({ screen: o.screen, camera: o.camera, mic: o.mic || mode === 'voice', systemAudio: o.system && o.screen, cameraId: cam || undefined, micId: mic || undefined, countdown: 3 })
      ref.current = r; r.onended = m => { toast(m); void stop() }
      setS(r); void devices().then(setDev)
      if (mode === 'voice') void r.started.then(() => { if (ref.current === r && time() < duration(get().project!) - 0.05) player?.play(1) }).catch(() => {})
    } catch (e) { setErr(e instanceof RecorderError ? e.message : L('L’enregistrement n’a pas pu commencer.', 'Recording could not start.')) } finally { setBusy(false) }
  }
  const stop = async () => {
    const r = ref.current
    if (!r) return
    ref.current = null; setBusy(true); if (mode === 'voice') player?.pause()
    try {
      const files = await r.stop()
      if (!files.length) return close()
      const [first, ...rest] = await importFiles(files.map(file => ({ file })))
      edit(L('Ajouter l’enregistrement', 'Add recording'), p => {
        const a = p.assets.find(a => a.id === first.id)!, c = ops.addClip(p, ops.clipFromAsset(p, a), at.current, mode === 'voice' ? {} : { insert: true, magnet: get().settings.magnet })
        for (const x of rest) { const b = p.assets.find(q => q.id === x.id)!, d = ops.clipFromAsset(p, b); if (b.kind === 'video') Object.assign(d, { scale: 0.28, x: 0.33, y: 0.33, radius: 0.12 }); ops.addClip(p, d, c.start) }
      })
      close()
    } catch (e) { fail(e, L('L’enregistrement n’a pas pu être ajouté.', 'The recording could not be added.')); close() }
  }
  const wait = s?.countdown() ?? 0, main = s?.streams.screen ?? s?.streams.camera, lvl = s?.level() ?? 0
  return <Modal title={mode === 'voice' ? L('Voix off', 'Voice-over') : L('Enregistrer', 'Record')} close={close} foot={s ? <><Btn icon={s.phase === 'paused' ? <Play size={16} /> : <Pause size={16} />} disabled={!!wait || busy} onClick={() => { if (s.phase === 'paused') { s.resume(); if (mode === 'voice') player?.play(1) } else { s.pause(); if (mode === 'voice') player?.pause() } }}>{s.phase === 'paused' ? L('Reprendre', 'Resume') : L('Pause', 'Pause')}</Btn><Btn kind="primary" disabled={busy || !!wait} icon={<Square size={16} />} onClick={() => void stop()}>{L('Arrêter', 'Stop')}</Btn></> : <Btn kind="primary" disabled={busy || !(o.screen || o.camera || o.mic)} icon={<Circle size={16} />} onClick={() => void go()}>{L('Enregistrer', 'Record')}</Btn>}>
    {s ? <div className="rec">{main && <div className="livebox"><Live s={main} />{s.streams.screen && s.streams.camera && <Live small s={s.streams.camera} />}</div>}<div className="row"><span className="mono big" role="timer">{wait ? Math.ceil(wait) : fmtDur(s.seconds())}</span><span className="hint">{wait ? L('Départ dans un instant', 'Starting shortly') : s.phase === 'paused' ? L('En pause', 'Paused') : L('Enregistrement en cours', 'Recording')}</span><span className="vu" role="meter" aria-label={L('Niveau du micro', 'Microphone level')} aria-valuenow={Math.round(lvl * 100)}><i style={{ transform: `scaleX(${lvl})` }} /></span></div></div>
      : <>
        {mode !== 'voice' && <><Switch on={o.screen} set={v => setO({ ...o, screen: v && canScreen() })}>{canScreen() ? L('Écran', 'Screen') : L('Écran (impossible sur cet appareil)', 'Screen (not possible on this device)')}</Switch>{o.screen && canSystemAudio() && <Switch on={o.system} set={v => setO({ ...o, system: v })}>{L('Son de l’ordinateur', 'Computer audio')}</Switch>}<Switch on={o.camera} set={v => setO({ ...o, camera: v && canCamera() })}>{L('Caméra', 'Camera')}</Switch><Switch on={o.mic} set={v => setO({ ...o, mic: v })}>{L('Micro', 'Microphone')}</Switch></>}
        {o.camera && dev.cameras.length > 1 && <Row label={L('Caméra', 'Camera')}><Select label={L('Caméra', 'Camera')} value={cam} set={setCam} options={[{ v: '', label: L('Par défaut', 'Default') }, ...dev.cameras.map(d => ({ v: d.id, label: d.label }))]} /></Row>}
        {(o.mic || mode === 'voice') && dev.mics.length > 1 && <Row label={L('Micro', 'Microphone')}><Select label={L('Micro', 'Microphone')} value={mic} set={setMic} options={[{ v: '', label: L('Par défaut', 'Default') }, ...dev.mics.map(d => ({ v: d.id, label: d.label }))]} /></Row>}
        <p className="hint">{mode === 'voice' ? L('Le montage défile pendant que vous parlez. Votre voix se pose à la tête de lecture.', 'The timeline plays while you talk. Your voice lands at the playhead.') : L('L’écran et la caméra donnent deux clips séparés : vous pourrez déplacer votre visage après coup.', 'Screen and camera become two separate clips, so you can move your face around afterwards.')}</p>
        {err && <p className="err" role="alert">{err}</p>}
      </>}
  </Modal>
}

// --- Silences ---------------------------------------------------------------------
/** Son de la source couvert par un clip (dans l'ordre de la source). */
async function soundOf(c: Clip) { const a = sourceTime(c, 0), b = sourceTime(c, c.dur), lo = Math.min(a, b), hi = Math.max(a, b); return { lo, hi, data: await pcm(c.asset!, lo, hi) } }
export function SilencesDialog({ clip }: { clip: string }) {
  const p = useProject(), c = p.clips.find(x => x.id === clip), [th, setTh] = useState(-28), [min, setMin] = useState(0.5), [pad, setPad] = useState(0.1), [src, setSrc] = useState<Awaited<ReturnType<typeof soundOf>> | null>(null)
  useEffect(() => { let on = true; if (c) void soundOf(c).then(s => { if (on) setSrc(s) }).catch(e => { fail(e); close() }); return () => { on = false } }, [clip])
  const [raw, setRaw] = useState<{ a: number; b: number }[] | null>(null), sp = c?.speed ?? 1
  useEffect(() => { if (!src) return; let on = true; const t = setTimeout(() => void measure.silences(src.data, { threshold: th, min: min * sp, pad: pad * sp }).then(r => { if (on) setRaw(r) }).catch(fail), 120); return () => { on = false; clearTimeout(t) } }, [src, th, min, pad])
  const cuts = useMemo(() => (raw && c ? raw.map(r => { const a = r.a / sp, b = r.b / sp; return c.reverse ? { a: end(c) - b, b: end(c) - a } : { a: c.start + a, b: c.start + b } }) : []), [raw])
  if (!c) return null
  const lost = cuts.reduce((s, r) => s + r.b - r.a, 0)
  return <Modal title={L('Couper les silences', 'Remove silences')} close={close} foot={<><Btn onClick={close}>{L('Annuler', 'Cancel')}</Btn><Btn kind="primary" disabled={!cuts.length || !!c.ramp} onClick={() => { edit(L('Couper les silences', 'Remove silences'), q => ops.cutRanges(q, c.id, cuts, { magnet: get().settings.magnet }), () => []); close(); toast(plural(cuts.length, L('silence coupé', 'silence removed'), L('silences coupés', 'silences removed'))) }}>{L('Couper', 'Remove')}</Btn></>}>
    {c.ramp ? <p>{L('Retirez d’abord la rampe de vitesse de ce clip.', 'Remove the speed ramp from this clip first.')}</p> : <><p role="status">{!raw ? L('Analyse du son…', 'Analysing audio…') : cuts.length ? `${plural(cuts.length, L('silence trouvé', 'silence found'), L('silences trouvés', 'silences found'))} · ${fmtDur(lost)} ${L('de moins', 'shorter')}` : L('Aucun silence avec ces réglages', 'No silence with these settings')}</p>
      <Slider label={L('Sensibilité', 'Sensitivity')} value={th} min={-50} max={-10} def={-28} unit=" dB" set={setTh} /><Slider label={L('Durée mini.', 'Min. length')} value={min} min={0.15} max={3} step={0.05} digits={2} def={0.5} unit=" s" set={setMin} /><Slider label={L('Marge', 'Padding')} value={pad} min={0} max={0.5} step={0.01} digits={2} def={0.1} unit=" s" set={setPad} /></>}
  </Modal>
}

// --- Sous-titres automatiques -------------------------------------------------------
export function AutoCaptionsDialog() {
  const p = useProject(), sel = useStore(s => s.sel), saved = useStore(s => s.settings.whisper), [model, setModel] = useState<WhisperSize>(saved ?? 'base'), [language, setLanguage] = useState('auto'), [tr, setTr] = useState(false), [part, setPart] = useState(false), [short, setShort] = useState(p.h > p.w), [info, setInfo] = useState<{ ready: boolean; bytes: number } | null>(null)
  useEffect(() => { let on = true; setInfo(null); void modelInfo(model).then(i => { if (on) setInfo(i) }); return () => { on = false } }, [model])
  const voices = p.clips.filter(c => hasSound(p, c) && !c.muted && !c.off), picked = voices.filter(c => sel.includes(c.id))
  const go = () => {
    setSettings({ whisper: model }); close()
    const src = part && picked.length ? picked : voices.some(c => c.kind === 'video' || c.duck === undefined) ? voices.filter(c => !c.duck) : voices, a = Math.min(...src.map(c => c.start)), b = Math.max(...src.map(end)), ids = new Set(src.map(c => c.id))
    void task(L('Préparation du son', 'Preparing audio'), async (report, signal) => {
      const q: Project = { ...p, clips: p.clips.filter(c => ids.has(c.id)) }, out = new Float32Array(Math.ceil((b - a) * 16000)), STEP = 60
      for (let t = 0; t < b - a; t += STEP) { signal.throwIfAborted(); const n = Math.min(STEP, b - a - t), m = await renderMix(q, a + t, a + t + n), d = to16k([m.getChannelData(0), m.getChannelData(1)]); out.set(d.subarray(0, out.length - Math.round(t * 16000)), Math.round(t * 16000)); report((t + n) / (b - a)) }
      const r = await transcribe(out, { model, lang: language, translate: tr && model !== 'tiny' }, { signal, onProgress: x => report(x.x, x.step === 'download' ? `${L('Téléchargement du modèle', 'Downloading model')}${x.total ? ` (${fmtSize(x.total)})` : ''}` : x.step === 'load' ? L('Ouverture du modèle', 'Opening model') : L('Écoute des voix', 'Listening')) })
      if (!get().project || get().project!.id !== p.id) return
      const cues = toCaptions(r.words, short ? SHORT : optionsFor(p, false))
      if (!cues.length) return toast(L('Aucune parole reconnue.', 'No speech recognised.'))
      putCaptions(toClips(cues, { at: a }), L('Sous-titres automatiques', 'Auto captions'), true)
      set({ panel: 'captions' }); toast(L(`${plural(cues.length, 'sous-titre créé', 'sous-titres créés')}. Relisez-les : la reconnaissance peut se tromper.`, `${plural(cues.length, 'caption', 'captions')} created. Please review them: recognition can make mistakes.`), { ms: 7000 })
    })
  }
  const old = p.clips.some(c => c.caption)
  return <Modal title={L('Sous-titres automatiques', 'Auto captions')} close={close} foot={<Btn kind="primary" disabled={!voices.length} onClick={go}>{info && !info.ready ? `${L('Télécharger et lancer', 'Download and start')} (${fmtSize(info.bytes)})` : L('Lancer', 'Start')}</Btn>}>
    {!voices.length && <p>{L('Le montage ne contient aucun son.', 'The timeline has no sound.')}</p>}
    <Row label={L('Langue', 'Language')}><Select label={L('Langue parlée', 'Spoken language')} value={language} set={setLanguage} options={LANGS.map(l => ({ v: l.id, label: L(l.fr, l.en) }))} /></Row>
    <Row label={L('Précision', 'Accuracy')}><Seg label={L('Précision', 'Accuracy')} value={model} set={setModel} options={MODELS.map(m => ({ v: m.id, label: L(m.fr, m.en) }))} /></Row>
    <Switch on={short} set={setShort}>{L('Deux ou trois mots à la fois', 'Two or three words at a time')}</Switch>
    {model !== 'tiny' && <Switch on={tr} set={setTr}>{L('Traduire en anglais', 'Translate to English')}</Switch>}
    {picked.length > 0 && <Switch on={part} set={setPart}>{L('Seulement les clips sélectionnés', 'Selected clips only')}</Switch>}
    <p className="hint">{L('La reconnaissance se fait sur cet appareil, votre son n’est pas envoyé. Le modèle vient de huggingface.co au premier usage, puis fonctionne hors ligne.', 'Recognition runs on this device; your audio is not sent. The model comes from huggingface.co on first use, then works offline.')}{old ? ' ' + L('Les sous-titres existants seront remplacés.', 'Existing captions will be replaced.') : ''}</p>
  </Modal>
}

// --- Outils du son -------------------------------------------------------------------
export function markBeats(c: Clip) {
  void task(L('Recherche du rythme', 'Finding the beat'), async () => {
    const s = await soundOf(c), b = await measure.beats(s.data)
    if (!b.beats.length || b.sure < 0.1) return toast(L('Aucun rythme net dans ce son.', 'No clear beat in this audio.'))
    edit(L('Repères sur le rythme', 'Beat markers'), p => { for (const t of b.beats) { const at = c.start + t / c.speed; if (at < end(c) && !p.markers.some(m => Math.abs(m.t - at) < 0.02)) p.markers.push({ id: uid(), t: at, name: '', color: b.strong.some(x => Math.abs(x - t) < 0.01) ? '#f0803c' : '#8a8a8a' }) } p.markers.sort((x, y) => x.t - y.t) })
    toast(`${Math.round(b.bpm * c.speed)} BPM · ${plural(b.beats.length, L('repère posé', 'marker added'), L('repères posés', 'markers added'))}`)
  })
}
/** Amène les clips au même volume perçu (-16 LUFS, courant en ligne). */
export function evenVolume(clips: Clip[]) {
  return task(L('Mesure du volume', 'Measuring loudness'), async (report, signal) => {
    const gains = new Map<string, number>()
    for (const [i, c] of clips.entries()) { signal.throwIfAborted(); const s = await soundOf(c), m = await measure.loudness(s.data); gains.set(c.id, clamp(gainFor(-16, m.lufs, m.crest), 0.05, 4)); report((i + 1) / clips.length) }
    edit(L('Égaliser le volume', 'Even out volume'), p => { for (const c of p.clips) { const g = gains.get(c.id); if (g) c.volume = Math.round(g * 100) / 100 } })
    toast(L('Volume égalisé', 'Volume evened out'))
  })
}

// --- Fichier de projet ------------------------------------------------------------------
export async function saveProjectFile() {
  const p = get().project!, { blob, missing } = packProject(p)
  await saveBlob(`${safeName(p.name)}.raccord`, blob)
  toast(missing ? L(`Projet enregistré sans ${plural(missing, 'média introuvable', 'médias introuvables')}`, `Project saved without ${plural(missing, 'missing file', 'missing files')}`) : L('Projet enregistré avec ses médias', 'Project saved with its media'))
}
export async function openProjectFile(b: Blob) {
  await task(L('Ouverture du projet', 'Opening project'), async report => {
    const { project, files } = await unpackProject(b)
    let i = 0
    for (const a of project.assets) { const f = files.get(a.id); if (f) await storeFile(a, f); report(++i / Math.max(1, project.assets.length)) }
    await saveProject(project, { duration: duration(project) })
    open(project)
  })
}
export async function chooseProject() { const [f] = await pickFiles({ accept: '.raccord', multiple: false }); if (f) await openProjectFile(f.file) }
