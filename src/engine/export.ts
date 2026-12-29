/** Export : MP4, WebM, GIF, MP3, WAV. Rendu image par image, donc toujours complet même sur un appareil lent. */
import { AudioBufferSource, BufferTarget, CanvasSource, Mp3OutputFormat, Mp4OutputFormat, Output, StreamTarget, WavOutputFormat, WebMOutputFormat, canEncodeAudio, canEncodeVideo, type AudioCodec, type OutputFormat, type StreamTargetChunk, type VideoCodec } from 'mediabunny'
import { type Project, duration } from '../model.ts'
import { loadFontsOf } from './fonts.ts'
import { L } from '../i18n.ts'
import { Scene } from './scene.ts'
import { renderMix, silent } from './audio.ts'

export type Format = 'mp4' | 'webm' | 'gif' | 'mp3' | 'wav'
export interface ExportOptions { format: Format; height: number; fps: number; quality: 'low' | 'medium' | 'high' | 'max'; codec?: VideoCodec; from?: number; to?: number; alpha?: boolean; title?: string }
export interface ExportJob { signal: AbortSignal; onProgress: (done: number, fps: number) => void; /** Destination directe sur le disque ; sinon le fichier est rendu en mémoire. */ target?: FileSystemWritableFileStream | WritableStream; preview?: HTMLCanvasElement }
export class ExportError extends Error {}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
export function sizeFor(p: Project, height: number) { const short = Math.min(p.w, p.h), k = height / short; return { w: even(p.w * k), h: even(p.h * k) } }
export function bitrate(w: number, h: number, fps: number, q: ExportOptions['quality'], codec: VideoCodec) {
  const bpp = { low: 0.045, medium: 0.08, high: 0.13, max: 0.22 }[q], eff = codec === 'avc' ? 1 : codec === 'vp8' ? 1.1 : 0.65
  return Math.round(Math.min(120e6, Math.max(6e5, w * h * fps * bpp * eff * (fps > 40 ? 0.8 : 1))))
}
export function estimate(p: Project, o: ExportOptions) {
  const d = (o.to ?? duration(p)) - (o.from ?? 0), { w, h } = sizeFor(p, o.height)
  if (o.format === 'mp3') return d * 24000
  if (o.format === 'wav') return d * 192000
  if (o.format === 'gif') return d * Math.min(o.fps, 15) * w * h * 0.35
  return (d * (bitrate(w, h, o.fps, o.quality, o.codec ?? (o.format === 'mp4' ? 'avc' : 'vp9')) + 192000)) / 8
}
async function aacReady() {
  if (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 192000 })) return true
  const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
  registerAacEncoder()
  return canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 192000 })
}
/** Codecs vidéo utilisables ici pour ce format et cette taille. */
export async function videoCodecs(format: Format, w: number, h: number): Promise<VideoCodec[]> {
  const list: VideoCodec[] = format === 'mp4' ? ['avc', 'hevc', 'av1', 'vp9'] : ['vp9', 'av1', 'vp8']
  const ok = await Promise.all(list.map(c => canEncodeVideo(c, { width: w, height: h, bitrate: 5e6 }).catch(() => false)))
  return list.filter((_, i) => ok[i])
}

export async function exportProject(p: Project, o: ExportOptions, job: ExportJob): Promise<Blob | null> {
  const from = o.from ?? 0, to = o.to ?? duration(p), len = to - from
  if (len <= 0) throw new ExportError(L('Le montage est vide : ajoutez au moins un clip.', 'The timeline is empty: add at least one clip.'))
  await loadFontsOf(p)
  const stop = () => { if (job.signal.aborted) throw new DOMException('abort', 'AbortError') }
  if (o.format === 'gif') return exportGif(p, o, job, from, len, stop)
  const sound = o.format === 'mp3' || o.format === 'wav'
  if (o.format === 'mp3') { const { registerMp3Encoder } = await import('@mediabunny/mp3-encoder'); if (!(await canEncodeAudio('mp3'))) registerMp3Encoder() }
  const { w, h } = sizeFor(p, o.height), stream = job.target
  const format: OutputFormat = o.format === 'mp4' ? new Mp4OutputFormat({ fastStart: stream ? false : 'in-memory' }) : o.format === 'webm' ? new WebMOutputFormat() : o.format === 'mp3' ? new Mp3OutputFormat() : new WavOutputFormat()
  const target = stream ? new StreamTarget(stream as WritableStream<StreamTargetChunk>, { chunked: true }) : new BufferTarget()
  const out = new Output({ format, target })
  let scene: Scene | null = null, video: CanvasSource | null = null
  try {
    if (!sound) {
      const codecs = await videoCodecs(o.format, w, h), codec = o.codec && codecs.includes(o.codec) ? o.codec : codecs[0]
      if (!codec) throw new ExportError(L('Cet appareil ne sait pas encoder à cette taille. Choisissez une résolution plus basse.', 'This device cannot encode at this size. Choose a lower resolution.'))
      const canvas = new OffscreenCanvas(w, h)
      scene = new Scene(canvas); scene.strict = true; scene.p = p; scene.resize(w, h); scene.transparent = !!o.alpha
      video = new CanvasSource(canvas, { codec, bitrate: bitrate(w, h, o.fps, o.quality, codec), keyFrameInterval: 2, alpha: o.alpha ? 'keep' : 'discard', latencyMode: 'quality' })
      out.addVideoTrack(video, { frameRate: o.fps })
    }
    let audio: AudioBufferSource | null = null
    if (sound || !silent(p)) {
      const codec: AudioCodec = o.format === 'mp3' ? 'mp3' : o.format === 'wav' ? 'pcm-s16' : o.format === 'mp4' && (await aacReady()) ? 'aac' : 'opus'
      audio = new AudioBufferSource(codec === 'pcm-s16' ? { codec } : { codec, bitrate: 192000 })
      out.addAudioTrack(audio)
    }
    out.setMetadataTags({ title: o.title ?? p.name })
    await out.start()
    const n = Math.max(1, Math.round(len * o.fps)), step = 10
    let audioT = 0, t0 = performance.now(), shown = 0
    const feed = async (until: number) => { while (audio && audioT < len - 1e-6 && audioT < until) { const b = Math.min(len, audioT + step); await audio.add(await renderMix(p, from + audioT, from + b)); audioT = b; stop(); if (sound) job.onProgress(audioT / len, 0) } }
    if (sound) await feed(len)
    else for (let i = 0; i < n; i++) {
      stop()
      const t = i / o.fps
      if (audioT < t + 1) await feed(t + 1)
      await scene!.prepare(from + t)
      if (scene!.gl.lost) throw new ExportError(L('La carte graphique a coupé le rendu. Relancez l’export, si besoin à une résolution plus basse.', 'The graphics card stopped the render. Export again, at a lower resolution if needed.'))
      scene!.draw(from + t)
      await video!.add(t, 1 / o.fps)
      if (i % 30 === 29) scene!.prune(1500)
      const now = performance.now()
      if (now - shown > 200) { shown = now; job.onProgress((i + 1) / n, ((i + 1) / (now - t0)) * 1000); if (job.preview) { const g = job.preview.getContext('2d')!; g.drawImage(scene!.gl.canvas, 0, 0, job.preview.width, job.preview.height) } await new Promise(r => setTimeout(r)) }
    }
    await feed(len)
    await out.finalize()
    job.onProgress(1, 0)
    return target instanceof BufferTarget ? new Blob([target.buffer!], { type: await mime(o.format) }) : null
  } catch (e) {
    await out.cancel().catch(() => {})
    throw e
  } finally { scene?.destroy() }
}
const mime = async (f: Format) => ({ mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif', mp3: 'audio/mpeg', wav: 'audio/wav' })[f]

async function exportGif(p: Project, o: ExportOptions, job: ExportJob, from: number, len: number, stop: () => void): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc'), { w, h } = sizeFor(p, o.height), fps = Math.min(o.fps, 25), n = Math.max(1, Math.round(len * fps))
  const gl = new OffscreenCanvas(w, h), scene = new Scene(gl), read = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!, gif = GIFEncoder()
  scene.strict = true; scene.p = p; scene.resize(w, h)
  try {
    const t0 = performance.now()
    for (let i = 0; i < n; i++) {
      stop()
      await scene.prepare(from + i / fps); scene.draw(from + i / fps)
      read.drawImage(gl, 0, 0)
      const { data } = read.getImageData(0, 0, w, h), pal = quantize(data, 256, { format: 'rgb565' })
      gif.writeFrame(applyPalette(data, pal, 'rgb565'), w, h, { palette: pal, delay: Math.round(1000 / fps) })
      job.onProgress((i + 1) / n, ((i + 1) / (performance.now() - t0)) * 1000)
      if (i % 4 === 0) await new Promise(r => setTimeout(r))
    }
    gif.finish()
    const blob = new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: 'image/gif' })
    if (job.target) { const wr = (job.target as WritableStream).getWriter(); await wr.write(blob); await wr.close() }
    return blob
  } finally { scene.destroy() }
}
/** Image fixe du montage, à la taille du projet. */
export async function snapshot(p: Project, t: number, type = 'image/png'): Promise<Blob> {
  await loadFontsOf(p)
  const c = new OffscreenCanvas(p.w, p.h), s = new Scene(c)
  try { s.strict = true; s.p = p; s.resize(p.w, p.h); await s.prepare(t); s.draw(t); return await c.convertToBlob({ type, quality: 0.95 }) } finally { s.destroy() }
}
