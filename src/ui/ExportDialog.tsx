import { useEffect, useRef, useState } from 'react'
import { Share2 } from 'lucide-react'
import { duration, end } from '../model.ts'
import { estimate, exportProject, sizeFor, videoCodecs, type ExportOptions, type Format } from '../engine/export.ts'
import type { VideoCodec } from 'mediabunny'
import { fail, get, player, set, toast, useProject, useStore } from '../store.ts'
import { native, safeName, saveTarget } from '../files.ts'
import { L, fmtDur, fmtSize } from '../i18n.ts'
import { Btn, Modal, Row, Seg, Select, Switch } from './kit.tsx'

const MIME: Record<Format, string> = { mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif', mp3: 'audio/mpeg', wav: 'audio/wav' }
const CODECS: Partial<Record<VideoCodec, string>> = { avc: 'H.264', hevc: 'H.265', av1: 'AV1', vp9: 'VP9', vp8: 'VP8' }
export function ExportDialog() {
  const p = useProject(), sel = useStore(s => s.sel), [o, setO] = useState<ExportOptions>(() => ({ format: 'mp4', height: Math.min(1080, Math.min(p.w, p.h)), fps: p.fps, quality: 'high', ...JSON.parse(sessionStorage.getItem('raccord.export') ?? '{}') as object }))
  const [name, setName] = useState(p.name || 'raccord'), [part, setPart] = useState(false), [codecs, setCodecs] = useState<VideoCodec[]>([]), [run, setRun] = useState<null | { v: number; fps: number; t0: number }>(null), [done, setDone] = useState<null | { size: number | null; ms: number }>(null)
  const ctl = useRef<AbortController | null>(null), view = useRef<HTMLCanvasElement>(null), up = (x: Partial<ExportOptions>) => setO(q => ({ ...q, ...x }))
  const picked = p.clips.filter(c => sel.includes(c.id)), a = part && picked.length ? Math.min(...picked.map(c => c.start)) : 0, b = part && picked.length ? Math.max(...picked.map(end)) : duration(p), video = o.format === 'mp4' || o.format === 'webm', { w, h } = sizeFor(p, o.height)
  useEffect(() => { if (!video) return; let on = true; void videoCodecs(o.format, w, h).then(l => { if (on) setCodecs(l) }); return () => { on = false } }, [o.format, w, h, video])
  useEffect(() => { if (!run) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f) }, [!!run])
  const close = () => { if (run) ctl.current?.abort(); set({ dialog: null }) }
  const go = async () => {
    const file = `${safeName(name)}.${o.format}`, t = await saveTarget(file, MIME[o.format])
    if (!t) return
    sessionStorage.setItem('raccord.export', JSON.stringify({ format: o.format, height: o.height, quality: o.quality }))
    player?.pause(); ctl.current = new AbortController()
    const t0 = performance.now()
    setRun({ v: 0, fps: 0, t0 }); setDone(null)
    let lock: WakeLockSentinel | null = null
    try {
      lock = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null
      const blob = await exportProject(get().project!, { ...o, from: a, to: b, title: name }, { signal: ctl.current.signal, target: t.stream, preview: view.current ?? undefined, onProgress: (v, fps) => setRun({ v, fps, t0 }) })
      await t.done(blob)
      setDone({ size: blob?.size ?? null, ms: performance.now() - t0 })
    } catch (e) { await t.stream?.abort?.().catch(() => {}); if (e instanceof DOMException && e.name === 'AbortError') toast(L('Export annulé', 'Export cancelled')); else fail(e, L('L’export a échoué. Essayez une résolution plus basse.', 'Export failed. Try a lower resolution.')) } finally { setRun(null); void lock?.release() }
  }
  const left = run && run.v > 0.02 ? ((performance.now() - run.t0) / run.v) * (1 - run.v) / 1000 : null, heights = [2160, 1440, 1080, 720, 480, 360]
  return <Modal title={L('Exporter', 'Export')} close={close} foot={run ? <Btn onClick={() => ctl.current?.abort()}>{L('Annuler', 'Cancel')}</Btn> : done ? <Btn kind="primary" onClick={close}>{L('Terminer', 'Done')}</Btn> : <><span className="hint" style={{ marginRight: 'auto' }}>{fmtDur(b - a)} · {L('environ', 'about')} {fmtSize(estimate(p, { ...o, from: a, to: b }))}</span><Btn kind="primary" onClick={() => void go()}>{L('Exporter', 'Export')}</Btn></>}>
    <canvas ref={view} width={Math.round(p.w * Math.min(1, 440 / p.w, 260 / p.h))} height={Math.round(p.h * Math.min(1, 440 / p.w, 260 / p.h))} style={{ justifySelf: 'center', borderRadius: 6, maxWidth: '100%', display: run && o.format !== 'mp3' && o.format !== 'wav' ? 'block' : 'none' }} />
    {run ? <div role="status" style={{ display: 'grid', gap: 8 }}><progress value={run.v} max={1} aria-label={L('Progression', 'Progress')} /><span className="mono hint">{Math.floor(run.v * 100)} %{run.fps ? ` · ${Math.round(run.fps)} ${L('i/s', 'fps')}` : ''}{left !== null ? ` · ${L('reste', 'left')} ${fmtDur(left)}` : ''}</span></div>
      : done ? <div style={{ display: 'grid', gap: 12 }}><p>{L('Votre fichier est prêt, sans filigrane.', 'Your file is ready, with no watermark.')}</p><p className="hint">{done.size ? `${fmtSize(done.size)} · ` : ''}{L('terminé en', 'finished in')} {fmtDur(done.ms / 1000)}{native?.folder ? ` · ${L('rangé dans', 'saved in')} ${native.folder()}` : ''}</p>{native?.share && <Btn icon={<Share2 size={16} />} onClick={() => void native!.share!()}>{L('Partager', 'Share')}</Btn>}</div>
        : <>
          <Row label={L('Nom', 'Name')}><input className="field" value={name} aria-label={L('Nom du fichier', 'File name')} onChange={e => setName(e.target.value)} /></Row>
          <Row label={L('Format', 'Format')}><Seg label={L('Format', 'Format')} value={o.format} set={v => up({ format: v, codec: undefined, height: v === 'gif' ? 360 : o.format === 'gif' ? 1080 : o.height })} options={(['mp4', 'webm', 'gif', 'mp3', 'wav'] as Format[]).map(v => ({ v, label: v.toUpperCase() }))} /></Row>
          {o.format !== 'mp3' && o.format !== 'wav' && <><Row label={L('Résolution', 'Resolution')}><Select label={L('Résolution', 'Resolution')} value={o.height} set={v => up({ height: v })} options={(o.format === 'gif' ? [480, 360, 240] : heights).map(v => { const s = sizeFor(p, v); return { v, label: `${v === 2160 ? '4K' : v + 'p'} (${s.w} × ${s.h})` } })} /></Row>
            <Row label={L('Cadence', 'Frame rate')}><Select label={L('Images par seconde', 'Frames per second')} value={o.fps} set={v => up({ fps: v })} options={(o.format === 'gif' ? [10, 15, 25] : [...new Set([24, 25, 30, 50, 60, p.fps])].sort((x, y) => x - y)).map(v => ({ v, label: `${v} ${L('i/s', 'fps')}` }))} /></Row></>}
          {video && <><Row label={L('Qualité', 'Quality')}><Seg label={L('Qualité', 'Quality')} value={o.quality} set={v => up({ quality: v })} options={[{ v: 'low', label: L('Légère', 'Small') }, { v: 'medium', label: L('Moyenne', 'Medium') }, { v: 'high', label: L('Haute', 'High') }, { v: 'max', label: L('Maximale', 'Best') }]} /></Row>
            <Row label={L('Codec', 'Codec')}><Select label={L('Codec', 'Codec')} value={o.codec ?? codecs[0] ?? 'avc'} set={v => up({ codec: v })} options={codecs.map(v => ({ v, label: CODECS[v]! + (v === 'avc' ? L(' (lisible partout)', ' (plays everywhere)') : '') }))} /></Row></>}
          {o.format === 'webm' && <Switch on={!!o.alpha} set={v => up({ alpha: v })}>{L('Fond transparent', 'Transparent background')}</Switch>}
          {picked.length > 0 && <Switch on={part} set={setPart}>{L('Seulement les clips sélectionnés', 'Selected clips only')}</Switch>}
        </>}
  </Modal>
}
