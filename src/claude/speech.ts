/** Paroles des médias, reconnues sur l'appareil et gardées pour la séance. */
import { type Clip, type Project, end, sourceTime } from '../model.ts'
import { pcm } from '../engine/media.ts'
import { to16k } from '../engine/analysis.ts'
import { modelInfo, transcribe, type Transcript, type WhisperSize } from '../engine/transcribe.ts'
import { get } from '../store.ts'
import { fmtSize } from '../i18n.ts'

const heard = new Map<string, Promise<Transcript>>()
export const model = (): WhisperSize => get().settings.whisper ?? 'base'
export async function needModel(allowed?: boolean) {
  const i = await modelInfo(model())
  if (!i.ready && !allowed) throw new Error(`The speech model is not on this device yet (${fmtSize(i.bytes)}, from huggingface.co, once). Ask the person if they agree, then call again with allow_download: true.`)
}
export function speech(p: Project, asset: string, lang = 'auto', o: { signal?: AbortSignal; report?: (x: number) => void } = {}): Promise<Transcript> {
  const a = p.assets.find(x => x.id === asset), key = `${asset}|${lang}|${model()}`, hit = heard.get(key)
  if (!a) throw new Error(`No media "${asset}".`)
  if (!a.hasAudio && a.kind !== 'audio') return Promise.resolve({ lang: '', words: [], join: ' ' })
  if (hit) return hit
  const job = (async () => {
    const out = new Float32Array(Math.ceil(a.duration * 16000)), STEP = 60
    for (let t = 0; t < a.duration; t += STEP) { o.signal?.throwIfAborted(); const d = to16k(await pcm(asset, t, Math.min(a.duration, t + STEP))), i = Math.round(t * 16000); out.set(d.subarray(0, out.length - i), i); o.report?.(0.1 * (t / a.duration)) }
    return transcribe(out, { model: model(), lang }, { signal: o.signal, onProgress: x => o.report?.(0.1 + 0.9 * x.x) })
  })()
  job.catch(() => heard.delete(key)); heard.set(key, job)
  return job
}
export interface Said { t: number; d: number; w: string; clip?: string }
/** Mots d'un clip, replacés au temps du montage. */
export function onTimeline(c: Clip, words: Said[], fps: number): Said[] {
  const a = sourceTime(c, 0, fps), b = sourceTime(c, c.dur, fps), lo = Math.min(a, b), hi = Math.max(a, b)
  const local = (s: number) => { let x = 0, y = c.dur; for (let i = 0; i < 30; i++) { const m = (x + y) / 2; if (sourceTime(c, m, fps) < s) x = m; else y = m } return (x + y) / 2 }
  if (c.reverse || c.freeze) return []
  return words.filter(w => w.t + w.d / 2 > lo && w.t + w.d / 2 < hi).map(w => { const s = c.start + local(w.t), e = Math.min(end(c), c.start + local(w.t + w.d)); return { t: s, d: Math.max(0.01, e - s), w: w.w, clip: c.id } })
}
const f = (n: number) => n.toFixed(2)
/** Une ligne par phrase, coupée sur les pauses d'une demi-seconde et la ponctuation forte. */
export function lines(words: Said[], join = ' ', each = false): string {
  if (each) return words.map(w => `[${f(w.t)}-${f(w.t + w.d)}] ${w.w}`).join('\n')
  const out: string[] = []
  let cur: Said[] = []
  const flush = () => { if (cur.length) out.push(`[${f(cur[0].t)}-${f(cur.at(-1)!.t + cur.at(-1)!.d)}]${cur[0].clip ? ` {${cur[0].clip}}` : ''} ${cur.map(w => w.w.trim()).join(join)}`); cur = [] }
  for (const w of words) { const l = cur.at(-1); if (l && (w.t - l.t - l.d >= 0.5 || w.clip !== l.clip || (cur.length > 6 && /[.!?…。]$/.test(l.w)) || cur.length >= 28)) flush(); cur.push(w) }
  flush()
  return out.join('\n')
}
