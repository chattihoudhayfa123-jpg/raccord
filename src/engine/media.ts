/** Fichiers importés : analyse, lecture image par image, son en tranches, vignettes et formes d'onde. */
import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, EncodedPacketSink, Input, type InputAudioTrack, type InputVideoTrack, type VideoSample, VideoSampleSink } from 'mediabunny'
import { type Asset, uid } from '../model.ts'
import { L } from '../i18n.ts'

export const RATE = 48000
/** Durée d'une tranche de son décodé. */
export const CHUNK = 4
export class MediaError extends Error { constructor(message: string, readonly code: string) { super(message) } }

interface Gif { decoder: ImageDecoder; times: number[]; total: number }
export interface Media {
  id: string; file: Blob; input?: Input; video?: InputVideoTrack; audio?: InputAudioTrack
  bitmap?: ImageBitmap; gif?: Gif; chunks: Map<number, Promise<AudioBuffer>>; url?: string
}
export const library = new Map<string, Media>()
export const mediaOf = (id: string | undefined) => (id ? library.get(id) : undefined)

const IMG = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i
export const ACCEPT = 'video/*,audio/*,image/*,.mkv,.mov,.m4v,.webm,.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.ts,.mts,.m2ts'

/** Ouvre un fichier et décrit ce qu'il contient. `id` sert à rouvrir un média déjà connu. */
export async function openMedia(file: Blob & { name?: string }, id = uid(), known?: Asset): Promise<Asset> {
  const name = known?.name ?? file.name ?? 'media', base = { id, name, mime: file.type, size: file.size, addedAt: Date.now() }
  if (file.type.startsWith('image/') || IMG.test(name)) {
    const m: Media = { id, file, chunks: new Map() }
    let dur = 0
    if (/gif|webp|avif|png/.test(file.type) && 'ImageDecoder' in self) dur = await openAnimated(m, file)
    m.bitmap ??= await bitmap(file)
    library.set(id, m)
    return known ?? { ...base, kind: 'image', duration: dur, width: m.bitmap.width, height: m.bitmap.height, fps: 0, hasAudio: false }
  }
  if (!file.size) throw new MediaError(L(`« ${name} » est vide.`, `“${name}” is empty.`), 'empty')
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  if (!(await input.canRead().catch(() => false))) { input.dispose(); throw new MediaError(L(`« ${name} » : format non pris en charge. Raccord lit MP4, MOV, MKV, WebM, TS, MP3, WAV, M4A, FLAC et OGG.`, `“${name}”: unsupported format. Raccord reads MP4, MOV, MKV, WebM, TS, MP3, WAV, M4A, FLAC and OGG.`), 'format') }
  try {
    const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack()
    if (!video && !audio) throw new MediaError(L(`« ${name} » ne contient ni image ni son.`, `“${name}” has no picture and no sound.`), 'empty')
    if (video && !(await video.canDecode())) throw new MediaError(L(`« ${name} » utilise un codec vidéo (${(await video.getCodec()) ?? 'inconnu'}) que cet appareil ne sait pas lire.`, `“${name}” uses a video codec (${(await video.getCodec()) ?? 'unknown'}) this device cannot read.`), 'codec')
    const hasAudio = !!audio && (await audio.canDecode())
    if (!video && !hasAudio) throw new MediaError(L(`« ${name} » utilise un codec audio que cet appareil ne sait pas lire.`, `“${name}” uses an audio codec this device cannot read.`), 'codec')
    library.set(id, { id, file, input, video: video ?? undefined, audio: hasAudio ? audio! : undefined, chunks: new Map() })
    if (known) return known
    const duration = await (video ?? audio!).computeDuration()
    const fps = video ? (await video.computeFrameRateMetrics({ targetPacketCount: 120 }).catch(() => null))?.bestGuessFrameRate ?? 30 : 0
    return { ...base, kind: video ? 'video' : 'audio', duration, width: video ? await video.getDisplayWidth() : 0, height: video ? await video.getDisplayHeight() : 0, fps: Math.round(fps * 1000) / 1000, hasAudio }
  } catch (e) { input.dispose(); library.delete(id); throw e }
}
export function closeMedia(id: string) {
  const m = library.get(id)
  library.delete(id)
  m?.input?.dispose(); m?.bitmap?.close(); m?.gif?.decoder.close(); if (m?.url) URL.revokeObjectURL(m.url)
}
async function bitmap(file: Blob): Promise<ImageBitmap> {
  const opts: ImageBitmapOptions = { premultiplyAlpha: 'premultiply' }
  try { if (file.type !== 'image/svg+xml') return await limit(await createImageBitmap(file, opts)) } catch { /* essai suivant */ }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = file.type === 'image/svg+xml' ? Math.max(1, 1600 / Math.max(img.width || 300, img.height || 300)) : 1
    const c = new OffscreenCanvas(Math.round((img.width || 300) * k), Math.round((img.height || 300) * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return await limit(await createImageBitmap(c, opts))
  } catch { throw new MediaError(L('Cette image est illisible.', 'This image cannot be read.'), 'image') } finally { URL.revokeObjectURL(url) }
}
/** Les très grandes photos sont ramenées à 8192 px, limite sûre des cartes graphiques. */
async function limit(b: ImageBitmap) {
  const k = 8192 / Math.max(b.width, b.height)
  if (k >= 1) return b
  const r = await createImageBitmap(b, { resizeWidth: Math.round(b.width * k), resizeHeight: Math.round(b.height * k), resizeQuality: 'high' })
  b.close()
  return r
}
async function openAnimated(m: Media, file: Blob): Promise<number> {
  try {
    const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type })
    await decoder.tracks.ready; await decoder.completed
    const n = decoder.tracks.selectedTrack?.frameCount ?? 1
    if (n < 2) { decoder.close(); return 0 }
    const times: number[] = []
    let t = 0
    for (let i = 0; i < n; i++) { const { image } = await decoder.decode({ frameIndex: i }); times.push(t); t += Math.max(0.02, (image.duration ?? 100000) / 1e6); if (!i) m.bitmap = await createImageBitmap(image); image.close() }
    m.gif = { decoder, times, total: t }
    return t
  } catch { return 0 }
}
/** Image d'une animation (GIF, WebP animé), en boucle. */
export async function gifFrame(g: Gif, t: number): Promise<{ i: number; image: VideoFrame }> {
  const i = gifIndex(g, t)
  return { i, image: (await g.decoder.decode({ frameIndex: i })).image }
}
export function gifIndex(g: Gif, t: number) { const x = ((t % g.total) + g.total) % g.total; let i = g.times.length - 1; while (i > 0 && g.times[i] > x) i--; return i }

/** Lecteur d'une vidéo pour un clip : décode en avance dans le sens de la lecture, saute quand il le faut. */
export class Reader {
  private sink: VideoSampleSink
  private it?: AsyncGenerator<VideoSample, void, unknown>
  private q: VideoSample[] = []
  private done = false
  private gen = 0
  private pump?: Promise<void>
  private lock: Promise<unknown> = Promise.resolve()
  /** Images décodées gardées pour la lecture à l'envers. */
  private back: { t: number; s: VideoSample }[] = []
  used = 0
  constructor(track: InputVideoTrack) { this.sink = new VideoSampleSink(track) }
  private restart(t: number) {
    this.gen++
    void this.it?.return?.()
    for (const s of this.q) s.close()
    this.q = []; this.done = false
    this.it = this.sink.samples(Math.max(0, t))
  }
  private async pull(gen: number) {
    const r = await this.it!.next()
    if (gen !== this.gen) { if (r.value) r.value.close(); return false }
    if (r.done) { this.done = true; return false }
    this.q.push(r.value)
    return true
  }
  private far(t: number) { return !this.it || !this.q.length || t < this.q[0].timestamp - 1e-3 || (!this.done && t > this.q[this.q.length - 1].timestamp + 1.5) }
  /** Image exacte à l'instant t (export, déplacement de la tête). */
  exact(t: number): Promise<VideoSample | null> {
    const run = async () => {
      await this.pump
      if (this.q.length && this.done && t >= this.q[0].timestamp - 1e-3 ? false : this.far(t)) this.restart(t)
      const gen = this.gen
      if (!this.q.length) await this.pull(gen)
      while (!this.done && gen === this.gen && this.q.length && (this.q[1] ?? this.q[0]).timestamp <= t + 1e-4) {
        if (this.q.length > 1) this.q.shift()!.close()
        if (this.q.length < 2) await this.pull(gen)
      }
      while (this.q.length > 1 && this.q[1].timestamp <= t + 1e-4) this.q.shift()!.close()
      return this.q[0] ?? null
    }
    const p = this.lock.then(run, run)
    this.lock = p.catch(() => null)
    return p
  }
  /** Meilleure image disponible tout de suite ; prépare les suivantes. */
  live(t: number): VideoSample | null {
    if (!this.pump) {
      if (this.far(t)) this.restart(t)
      const gen = this.gen
      this.pump = (async () => { while (gen === this.gen && !this.done && this.q.length < 5) if (!(await this.pull(gen))) break })().catch(() => { this.done = true }).finally(() => { this.pump = undefined })
    }
    while (this.q.length > 1 && this.q[1].timestamp <= t + 1e-4) this.q.shift()!.close()
    return this.q[0] ?? null
  }
  /** Lecture à l'envers : décode un bloc d'avance et le parcourt de la fin vers le début. */
  async backward(t: number): Promise<VideoSample | null> {
    const run = async () => {
      let hit = this.back.findLast(b => b.t <= t + 1e-4)
      if (!hit || t < this.back[0].t - 1e-4 || t > this.back[this.back.length - 1].t + 0.6) {
        for (const b of this.back) b.s.close()
        this.back = []
        const a = Math.max(0, t - 0.5)
        for await (const s of this.sink.samples(a, t + 0.05)) {
          // Copie réduite : garder les images du décodeur bloquerait la carte graphique.
          const k = Math.min(1, 1280 / Math.max(s.displayWidth, s.displayHeight)), c = new OffscreenCanvas(Math.round(s.displayWidth * k), Math.round(s.displayHeight * k))
          s.drawWithFit(c.getContext('2d')!, { fit: 'fill' })
          const { VideoSample } = await import('mediabunny')
          this.back.push({ t: s.timestamp, s: new VideoSample(c, { timestamp: s.timestamp }) })
          s.close()
        }
        hit = this.back.findLast(b => b.t <= t + 1e-4) ?? this.back[0]
      }
      return hit?.s ?? null
    }
    const p = this.lock.then(run, run)
    this.lock = p.catch(() => null)
    return p
  }
  close() {
    this.gen++
    void this.it?.return?.()
    for (const s of this.q) s.close()
    for (const b of this.back) b.s.close()
    this.q = []; this.back = []; this.it = undefined
  }
}

/** Son décodé en stéréo 48 kHz, par tranches de 4 s alignées à l'échantillon : les raccords sont inaudibles. */
export function chunk(id: string, k: number): Promise<AudioBuffer> {
  const m = library.get(id)
  if (!m?.audio) return Promise.resolve(silence())
  const hit = m.chunks.get(k)
  if (hit) { m.chunks.delete(k); m.chunks.set(k, hit); return hit }
  const p = decodeChunk(m.audio, k)
  m.chunks.set(k, p)
  p.catch(() => m.chunks.delete(k))
  while (m.chunks.size > 24) m.chunks.delete(m.chunks.keys().next().value!)
  return p
}
const silence = (n = CHUNK * RATE) => new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE })
async function decodeChunk(track: InputAudioTrack, k: number): Promise<AudioBuffer> {
  const sink = new AudioBufferSink(track), a = k * CHUNK, b = a + CHUNK, pad = 0.05
  const parts: { t: number; buf: AudioBuffer }[] = []
  for await (const w of sink.buffers(Math.max(0, a - pad), b + pad)) parts.push({ t: w.timestamp, buf: w.buffer })
  if (!parts.length) return silence()
  const sr = parts[0].buf.sampleRate, ch = Math.min(2, parts[0].buf.numberOfChannels), t0 = parts[0].t
  const last = parts[parts.length - 1], n = Math.max(1, Math.round((last.t - t0) * sr) + last.buf.length)
  const whole = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: sr })
  for (const p of parts) {
    const at = Math.max(0, Math.round((p.t - t0) * sr))
    if (p.buf.numberOfChannels > 2) { const mix = downmix(p.buf); whole.copyToChannel(mix[0], 0, at); whole.copyToChannel(mix[1], 1, at) }
    else for (let c = 0; c < ch; c++) whole.copyToChannel(p.buf.getChannelData(Math.min(c, p.buf.numberOfChannels - 1)), c, at)
  }
  const ctx = new OfflineAudioContext(2, CHUNK * RATE, RATE), s = new AudioBufferSourceNode(ctx, { buffer: whole })
  s.connect(ctx.destination)
  const d = t0 - a
  if (d >= 0) s.start(d); else s.start(0, -d)
  return ctx.startRendering()
}
function downmix(b: AudioBuffer): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const l = new Float32Array(b.length), r = new Float32Array(b.length), n = b.numberOfChannels
  const g = (i: number, x: number, y: number) => { const d = b.getChannelData(i); for (let k = 0; k < d.length; k++) { l[k] += d[k] * x; r[k] += d[k] * y } }
  g(0, 0.6, 0); g(1, 0, 0.6); if (n > 2) g(2, 0.42, 0.42); if (n > 4) { g(4, 0.35, 0); if (n > 5) g(5, 0, 0.35) }
  return [l, r]
}
/** Son d'un passage [a,b) en deux canaux, pour les traitements (débruitage, sous-titres, rythme). */
export async function pcm(id: string, a: number, b: number, onProgress?: (x: number) => void): Promise<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]> {
  const i0 = Math.round(a * RATE), n = Math.max(1, Math.round((b - a) * RATE)), out: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(n), new Float32Array(n)], cs = CHUNK * RATE
  const k0 = Math.floor(i0 / cs), k1 = Math.floor((i0 + n - 1) / cs)
  for (let k = k0; k <= k1; k++) {
    if (k < 0) continue
    const buf = await chunk(id, k), from = Math.max(0, i0 - k * cs), at = k * cs + from - i0, len = Math.min(cs - from, n - at)
    for (let c = 0; c < 2; c++) out[c].set(buf.getChannelData(c).subarray(from, from + len), at)
    onProgress?.((k - k0 + 1) / (k1 - k0 + 1))
  }
  return out
}

/** Forme d'onde : volume maximal 100 fois par seconde, de 0 à 255. */
export const PEAKS = 100
const peakCache = new Map<string, { data: Uint8Array; ready: number }>(), peakJobs = new Map<string, Promise<void>>()
export const peaksOf = (id: string) => peakCache.get(id)
export function loadPeaks(a: Asset, onUpdate: () => void): Promise<void> {
  const running = peakJobs.get(a.id)
  if (running) return running
  const job = (async () => {
    const m = library.get(a.id)
    if (!m?.audio) return
    const rec = { data: new Uint8Array(Math.ceil(a.duration * PEAKS) + 1), ready: 0 }
    peakCache.set(a.id, rec)
    let lastUi = performance.now()
    for await (const w of new AudioBufferSink(m.audio).buffers()) {
      const sr = w.buffer.sampleRate, chans = Math.min(2, w.buffer.numberOfChannels)
      for (let c = 0; c < chans; c++) {
        const d = w.buffer.getChannelData(c)
        for (let i = 0; i < d.length; i++) { const v = Math.min(255, Math.abs(d[i]) * 255), at = Math.floor((w.timestamp + i / sr) * PEAKS); if (at >= 0 && at < rec.data.length && v > rec.data[at]) rec.data[at] = v }
      }
      rec.ready = w.timestamp + w.duration
      if (performance.now() - lastUi > 250) { lastUi = performance.now(); onUpdate(); await new Promise(r => setTimeout(r)) }
    }
    rec.ready = a.duration
    onUpdate()
  })().catch(() => {})
  peakJobs.set(a.id, job)
  return job
}
export function setPeaks(id: string, data: Uint8Array) { peakCache.set(id, { data, ready: data.length / PEAKS }); peakJobs.set(id, Promise.resolve()) }

/** Vignettes de la timeline : une image clé près de chaque instant demandé, décodée une seule fois. */
export const THUMB_H = 96
const thumbs = new Map<string, Map<number, ImageBitmap | 'busy'>>()
const wanted: { id: string; k: number; t: number; cb: () => void }[] = []
let working = 0
/** Pas entre deux vignettes, pour ne jamais en produire plus de 240 par fichier. */
export const thumbStep = (a: Asset) => Math.max(1, Math.ceil(a.duration / 240))
export function thumb(a: Asset, t: number, cb: () => void): ImageBitmap | null {
  if (a.kind === 'image') return library.get(a.id)?.bitmap ?? null
  const step = thumbStep(a), k = Math.max(0, Math.min(Math.floor(t / step), Math.floor(a.duration / step)))
  let m = thumbs.get(a.id)
  if (!m) thumbs.set(a.id, m = new Map())
  const hit = m.get(k)
  if (hit && hit !== 'busy') return hit
  if (!hit) { m.set(k, 'busy'); wanted.push({ id: a.id, k, t: k * step, cb }); void work() }
  // En attendant, la plus proche déjà prête.
  for (let d = 1; d < 8; d++) for (const j of [k - d, k + d]) { const n = m.get(j); if (n && n !== 'busy') return n }
  return null
}
async function work() {
  if (working >= 2) return
  working++
  try {
    for (let job = wanted.pop(); job; job = wanted.pop()) {
      const v = library.get(job.id)?.video, m = thumbs.get(job.id)!
      if (!v) continue
      try {
        const key = await new EncodedPacketSink(v).getKeyPacket(job.t + 0.001, { metadataOnly: true })
        const w = await new CanvasSink(v, { height: THUMB_H }).getCanvas(Math.max(key?.timestamp ?? 0, await v.getFirstTimestamp()))
        if (w) m.set(job.k, await createImageBitmap(w.canvas))
        job.cb()
      } catch { /* vignette manquante : sans gravité */ }
    }
  } finally { working-- }
}
/** Miniature d'un média pour la bibliothèque. */
export async function poster(a: Asset): Promise<ImageBitmap | null> {
  const m = library.get(a.id)
  if (!m) return null
  if (m.bitmap) return m.bitmap
  if (!m.video) return null
  const s = new CanvasSink(m.video, { width: 320 }), w = await s.getCanvas(Math.max(await m.video.getFirstTimestamp(), Math.min(1, a.duration / 3)))
  return w ? createImageBitmap(w.canvas) : null
}
