/**
 * Calculs lourds sur le son brut (48 kHz), dans un worker. En test Node, `run` est appelé directement.
 * Hauteur et durée : Signalsmith Stretch (MIT). Débruitage : RNNoise (BSD, enveloppe Shiguredo Apache 2.0).
 */
import { type Clip, clamp, sourceAdvance } from '../model.ts'
import { type SilenceOpts, detectBeats, detectSilences, loudness, peak } from './analysis.ts'

type F32 = Float32Array<ArrayBuffer>
/** `x` commence `from` échantillons avant la partie utile : l'amorce met le réseau de neurones en régime. */
export interface DenoiseJob { kind: 'denoise'; x: F32; from: number; n: number; amount: number }
export interface ShapeJob { kind: 'shape'; ch: F32[]; n: number; dur: number; speed: number; ramp?: Clip['ramp']; keepPitch: boolean; pitch: number; reverse: boolean }
/** Mesures d'analysis.ts, pour les longs sons. */
export interface MeasureJob { kind: 'measure'; what: 'beats' | 'silences' | 'loudness'; pcm: Float32Array[]; o?: SilenceOpts }
export type Job = DenoiseJob | ShapeJob | MeasureJob
const RATE = 48000

export async function run(job: Job): Promise<unknown> {
  if (job.kind === 'denoise') return [await denoise(job)]
  if (job.kind === 'shape') return shape(job)
  return job.what === 'beats' ? detectBeats(job.pcm) : job.what === 'silences' ? detectSilences(job.pcm, job.o) : { lufs: loudness(job.pcm), crest: peak(job.pcm) }
}

async function shape(j: ShapeJob): Promise<F32[]> {
  let s = j.ch
  if (j.reverse) for (const d of s) d.reverse()
  const map = j.ramp?.length ? (i: number) => sourceAdvance({ dur: j.dur, speed: 1, ramp: j.ramp }, i / RATE) * RATE : (i: number) => i * j.speed
  const moves = !!j.ramp?.length || Math.abs(j.speed - 1) > 1e-6
  if (j.keepPitch && (moves || j.pitch)) return stretch(s, j.n, map, j.pitch, moves ? Math.max(j.speed, 1 / j.speed) : 1)
  if (moves) s = varispeed(s, j.n, map)
  if (j.pitch) return stretch(s, j.n, i => i, j.pitch, 1)
  return s.map(d => { if (d.length === j.n) return d; const o = new Float32Array(j.n); o.set(d.subarray(0, j.n)); return o })
}

// ---- Vitesse et hauteur ensemble, comme une bande : sinus cardinal fenêtré, sans repliement.
const HALF = 16, FINE = 512
let kernel: Float32Array | undefined
function sinc() {
  if (kernel) return kernel
  const bessel = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t } return s }
  kernel = new Float32Array(HALF * FINE + 2)
  for (let i = 0; i <= HALF * FINE; i++) { const u = i / FINE, p = Math.PI * u; kernel[i] = (u ? Math.sin(p) / p : 1) * bessel(8 * Math.sqrt(1 - (u / HALF) ** 2)) / bessel(8) }
  return kernel
}
function varispeed(src: F32[], n: number, map: (i: number) => number): F32[] {
  const h = sinc(), STEP = 64, out = src.map(() => new Float32Array(n)), len = src[0].length
  let x0 = map(0)
  for (let i = 0; i < n; i += STEP) {
    const x1 = map(i + STEP), dx = (x1 - x0) / STEP, fc = Math.min(1, 1 / Math.max(1e-6, dx)), w = HALF / fc, m = Math.min(STEP, n - i)
    for (let j = 0; j < m; j++) {
      const x = x0 + dx * j, a = Math.max(0, Math.ceil(x - w)), b = Math.min(len - 1, Math.floor(x + w))
      for (let c = 0; c < src.length; c++) {
        const d = src[c]
        let s = 0
        for (let k = a; k <= b; k++) { const u = Math.abs(k - x) * fc * FINE, q = u | 0; s += d[k] * (h[q] + (h[q + 1] - h[q]) * (u - q)) }
        out[c][i + j] = s * fc
      }
    }
    x0 = x1
  }
  return out
}

// ---- Étirement et transposition.
interface Stretch {
  _configure(ch: number, block: number, interval: number, split: boolean): void; _reset(): void
  _inputLatency(): number; _outputLatency(): number; _setBuffers(ch: number, len: number): number
  _setTransposeSemitones(st: number, limit: number): void; _seek(len: number, rate: number): void; _process(inLen: number, outLen: number): void
  exports?: { memory: WebAssembly.Memory }; HEAP8: Int8Array
}
let lib: Promise<Stretch> | undefined
/** La bibliothèque ne prévoit que le temps réel (AudioWorklet). On lui présente ce décor pour récupérer son module WASM et le piloter nous-mêmes. */
const stretcher = () => (lib ??= (async () => {
  let Proc: (new (o: object) => { wasmReady: boolean; wasmModule: Stretch }) | undefined
  const g = globalThis as Record<string, unknown>, stage = { AudioWorkletProcessor: class { port = { onmessage: null, postMessage() {} } }, registerProcessor: (_: string, c: typeof Proc) => { Proc = c }, sampleRate: RATE, currentTime: 0 }
  Object.assign(g, stage)
  try {
    // @ts-expect-error paquet sans types
    await import('signalsmith-stretch')
    const p = new Proc!({}), t0 = performance.now()
    while (!p.wasmReady) { if (performance.now() - t0 > 20000) throw new Error('stretch'); await new Promise(r => setTimeout(r, 2)) }
    return p.wasmModule
  } finally { for (const k of Object.keys(stage)) delete g[k] }
})().catch(e => { lib = undefined; throw e }))

/** `map` donne la position dans la source (en échantillons) de chaque échantillon produit. */
async function stretch(src: F32[], n: number, map: (i: number) => number, semitones: number, ratio: number): Promise<F32[]> {
  const m = await stretcher(), ch = src.length
  // Bloc long : meilleurs graves. Bloc court aux vitesses extrêmes : les attaques restent à leur place.
  const block = ratio > 2.6 ? 1920 : ratio > 1.6 ? 2880 : 4800
  m._configure(ch, block, block / 4, false); m._reset()
  m._setTransposeSemitones(semitones, 8000 / RATE)
  const il = m._inputLatency(), ol = m._outputLatency(), OUT = 1024
  let need = il + ol
  for (let j = 0; j < n + ol; j += OUT) need = Math.max(need, Math.ceil(map(j + OUT) - map(j)) + 2)
  const ptr = m._setBuffers(ch, need), out = src.map(() => new Float32Array(n))
  const view = (c: number, len: number) => new Float32Array((m.exports ? m.exports.memory.buffer : m.HEAP8.buffer) as ArrayBuffer, ptr + need * 4 * c, len)
  const feed = (a: number, b: number) => {
    for (let c = 0; c < ch; c++) { const v = view(c, b - a), x = clamp(a, 0, src[c].length), y = clamp(b, x, src[c].length); v.fill(0); if (y > x) v.set(src[c].subarray(x, y), x - a) }
    return b - a
  }
  // La sortie n° j est centrée `il` échantillons avant la dernière entrée fournie, et sort `ol` échantillons plus tard.
  const pos = (j: number) => Math.round(map(j) + il)
  let at = pos(0)
  m._seek(feed(at - il - ol, at), Math.max(0.01, (map(OUT) - map(0)) / OUT))
  for (let j = 0; j < n + ol; j += OUT) {
    const e = Math.max(at, pos(j + OUT)), t = j - ol
    m._process(feed(at, e), OUT)
    const a = Math.max(0, t), b = Math.min(n, t + OUT)
    if (b > a) for (let c = 0; c < ch; c++) out[c].set(view(c + ch, OUT).subarray(a - t, b - t), a)
    at = e
  }
  return out
}

// ---- Débruitage.
let noise: Promise<import('@shiguredo/rnnoise-wasm').Rnnoise> | undefined
const FRAME = 480
/** Retard propre à cette version de RNNoise : deux trames. */
const LAG = FRAME * 2
async function denoise({ x, from, n, amount }: DenoiseJob): Promise<F32> {
  // En test Node, la bibliothèque refuse de démarrer sans un air de navigateur.
  if (import.meta.env?.SSR) (globalThis as Record<string, unknown>).WorkerGlobalScope ??= class {}
  noise ??= import('@shiguredo/rnnoise-wasm').then(m => m.Rnnoise.load()).catch(e => { noise = undefined; throw e })
  const st = (await noise).createDenoiseState(), out = new Float32Array(n), f = new Float32Array(FRAME)
  // Ce qui reste du son d'origine décroît au carré : à mi-course, le bruit a déjà perdu 12 dB.
  const dry = (1 - clamp(amount, 0, 1)) ** 2, wet = 1 - dry
  try {
    for (let i = 0; i < from + n + LAG; i += FRAME) {
      for (let k = 0; k < FRAME; k++) f[k] = (x[i + k] ?? 0) * 32768
      st.processFrame(f)
      const at = i - LAG - from
      for (let k = Math.max(0, -at); k < FRAME && at + k < n; k++) out[at + k] = (f[k] / 32768) * wet + (x[from + at + k] ?? 0) * dry
    }
  } finally { st.destroy() }
  return out
}

/** Dialogue avec dsp.ts. */
const port = globalThis as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: Job }>) => void) | null; postMessage(m: unknown, t?: Transferable[]): void }
if (!import.meta.env?.SSR) port.onmessage = async ({ data: { id, job } }) => {
  try { const out = await run(job); port.postMessage({ id, out }, job.kind === 'measure' ? [] : (out as F32[]).map(d => d.buffer)) }
  catch (e) { port.postMessage({ id, error: e instanceof Error ? e.message : String(e) }) }
}
