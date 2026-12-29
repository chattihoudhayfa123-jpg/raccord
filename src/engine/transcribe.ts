/** Sous-titres automatiques, calculés sur l'appareil. Seul le modèle est téléchargé, une fois ; le son ne quitte jamais la machine. */
import { L, fmtSize } from '../i18n.ts'
import { to16k } from './analysis.ts'
import type { Ask } from './transcribe.worker.ts'

export type WhisperSize = 'tiny' | 'base' | 'small'
export interface Word { w: string; t: number; d: number }
export interface Transcript { /** Langue du texte rendu (code à deux lettres). */ lang: string; words: Word[]; /** Ce qui sépare deux mots : une espace, ou rien (chinois, japonais). */ join: string }
export interface TranscribeOptions { model?: WhisperSize; /** Code de langue, ou « auto ». */ lang?: string; /** Traduit la parole en anglais. */ translate?: boolean; /** Impose le lieu du calcul (essais). */ device?: Device }
/** download : premier usage. load : modèle déjà là. listen : calcul ; `text` porte la dernière phrase reconnue. */
export interface Progress { step: 'download' | 'load' | 'listen'; x: number; loaded?: number; total?: number; text?: string }
export class TranscribeError extends Error { constructor(message: string, readonly code: 'offline' | 'memory' | 'failed') { super(message); this.name = 'TranscribeError' } }

/** Tailles réelles des fichiers téléchargés, détecteur de voix compris. */
export const MODELS: { id: WhisperSize; fr: string; en: string; bytes: { wasm: number; webgpu: number } }[] = [
  { id: 'tiny', fr: 'Rapide', en: 'Fast', bytes: { wasm: 45.8e6, webgpu: 67.2e6 } },
  { id: 'base', fr: 'Équilibré', en: 'Balanced', bytes: { wasm: 81.9e6, webgpu: 114.8e6 } },
  { id: 'small', fr: 'Précis', en: 'Accurate', bytes: { wasm: 254e6, webgpu: 327.3e6 } },
]
/** Langues proposées en premier. Whisper en connaît une centaine : tout code à deux lettres est accepté. */
export const LANGS: { id: string; fr: string; en: string }[] = [
  { id: 'auto', fr: 'Automatique', en: 'Automatic' }, { id: 'fr', fr: 'Français', en: 'French' }, { id: 'en', fr: 'Anglais', en: 'English' }, { id: 'es', fr: 'Espagnol', en: 'Spanish' }, { id: 'de', fr: 'Allemand', en: 'German' }, { id: 'it', fr: 'Italien', en: 'Italian' }, { id: 'pt', fr: 'Portugais', en: 'Portuguese' }, { id: 'nl', fr: 'Néerlandais', en: 'Dutch' }, { id: 'pl', fr: 'Polonais', en: 'Polish' }, { id: 'ro', fr: 'Roumain', en: 'Romanian' }, { id: 'tr', fr: 'Turc', en: 'Turkish' }, { id: 'ru', fr: 'Russe', en: 'Russian' }, { id: 'uk', fr: 'Ukrainien', en: 'Ukrainian' }, { id: 'ar', fr: 'Arabe', en: 'Arabic' }, { id: 'hi', fr: 'Hindi', en: 'Hindi' }, { id: 'id', fr: 'Indonésien', en: 'Indonesian' }, { id: 'vi', fr: 'Vietnamien', en: 'Vietnamese' }, { id: 'zh', fr: 'Chinois', en: 'Chinese' }, { id: 'ja', fr: 'Japonais', en: 'Japanese' }, { id: 'ko', fr: 'Coréen', en: 'Korean' },
]
const repo = (m: WhisperSize) => `onnx-community/whisper-${m}_timestamped`
type Device = 'webgpu' | 'wasm'
let device: Promise<Device> | undefined
/** La carte graphique si elle sait calculer en demi-précision, sinon le processeur. Le petit modèle va aussi vite sur le processeur, et s'y télécharge plus léger. */
const pickDevice = (m: WhisperSize): Promise<Device> => (m === 'tiny' ? Promise.resolve('wasm') : device ??= (async () => {
  type Gpu = { requestAdapter(): Promise<{ features: { has(f: string): boolean } } | null> }
  try { return (await (navigator as { gpu?: Gpu }).gpu?.requestAdapter())?.features.has('shader-f16') ? 'webgpu' : 'wasm' } catch { return 'wasm' }
})())
const CACHE = 'transformers-cache'
async function cached(m: WhisperSize, d: Device) {
  const base = `https://huggingface.co/${repo(m)}/resolve/main/onnx/`, files = d === 'webgpu' ? ['encoder_model_fp16', 'decoder_model_merged_q4f16'] : ['encoder_model_quantized', 'decoder_model_merged_quantized']
  try { const c = await caches.open(CACHE); for (const f of files) if (!(await c.match(`${base}${f}.onnx`))) return false; return true } catch { return false }
}
/** État d'un modèle, pour l'interface : déjà téléchargé, et sinon combien d'octets cela demandera. */
export async function modelInfo(m: WhisperSize): Promise<{ ready: boolean; bytes: number; device: Device }> {
  const d = await pickDevice(m)
  return { ready: await cached(m, d), bytes: MODELS.find(x => x.id === m)!.bytes[d], device: d }
}
/** Libère la place prise par les modèles téléchargés. */
export async function forgetModels() { retire(); await caches.delete(CACHE) }

let worker: Worker | undefined, idle: ReturnType<typeof setTimeout> | undefined, line: Promise<unknown> = Promise.resolve()
function retire() { worker?.terminate(); worker = undefined; clearTimeout(idle) }

/** Transcrit un son mono 16 kHz (voir `speechOf`). Une demande à la fois ; les suivantes attendent leur tour. */
export function transcribe(pcm: Float32Array, options: TranscribeOptions = {}, ctl: { signal?: AbortSignal; onProgress?: (p: Progress) => void } = {}): Promise<Transcript> {
  const job = line.then(async () => {
    const m = options.model ?? 'base', first = options.device ?? await pickDevice(m)
    try { return await ask(pcm, m, first, options, ctl) } catch (e) {
      // La carte graphique a calé : le processeur prend le relais, sans déranger personne.
      if (first === 'wasm' || (e instanceof DOMException && e.name === 'AbortError') || (e instanceof TranscribeError && e.code === 'offline')) throw e
      device = Promise.resolve('wasm')
      return ask(pcm, m, 'wasm', options, ctl)
    }
  })
  line = job.catch(() => {})
  return job
}
async function ask(pcm: Float32Array, model: WhisperSize, d: Device, o: TranscribeOptions, { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: Progress) => void }): Promise<Transcript> {
  signal?.throwIfAborted()
  const bytes = MODELS.find(x => x.id === model)!.bytes[d], ready = await cached(model, d)
  if (!ready && navigator.onLine === false) throw offline(bytes)
  signal?.throwIfAborted()
  clearTimeout(idle)
  worker ??= new Worker(new URL('./transcribe.worker.ts', import.meta.url), { type: 'module', name: 'sous-titres' })
  const w = worker
  return new Promise<Transcript>((ok, no) => {
    // Interrompre un calcul en cours n'est sûr qu'en fermant le worker ; le modèle reste en cache.
    const stop = () => { retire(); no(signal!.reason ?? new DOMException('', 'AbortError')) }, end = () => { signal?.removeEventListener('abort', stop); w.onmessage = w.onerror = null }
    signal?.addEventListener('abort', stop, { once: true })
    w.onmessage = (e: MessageEvent<{ progress?: Progress; result?: Transcript; error?: string }>) => {
      const { progress, result, error } = e.data
      if (progress) onProgress?.(progress)
      else if (result) { end(); idle = setTimeout(retire, 90_000); ok(result) }
      else { end(); retire(); no(human(error ?? '', bytes, ready)) }
    }
    w.onerror = e => { e.preventDefault(); end(); retire(); no(human(e.message ?? '', bytes, ready)) }
    w.postMessage({ repo: repo(model), device: d, bytes, ready, lang: o.lang || 'auto', translate: !!o.translate, pcm } satisfies Ask)
  })
}
const offline = (bytes: number) => new TranscribeError(L(`Le modèle de sous-titres (${fmtSize(bytes)}) n’est pas encore sur cet appareil. Il faut une connexion internet au premier usage, plus ensuite.`, `The caption model (${fmtSize(bytes)}) is not on this device yet. An internet connection is needed the first time only.`), 'offline')
/** Traduit une erreur technique en phrase utile. */
export function human(raw: string, bytes: number, ready: boolean): TranscribeError {
  if (/memory|alloc|RangeError|out of bounds|quota/i.test(raw)) return new TranscribeError(L('Mémoire insuffisante pour ce modèle. Un modèle plus petit, ou moins d’onglets ouverts, devrait suffire.', 'Not enough memory for this model. A smaller model, or fewer open tabs, should do.'), 'memory')
  if (!ready && /fetch|network|load failed|ERR_|HTTP|Could not locate|error \(\d+\)/i.test(raw)) return offline(bytes)
  return new TranscribeError(L('La transcription n’a pas abouti. Un autre modèle peut fonctionner sur cet appareil.', 'Transcription did not complete. Another model may work on this device.') + (raw ? ` (${raw.slice(0, 160)})` : ''), 'failed')
}

/** Son d'un média entre `a` et `b`, prêt pour `transcribe`. Lu par tranches : une longue vidéo ne remplit pas la mémoire. */
export async function speechOf(id: string, a: number, b: number, onProgress?: (x: number) => void): Promise<Float32Array> {
  const { pcm } = await import('./media.ts'), out = new Float32Array(Math.max(1, Math.round((b - a) * 16000))), STEP = 20, PAD = 0.01
  for (let t = 0; t < b - a; t += STEP) {
    const n = Math.min(STEP, b - a - t), d = to16k(await pcm(id, a + t - PAD, a + t + n + PAD)), at = Math.round(t * 16000), skip = Math.round(PAD * 16000)
    out.set(d.subarray(skip, Math.min(d.length, skip + Math.min(Math.round(n * 16000), out.length - at))), at)
    onProgress?.(Math.min(1, (t + n) / (b - a)))
  }
  return out
}
