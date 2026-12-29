/** Traitements du son brut (stéréo, 48 kHz) : vitesse, hauteur, inversion, débruitage. Le calcul se fait dans des workers. */
import type { Clip } from '../model.ts'
import type { AudioOpts } from './audio-fx.ts'
import type { Beats, SilenceOpts } from './analysis.ts'
import type { Job } from './dsp.worker.ts'
type F32 = Float32Array<ArrayBuffer>
export type Stereo = [F32, F32]
/** `ramp` : vitesse variable, suivie à l'échantillon près si elle est fournie. */
export type DspOpts = AudioOpts & { ramp?: Clip['ramp'] }
const RATE = 48000

// ---- Petite équipe de workers : le débruitage d'un long clip se partage entre eux.
interface Member { w: Worker; busy?: Task }
interface Task { job: Job; move: Transferable[]; ok: (o: unknown) => void; no: (e: Error) => void }
const team: Member[] = [], queue: Task[] = []
const SIZE = Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1))
function pump() {
  while (queue.length) {
    let m = team.find(x => !x.busy)
    if (!m) { if (team.length >= SIZE) return; m = hire() }
    const t = queue.shift()!
    m.busy = t
    m.w.postMessage({ id: 0, job: t.job }, t.move)
  }
}
function hire(): Member {
  const m: Member = { w: new Worker(new URL('./dsp.worker.ts', import.meta.url), { type: 'module', name: 'son' }) }
  m.w.onmessage = (e: MessageEvent<{ out?: unknown; error?: string }>) => { const t = m.busy; m.busy = undefined; if (e.data.error === undefined) t?.ok(e.data.out); else t?.no(new Error(e.data.error)); pump() }
  // Worker perdu (mémoire, chargement) : on rend l'erreur et on en reprendra un neuf.
  m.w.onerror = e => { e.preventDefault(); const t = m.busy; m.w.terminate(); team.splice(team.indexOf(m), 1); t?.no(new Error(e.message || 'worker')); pump() }
  team.push(m)
  return m
}
async function compute<T = F32[]>(job: Job, move: Transferable[] = []): Promise<T> {
  // En test Node, pas de worker : même calcul sur place. La condition disparaît de la version publiée.
  if (import.meta.env.SSR) return (await import('./dsp.worker.ts')).run(structuredClone(job)) as T
  return new Promise((ok, no) => { queue.push({ job, move, ok: o => ok(o as T), no }); pump() })
}

/** Les mesures d'analysis.ts, sans bloquer l'interface. À préférer dès que le son dépasse quelques secondes. */
export const measure = {
  beats: (pcm: Float32Array[]) => compute<Beats>({ kind: 'measure', what: 'beats', pcm }),
  silences: (pcm: Float32Array[], o?: SilenceOpts) => compute<{ a: number; b: number }[]>({ kind: 'measure', what: 'silences', pcm, o }),
  /** `crest` : crête, à passer à `gainFor`. */
  loudness: (pcm: Float32Array[]) => compute<{ lufs: number; crest: number }>({ kind: 'measure', what: 'loudness', pcm }),
}

/** Rend exactement `o.dur` secondes de son, aligné sur l'image. `src` n'est pas modifié. */
export async function processAudio(src: Stereo, o: DspOpts, onProgress?: (x: number) => void): Promise<Stereo> {
  const n = Math.max(1, Math.round(o.dur * RATE)), len = src[0].length
  let s = src, own = false
  if (o.denoise > 0) { s = await denoise(src, o.denoise, onProgress); own = true }
  // Vitesse variable sans le détail de la rampe : on suit au moins la vitesse moyenne pour finir ensemble.
  const speed = !o.ramp?.length && Math.abs(o.speed - 1) < 1e-3 && Math.abs(len - n) > Math.max(480, n * 0.002) ? len / n : o.speed
  if (!o.reverse && !o.pitch && !o.ramp?.length && Math.abs(speed - 1) < 1e-6 && len === n) return own ? s : [src[0].slice(), src[1].slice()]
  const mono = same(s), ch: F32[] = mono ? [s[0]] : s
  const out = await compute({ kind: 'shape', ch, n, dur: o.dur, speed, ramp: o.ramp, keepPitch: o.keepPitch, pitch: o.pitch, reverse: o.reverse }, own ? ch.map(d => d.buffer) : [])
  onProgress?.(1)
  return [out[0], out[1] ?? out[0].slice()]
}
/** Deux canaux identiques (un micro mono) : un seul calcul suffit. */
function same([l, r]: Stereo) { for (let i = 0; i < l.length; i++) if (l[i] !== r[i]) return false; return true }

/** Tranches de 20 s, chacune avec 1,5 s d'amorce, recollées par un fondu de 10 ms. */
async function denoise(src: Stereo, amount: number, onProgress?: (x: number) => void): Promise<Stereo> {
  const CUT = 20 * RATE, PRE = 150 * 480, MIX = 480, n = src[0].length, mono = same(src), chans = mono ? 1 : 2, out: Stereo = [new Float32Array(n), new Float32Array(mono ? 0 : n)]
  const jobs: Promise<void>[] = [], total = chans * Math.ceil(n / CUT)
  let done = 0
  for (let c = 0; c < chans; c++) for (let a = 0; a < n; a += CUT) {
    const start = Math.max(0, a - PRE), len = Math.min(n - a, CUT + MIX), x = src[c].slice(start, Math.min(n, a + len + 960))
    jobs.push(compute({ kind: 'denoise', x, from: a - start, n: len, amount }, [x.buffer]).then(([y]) => {
      const d = out[c]
      for (let i = 0; i < y.length; i++) d[a + i] += y[i] * (a && i < MIX ? i / MIX : 1) * (i >= CUT ? 1 - (i - CUT) / MIX : 1)
      onProgress?.(++done / total * 0.95)
    }))
  }
  await Promise.all(jobs)
  if (mono) out[1] = out[0].slice()
  return out
}
