/**
 * Reconnaissance de la parole avec Whisper, sur l'appareil.
 * Silero VAD repère d'abord où l'on parle : Whisper n'écoute que ces passages, donc n'invente rien dans les blancs.
 */
import type { AutomaticSpeechRecognitionPipeline, PreTrainedModel, Tensor } from '@huggingface/transformers'
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import type { Progress, Transcript, Word } from './transcribe.ts'

export interface Ask { repo: string; device: 'webgpu' | 'wasm'; bytes: number; ready: boolean; lang: string; translate: boolean; pcm: Float32Array }
export interface Span { a: number; b: number }
/** Morceau de la source placé à `at` dans la fenêtre d'écoute. */
export interface Piece extends Span { at: number }
const SR = 16000, WINDOW = 28

// ---- Découpage : fonctions pures, testées à part.
/** Regroupe les passages parlés en fenêtres de 28 s au plus. Les longs silences sont raccourcis, les coupes tombent dans un blanc. */
export function pack(voice: Span[], quiet: (a: number, b: number) => number, max = WINDOW): Piece[][] {
  const out: Piece[][] = []
  let cur: Piece[] = [], len = 0
  const flush = () => { if (cur.length) out.push(cur); cur = []; len = 0 }
  for (const v of voice) {
    let { a } = v
    while (v.b - a > max) { flush(); const z = quiet(a + max * 0.6, a + max); out.push([{ at: 0, a, b: z }]); a = z }
    const last = cur[cur.length - 1], gap = last ? a - last.b : 0
    if (last && gap <= 1 && len + gap + v.b - a <= max) { last.b = v.b; len += gap + v.b - a; continue }
    if (last && len + 0.6 + v.b - a > max) flush()
    if (cur.length) len += 0.6
    cur.push({ at: len, a, b: v.b })
    len += v.b - a
  }
  flush()
  return out
}
/** Instant de la source correspondant à un instant de la fenêtre. */
export function toSource(pieces: Piece[], t: number) {
  for (const p of pieces) if (t <= p.at + p.b - p.a) return p.a + Math.max(0, t - p.at)
  return pieces[pieces.length - 1].b
}
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Vrai si la fin de la suite tourne en rond (la même phrase encore et encore). */
export function looping(ids: number[]) {
  for (let p = 1; p <= 24; p++) {
    const n = Math.max(p * 4, 20)
    if (ids.length < n + p) continue
    let same = true
    for (let i = ids.length - n; same && i < ids.length; i++) same = ids[i] === ids[i - p]
    if (same) return true
  }
  return false
}
/** Génériques inventés par le modèle, appris sur des sous-titres du web. */
const CREDITS = /(sous-?titr\w*|subtitles?|untertitel\w*|subt[ií]tulos|sottotitoli|legendas)\s.{0,40}(amara|communaut|soci[ée]t[ée] radio|st'? ?\d{3}|by |par |im auftrag|von |por |a cura)|amara\.org/i
/** Retire les répétitions en boucle et les génériques fantômes, puis recale les mots sur la voix. */
export function clean(words: Word[], voice: Span[]): Word[] {
  let ws = words.filter(w => w.w)
  for (let n = 8; n >= 1; n--) {
    const need = n === 1 ? 6 : n === 2 ? 4 : 3, out: Word[] = []
    for (let i = 0; i < ws.length;) {
      let r = 1
      const key = ws.slice(i, i + n).map(w => bare(w.w)).join(' ')
      while (key.trim() && ws.slice(i + r * n, i + (r + 1) * n).map(w => bare(w.w)).join(' ') === key) r++
      out.push(...ws.slice(i, i + (r >= need ? n : 1)))
      i += r >= need ? r * n : 1
    }
    ws = out
  }
  // Phrase par phrase, pour écarter les génériques.
  const keep: Word[] = []
  let line: Word[] = []
  const close = () => { if (line.length && !CREDITS.test(line.map(w => w.w).join(' '))) keep.push(...line); line = [] }
  for (const w of ws) { const l = line[line.length - 1]; if (l && (/[.?!…。？！]$/.test(l.w) && !/amara\.$/i.test(l.w) || w.t - l.t - l.d > 1.5)) close(); line.push(w) }
  close()
  let min = 0
  return keep.map((w, i) => {
    let a = w.t, b = w.t + w.d
    // Un mot n'englobe pas le silence qui le précède ou le suit.
    const parts = voice.map(v => ({ a: Math.max(a, v.a), b: Math.min(b, v.b) })).filter(p => p.b > p.a)
    if (parts.length) { const last = parts[parts.length - 1], pick = parts.length > 1 && last.b - last.a < 0.08 ? parts[parts.length - 2] : last; a = pick.a; b = pick.b }
    a = Math.max(a, min)
    const next = keep[i + 1]?.t ?? Infinity
    b = Math.max(a + 0.06, Math.min(b, Math.max(next, a + 0.06), a + 3))
    min = b
    return { w: w.w, t: Math.round(a * 1000) / 1000, d: Math.round((b - a) * 1000) / 1000 }
  })
}
const UNSPACED = new Set(['zh', 'ja', 'th', 'lo', 'my', 'yue'])
/** Assemble les fragments de Whisper en mots, ponctuation comprise. */
export function assemble(chunks: { text: string; t: number; d: number }[], lang: string): Word[] {
  const out: Word[] = [], glued = !UNSPACED.has(lang)
  let open = ''
  for (const c of chunks) {
    const w = c.text.trim(), last = out[out.length - 1]
    if (!w) continue
    if (/^[«“"([{¿¡-]+$/u.test(w) && /^\s/.test(c.text)) { open += w + (w === '«' ? '\u00a0' : ''); continue }
    // « vacances ? » : en français, la ponctuation double garde son espace insécable.
    if (last && !/[\p{L}\p{N}]/u.test(w)) { last.w += (lang === 'fr' && /^[?!:;»]/.test(w) ? '\u00a0' : '') + w; continue }
    if (last && glued && !/^\s/.test(c.text)) { last.w += w; last.d = Math.max(last.d, c.t + c.d - last.t); continue }
    out.push({ w: open + w, t: c.t, d: c.d }); open = ''
  }
  return out
}
/** Répartit une phrase datée sur ses mots, selon leur longueur. */
export function spread(text: string, a: number, b: number): { text: string; t: number; d: number }[] {
  const ws = text.trim().split(/\s+/).filter(Boolean), size = (w: string) => bare(w).length + 2, sum = ws.reduce((s, w) => s + size(w), 0) || 1
  let t = a
  return ws.map(w => { const d = (b - a) * size(w) / sum, r = { text: ' ' + w, t, d }; t += d; return r })
}

// ---- Modèles.
type Lib = typeof import('@huggingface/transformers')
interface Loaded { key: string; T: Lib; asr: AutomaticSpeechRecognitionPipeline; vad: PreTrainedModel }
let loaded: Loaded | undefined
const say = (p: Progress) => port.postMessage({ progress: p })

async function load(q: Ask): Promise<Loaded> {
  const key = q.repo + q.device
  if (loaded?.key === key) return loaded
  if (loaded) { await loaded.asr.dispose(); await loaded.vad.dispose(); loaded = undefined }
  say({ step: q.ready ? 'load' : 'download', x: 0, loaded: 0, total: q.bytes })
  const T = await import('@huggingface/transformers'), wasm = T.env.backends.onnx.wasm!
  T.env.allowLocalModels = false
  // Moteur servi par l'appli elle-même, jamais par un tiers.
  wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href }
  wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, navigator.hardwareConcurrency - 1)) : 1
  const files = new Map<string, number>()
  let x = 0
  const progress_callback = (p: { status: string; name?: string; file?: string; loaded?: number }) => {
    if (p.status !== 'progress') return
    files.set(`${p.name}/${p.file}`, p.loaded ?? 0)
    const got = [...files.values()].reduce((a, b) => a + b, 0)
    x = Math.max(x, Math.min(1, got / q.bytes))
    say({ step: q.ready ? 'load' : 'download', x, loaded: Math.min(got, q.bytes), total: q.bytes })
  }
  const vad = await T.AutoModel.from_pretrained('onnx-community/silero-vad', { config: { model_type: 'custom' } as never, device: 'wasm', dtype: 'fp32', progress_callback })
  const asr = await T.pipeline('automatic-speech-recognition', q.repo, { device: q.device, dtype: q.device === 'webgpu' ? { encoder_model: 'fp16', decoder_model_merged: 'q4f16' } : 'q8', progress_callback })
  return (loaded = { key, T, asr, vad })
}

/** Passages où quelqu'un parle, au centième près. */
async function voiced({ T, vad }: Loaded, pcm: Float32Array): Promise<Span[]> {
  const F = 512, C = 64, sr = new T.Tensor('int64', BigInt64Array.from([BigInt(SR)]), []), out: Span[] = []
  let state: Tensor = new T.Tensor('float32', new Float32Array(256), [2, 1, 128]), on: number | null = null, off = 0, said = performance.now()
  for (let i = 0; i < pcm.length; i += F) {
    // Chaque trame est précédée des 64 derniers échantillons, comme à l'entraînement du modèle.
    const x = new Float32Array(F + C), a = Math.max(0, i - C)
    x.set(pcm.subarray(a, Math.min(pcm.length, i + F)), a - i + C)
    const r = await vad({ input: new T.Tensor('float32', x, [1, F + C]), sr, state }) as { output: Tensor; stateN: Tensor }, p = Number(r.output.data[0]), t = i / SR
    state = r.stateN
    if (p > 0.45) { on ??= t; off = 0 } else if (on !== null && p < 0.3) { off ||= t; if (t - off > 0.25) { if (off - on > 0.12) out.push({ a: on, b: off }); on = null; off = 0 } }
    if (performance.now() - said > 200) { said = performance.now(); say({ step: 'listen', x: i / pcm.length * 0.1 }) }
  }
  if (on !== null) out.push({ a: on, b: off || pcm.length / SR })
  return out
}
/** Élargit les passages pour ne pas rogner les consonnes. */
const widen = (v: Span[], total: number, by = 0.2) => v.reduce<Span[]>((o, s) => { const a = Math.max(0, s.a - by), b = Math.min(total, s.b + by), l = o[o.length - 1]; if (l && a <= l.b) l.b = b; else o.push({ a, b }); return o }, [])
function cut(pcm: Float32Array, pieces: Piece[]) {
  const l = pieces[pieces.length - 1], out = new Float32Array(Math.round((l.at + l.b - l.a) * SR) + 1)
  for (const p of pieces) { const s = pcm.subarray(Math.round(p.a * SR), Math.round(p.b * SR)), o = Math.round(p.at * SR); out.set(s.subarray(0, out.length - o), o) }
  return out
}
const quietest = (pcm: Float32Array) => (a: number, b: number) => {
  let best = b, low = Infinity
  for (let t = a; t < b - 0.1; t += 0.05) { let e = 0; for (let i = Math.round(t * SR), z = i + SR / 10; i < z; i++) e += (pcm[i] ?? 0) ** 2; if (e < low) { low = e; best = t + 0.05 } }
  return best
}
/** Une écoute : texte découpé en morceaux datés (mots, ou phrases pour une traduction). */
async function hear({ T, asr }: Loaded, audio: Float32Array, q: Ask, language: string, onToken: () => void): Promise<{ text: string; chunks: { text: string; timestamp: [number, number | null] }[] }> {
  const tk = asr.tokenizer as unknown as { timestamp_begin: number; _decode_asr(s: object[], o: object): [string, { chunks?: { text: string; timestamp: [number, number | null] }[] }] }, ts = tk.timestamp_begin
  // Une phrase qui tourne en rond ne doit pas occuper la machine jusqu'au bout.
  class Loop extends T.StoppingCriteria { _call(ids: (number | bigint)[][]) { return ids.map(s => looping(s.map(Number).filter(i => i < ts))) } }
  class Tick extends T.BaseStreamer { put() { onToken() } end() {} }
  const stop = new T.StoppingCriteriaList()
  stop.push(new Loop())
  const { input_features } = await asr.processor(audio), word = !q.translate
  const r = await asr.model.generate({ inputs: input_features, language, task: q.translate ? 'translate' : 'transcribe', return_timestamps: true, return_token_timestamps: word, num_frames: Math.floor(audio.length / 160), max_new_tokens: 440, streamer: new Tick(), stopping_criteria: stop } as never) as unknown
  const ids = ((word ? (r as { sequences: Tensor }).sequences : r as Tensor).tolist() as bigint[][])[0].map(Number), first = Math.max(0, ids.findIndex(i => i >= ts))
  // La bibliothèque date chaque jeton par l'écoute qui sert à deviner le suivant : on décale d'un cran pour retrouver le bon mot.
  const time = word ? [0, ...((r as { token_timestamps: Tensor }).token_timestamps.tolist() as number[][])[0].slice(first, -1)] : undefined
  const [text, { chunks }] = tk._decode_asr([{ tokens: ids.slice(first), token_timestamps: time, stride: [audio.length / SR, 0, 0] }], { time_precision: 0.02, return_timestamps: word ? 'word' : true, force_full_sequences: false })
  return { text, chunks: chunks ?? [] }
}
async function detectLang({ T, asr }: Loaded, windows: Float32Array[]): Promise<string> {
  const g = asr.model.generation_config as unknown as { decoder_start_token_id: number; lang_to_id: Record<string, number> }, ids = Object.entries(g.lang_to_id), score = new Float64Array(ids.length)
  for (const w of windows.slice(0, 3)) {
    const { input_features } = await asr.processor(w), { logits } = await asr.model({ input_features, decoder_input_ids: new T.Tensor('int64', BigInt64Array.from([BigInt(g.decoder_start_token_id)]), [1, 1]) }) as { logits: Tensor }, d = logits.data as Float32Array
    const m = Math.max(...ids.map(([, i]) => d[i])), e = ids.map(([, i]) => Math.exp(d[i] - m)), sum = e.reduce((a, b) => a + b, 0)
    e.forEach((v, i) => { score[i] += v / sum })
    if (Math.max(...score) / score.reduce((a, b) => a + b, 0) > 0.8) break
  }
  return ids[score.indexOf(Math.max(...score))][0].slice(2, -2)
}

async function listen(q: Ask): Promise<Transcript> {
  const m = await load(q), total = q.pcm.length / SR
  say({ step: 'listen', x: 0 })
  const voice = await voiced(m, q.pcm), queue = pack(widen(voice, total), quietest(q.pcm))
  if (!queue.length) return { lang: q.lang === 'auto' ? '' : q.lang, words: [], join: ' ' }
  const lang = q.lang === 'auto' ? await detectLang(m, queue.slice(0, 3).map(w => cut(q.pcm, w))) : q.lang, out = q.translate ? 'en' : lang
  const words: Word[] = [], size = (w: Piece[]) => w.reduce((s, p) => s + p.b - p.a, 0), all = queue.reduce((s, w) => s + size(w), 0)
  let done = 0, retries = 0
  while (queue.length) {
    const win = queue.shift()!, part = size(win), audio = cut(q.pcm, win), expect = part * (q.translate ? 4 : 5) + 10
    let n = 0
    const r = await hear(m, audio, q, lang, () => { if (!(++n % 4)) say({ step: 'listen', x: 0.1 + 0.9 * (done + part * Math.min(0.95, n / expect)) / all }) })
    // Certaines cartes graphiques calculent faux en demi-précision : on le voit tout de suite.
    if (q.device === 'webgpu' && /^\W*(\S)\1{12,}/.test(r.text)) throw new Error('webgpu')
    const len = audio.length / SR, raw = r.chunks.flatMap(c => { const t = Math.min(len, c.timestamp[0] ?? 0), e = Math.min(len, c.timestamp[1] ?? len); return q.translate ? spread(c.text, t, e) : [{ text: c.text, t, d: Math.max(0, e - t) }] })
    const found = assemble(raw, out), last = found[found.length - 1], end = last ? last.t + last.d : 0
    for (const w of found) { const a = toSource(win, w.t), b = toSource(win, w.t + w.d); words.push({ w: w.w, t: a, d: Math.max(0, b - a) }) }
    // Whisper s'arrête parfois avant la fin de la fenêtre : on reprend là où il s'est tu.
    const rest = win.map(p => ({ ...p, a: Math.max(p.a, p.a + end - p.at) })).filter(p => p.b - p.a > 0.3), left = voice.reduce((s, v) => s + rest.reduce((x, p) => x + Math.max(0, Math.min(v.b, p.b) - Math.max(v.a, p.a)), 0), 0)
    if (last && left > 2 && end > 1 && retries < 40) { retries++; const [again] = pack(rest, quietest(q.pcm)); queue.unshift(again); done += part - size(again) } else done += part
    say({ step: 'listen', x: 0.1 + 0.9 * Math.min(1, done / all), text: found.map(w => w.w).join(UNSPACED.has(out) ? '' : ' ') })
  }
  return { lang: out, words: clean(words, voice), join: UNSPACED.has(out) ? '' : ' ' }
}

const port = globalThis as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage(m: unknown): void }
if (!import.meta.env?.SSR) port.onmessage = async e => {
  try { port.postMessage({ result: await listen(e.data) }) }
  catch (x) { loaded = undefined; port.postMessage({ error: x instanceof Error ? `${x.name}: ${x.message}` : String(x) }) }
}
