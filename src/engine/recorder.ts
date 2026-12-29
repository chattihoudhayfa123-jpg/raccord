/**
 * Enregistreur : écran, caméra et micro, ensemble ou séparés. Une seule horloge pour toutes les pistes, donc des fichiers
 * qui commencent et finissent au même instant, pauses comprises. Rien ne quitte l'appareil.
 */
import { AudioSample, AudioSampleSource, BufferTarget, Mp4OutputFormat, Output, StreamTarget, VideoSample, VideoSampleSource, WebMOutputFormat, canEncodeAudio, canEncodeVideo, type AudioCodec, type StreamTargetChunk, type VideoCodec } from 'mediabunny'
import { L } from '../i18n.ts'

export interface RecordOptions {
  screen?: boolean; camera?: boolean; mic?: boolean
  /** Son de l'ordinateur ou de l'onglet partagé, si le navigateur le propose. */
  systemAudio?: boolean
  cameraId?: string; micId?: string
  /** Secondes avant le départ ; l'aperçu est visible pendant ce temps. */
  countdown?: number
  fps?: number
  /** Voix traitée par le navigateur (écho, bruit, volume). Vrai par défaut. */
  clean?: boolean
}
export interface Session {
  /** Flux à montrer en aperçu (`video.srcObject`, toujours muet pour éviter le larsen). */
  readonly streams: { screen?: MediaStream; camera?: MediaStream; mic?: MediaStream }
  readonly phase: 'countdown' | 'recording' | 'paused' | 'done'
  /** Tenue quand l'enregistrement commence vraiment : lancer ici la lecture du montage pour une voix off. */
  readonly started: Promise<void>
  /** Secondes restantes avant le départ, 0 ensuite. */
  countdown(): number
  /** Volume du micro (à défaut, du son de l'ordinateur), de 0 à 1 sur une échelle en décibels. */
  level(): number
  seconds(): number
  pause(): void
  resume(): void
  /** Dans l'ordre : écran, caméra, micro seul. La voix est dans le fichier de la caméra s'il y en a un, sinon dans celui de l'écran s'il n'a pas déjà un son, sinon à part. */
  stop(): Promise<File[]>
  cancel(): Promise<void>
  /** Le partage a été coupé, ou un appareil débranché : tout est figé, il reste à appeler stop() pour récupérer les fichiers. */
  onended?: (message: string) => void
}
export type RecorderCode = 'denied' | 'missing' | 'busy' | 'unsupported' | 'insecure' | 'encoder' | 'failed'
export class RecorderError extends Error { constructor(message: string, readonly code: RecorderCode, cause?: unknown) { super(message, { cause }) } }

// --- Ce que l'appareil permet ----------------------------------------------------
const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent)
const mobile = () => /Android|iPhone|iPad|iPod/i.test(ua()) || (/Macintosh/.test(ua()) && navigator.maxTouchPoints > 1)
/** Partage d'écran : ordinateurs seulement, les navigateurs de téléphone ne le proposent pas. */
export const canScreen = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !mobile()
export const canCamera = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
export const canMic = canCamera
/** Son de l'ordinateur : navigateurs Chromium sur ordinateur. Sur Mac et Linux, il se limite souvent à l'onglet partagé. */
export const canSystemAudio = () => canScreen() && /Chrome\//.test(ua())
export interface Device { id: string; label: string }
/** Caméras et micros branchés. Les noms n'apparaissent qu'une fois l'accès accordé. */
export async function devices(): Promise<{ cameras: Device[]; mics: Device[] }> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => null)) ?? []
  const pick = (kind: MediaDeviceKind, name: string) => {
    const l = all.filter(d => d.kind === kind), real = l.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications')
    return (real.length ? real : l).map((d, i) => ({ id: d.deviceId, label: d.label || `${name} ${i + 1}` }))
  }
  return { cameras: pick('videoinput', L('Caméra', 'Camera')), mics: pick('audioinput', L('Micro', 'Microphone')) }
}

type Need = 'screen' | 'camera' | 'mic' | 'both'
/** Traduit un refus du navigateur en phrase utile. */
export function explain(e: unknown, need: Need): RecorderError {
  if (e instanceof RecorderError) return e
  const name = (e as DOMException)?.name ?? '', msg = String((e as Error)?.message ?? '')
  const thing = need === 'camera' ? L('la caméra', 'the camera') : need === 'mic' ? L('le micro', 'the microphone') : L('la caméra et le micro', 'the camera and microphone')
  if (typeof isSecureContext !== 'undefined' && !isSecureContext) return new RecorderError(L('L’enregistrement demande une adresse sécurisée (https).', 'Recording needs a secure address (https).'), 'insecure', e)
  if (need === 'screen') {
    if (/system|permission denied by/i.test(msg) && name === 'NotAllowedError') return new RecorderError(L('Le système bloque l’enregistrement de l’écran. Autorisez-le dans les réglages de confidentialité de l’ordinateur, puis relancez l’application.', 'The system blocks screen recording. Allow it in the computer’s privacy settings, then restart the app.'), 'denied', e)
    if (name === 'NotAllowedError' || name === 'AbortError') return new RecorderError(L('Aucun écran choisi : l’enregistrement n’a pas commencé.', 'No screen selected: recording did not start.'), 'denied', e)
    if (name === 'NotReadableError') return new RecorderError(L('Cette fenêtre ou cet écran ne peut pas être enregistré. Choisissez-en un autre.', 'This window or screen cannot be recorded. Choose another one.'), 'busy', e)
    if (name === 'NotFoundError') return new RecorderError(L('Aucun écran à enregistrer n’a été trouvé.', 'No screen to record was found.'), 'missing', e)
    return new RecorderError(L('Cet appareil ne permet pas d’enregistrer l’écran.', 'This device cannot record the screen.'), 'unsupported', e)
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') return new RecorderError(L(`Raccord n’a pas accès à ${thing}. Autorisez l’accès dans les réglages du navigateur ou de l’appareil, puis réessayez.`, `Raccord has no access to ${thing}. Allow it in the browser or device settings, then try again.`), 'denied', e)
  if (name === 'NotFoundError') return new RecorderError(need === 'camera' ? L('Aucune caméra trouvée. Branchez-en une, puis réessayez.', 'No camera found. Plug one in, then try again.') : need === 'mic' ? L('Aucun micro trouvé. Branchez-en un, puis réessayez.', 'No microphone found. Plug one in, then try again.') : L('Il manque une caméra ou un micro. Branchez-les, puis réessayez.', 'A camera or a microphone is missing. Plug them in, then try again.'), 'missing', e)
  if (name === 'OverconstrainedError') return new RecorderError(L('L’appareil choisi n’est plus branché. Choisissez-en un autre.', 'The selected device is no longer connected. Choose another one.'), 'missing', e)
  if (name === 'NotReadableError' || name === 'AbortError') return new RecorderError(L(`Impossible d’ouvrir ${thing} : une autre application s’en sert peut-être. Fermez-la, puis réessayez.`, `Could not open ${thing}: another app may be using it. Close it, then try again.`), 'busy', e)
  return new RecorderError(L(`L’enregistrement avec ${thing} a échoué.`, `Recording with ${thing} failed.`), 'failed', e)
}

// --- Horloge -----------------------------------------------------------------------
/** Temps d'enregistrement en secondes, pauses retirées. Les instants reçus sont ceux de performance.now(), en millisecondes. */
export class Clock {
  /** Tronçons enregistrés : a et b en millisecondes réelles, at en secondes d'enregistrement. */
  readonly parts: { a: number; b: number; at: number }[] = []
  get running() { const p = this.parts.at(-1); return !!p && p.b === Infinity }
  start(now: number) { if (!this.running) this.parts.push({ a: now, b: Infinity, at: this.at(now) }) }
  stop(now: number) { const p = this.parts.at(-1); if (p && p.b === Infinity) p.b = Math.max(p.a, now) }
  at(now: number) { const p = this.parts.at(-1); return p ? p.at + Math.max(0, Math.min(now, p.b) - p.a) / 1000 : 0 }
}
/**
 * Pose des blocs de son sur le temps d'enregistrement : coupe ce qui tombe hors des tronçons, comble les trous par du
 * silence et ne recale qu'au-delà de `slack`, pour ne pas découper un son qui n'a que des livraisons irrégulières.
 */
export class Lane {
  cursor = 0
  private late = 0
  private part = -1
  constructor(readonly rate: number, readonly channels: number, private write: (planes: Float32Array<ArrayBuffer>[], at: number) => void, private slack = 0.04) {}
  /** `end` : instant réel (ms) de la fin du bloc. */
  push(planes: Float32Array<ArrayBuffer>[], end: number, clock: Clock) {
    const n = planes[0].length, a = end - (n / this.rate) * 1000
    clock.parts.forEach((p, k) => {
      if (k < this.part || p.b <= a || p.a >= end) return
      const i0 = Math.max(0, Math.round(((p.a - a) / 1000) * this.rate)), i1 = Math.min(n, Math.round(((p.b - a) / 1000) * this.rate))
      if (i1 <= i0) return
      const want = Math.round((p.at + Math.max(0, a - p.a) / 1000) * this.rate), diff = want - this.cursor, fresh = k !== this.part
      this.part = k
      let from = i0
      this.late = Math.abs(diff) > this.slack * this.rate ? this.late + 1 : 0
      // Un vrai trou se voit d'un coup ; un petit décalage doit durer avant d'être corrigé.
      if (fresh || this.late >= 3 || diff > this.slack * 4 * this.rate) {
        this.late = 0
        if (diff > 0) this.silence(want)
        else from = i0 - diff
      }
      if (from < i1) this.put(planes.map(c => c.slice(from, i1)))
    })
  }
  /** Silence jusqu'à la position voulue. */
  silence(to: number) { while (this.cursor < to) { const n = Math.min(this.rate, to - this.cursor); this.put(Array.from({ length: this.channels }, () => new Float32Array(n))) } }
  private put(planes: Float32Array<ArrayBuffer>[]) {
    const out = Array.from({ length: this.channels }, (_, c) => planes[Math.min(c, planes.length - 1)])
    this.write(out, this.cursor)
    this.cursor += out[0].length
  }
}
/** Interpolation linéaire, pour un micro qui change de fréquence en cours de route. */
function rerate(d: Float32Array, from: number, to: number) {
  const n = Math.max(1, Math.round((d.length * to) / from)), out = new Float32Array(n)
  for (let i = 0; i < n; i++) { const x = Math.min(d.length - 1, (i * from) / to), j = Math.floor(x); out[i] = d[j] + ((d[j + 1] ?? d[j]) - d[j]) * (x - j) }
  return out
}

// --- Captation -----------------------------------------------------------------------
type Processor<T> = new (o: { track: MediaStreamTrack }) => { readable: ReadableStream<T> }
const processor = <T>() => (globalThis as unknown as { MediaStreamTrackProcessor?: Processor<T> }).MediaStreamTrackProcessor

/** Dernière image d'une piste vidéo. */
class Eye {
  private frame?: VideoFrame
  private video?: HTMLVideoElement
  private reader?: ReadableStreamDefaultReader<VideoFrame>
  readonly first: Promise<void>
  constructor(track: MediaStreamTrack) {
    const P = processor<VideoFrame>()
    this.first = P ? new Promise((ok, no) => {
      const r = this.reader = new P({ track }).readable.getReader()
      void (async () => { for (;;) { const { done, value } = await r.read(); if (done) break; this.frame?.close(); this.frame = value; ok() } })().catch(no)
    }) : new Promise((ok, no) => {
      // Safari et Firefox : on lit l'image d'un élément vidéo hors écran.
      const v = this.video = document.createElement('video')
      v.muted = true; v.playsInline = true; v.srcObject = new MediaStream([track])
      v.style.cssText = 'position:fixed;left:-9px;top:-9px;width:1px;height:1px;opacity:0;pointer-events:none'
      document.body.append(v)
      v.onloadeddata = () => ok()
      v.play().catch(no)
    })
    this.first.catch(() => {})
  }
  size() { return this.video ? { w: this.video.videoWidth, h: this.video.videoHeight } : { w: this.frame?.displayWidth ?? 0, h: this.frame?.displayHeight ?? 0 } }
  shot(t: number, dur: number): VideoSample | null {
    const at = { timestamp: Math.round(t * 1e6), duration: Math.round(dur * 1e6) }
    if (this.video) return this.video.readyState >= 2 ? new VideoSample(new VideoFrame(this.video, at)) : null
    return this.frame ? new VideoSample(new VideoFrame(this.frame, at)) : null
  }
  close() { void this.reader?.cancel().catch(() => {}); this.frame?.close(); this.frame = undefined; if (this.video) { this.video.srcObject = null; this.video.remove() } }
}
/** Écoute une piste de son et donne des blocs datés. */
class Ear {
  peak = 0
  private at = 0
  private reader?: ReadableStreamDefaultReader<AudioData>
  private ctx?: AudioContext
  /** Dernier instant réel (ms) couvert par un bloc reçu. */
  heard = 0
  onblock?: (planes: Float32Array<ArrayBuffer>[], end: number, rate: number) => void
  constructor(track: MediaStreamTrack) {
    const P = processor<AudioData>()
    if (P) {
      const r = this.reader = new P({ track }).readable.getReader()
      // Écart entre l'horloge du son et la nôtre : le plus petit retard de livraison observé, relâché lentement pour suivre une dérive.
      let shift = Infinity
      void (async () => {
        for (;;) {
          const { done, value: d } = await r.read()
          if (done) break
          const planes = Array.from({ length: Math.min(2, d.numberOfChannels) }, (_, c) => { const a = new Float32Array(d.numberOfFrames); d.copyTo(a, { planeIndex: c, format: 'f32-planar' }); return a })
          const e = d.timestamp / 1000 + (d.numberOfFrames / d.sampleRate) * 1000
          shift = Math.min(shift + 0.002, performance.now() - e)
          this.take(planes, e + shift, d.sampleRate)
          d.close()
        }
      })().catch(() => {})
    } else {
      const ctx = this.ctx = new AudioContext(), src = ctx.createMediaStreamSource(new MediaStream([track])), p = ctx.createScriptProcessor(1024, 2, 1)
      p.onaudioprocess = e => this.take([0, 1].map(c => new Float32Array(e.inputBuffer.getChannelData(c))), performance.now(), ctx.sampleRate)
      src.connect(p); p.connect(ctx.destination)
      void ctx.resume()
    }
  }
  private take(planes: Float32Array<ArrayBuffer>[], end: number, rate: number) {
    let m = 0
    for (const c of planes) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > m) m = v }
    const now = performance.now()
    this.peak = Math.max(m, this.fallen(now)); this.at = now; this.heard = end
    this.onblock?.(planes, end, rate)
  }
  /** Retombée de l'aiguille : 26 dB par seconde. */
  private fallen(now: number) { return this.peak * 10 ** (-(now - this.at) * 0.0013) }
  level() { const v = this.fallen(performance.now()); return v < 0.001 ? 0 : Math.min(1, 1 + (20 * Math.log10(v)) / 60) }
  close() { void this.reader?.cancel().catch(() => {}); void this.ctx?.close().catch(() => {}); this.onblock = undefined }
}

// --- Fichiers ------------------------------------------------------------------------
const TEMP = 'prises'
/** Fichier provisoire sur le disque de l'appareil : une prise d'une heure ne tient pas en mémoire. */
async function tempFile(ext: string): Promise<{ handle: FileSystemFileHandle; stream: FileSystemWritableFileStream; remove: () => Promise<void> } | null> {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(TEMP, { create: true }), name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const handle = await dir.getFileHandle(name, { create: true })
    return { handle, stream: await handle.createWritable(), remove: () => dir.removeEntry(name).catch(() => {}) }
  } catch { return null }
}
/** Efface les prises de plus d'un jour : elles ont été copiées dans leur projet. */
export async function sweepTakes(older = 864e5) {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(TEMP) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }, old: string[] = []
    for await (const k of dir.keys()) if (Date.now() - Number(k.split('-')[0]) > older) old.push(k)
    for (const k of old) await dir.removeEntry(k).catch(() => {})
  } catch { /* pas de prise, ou pas de disque privé */ }
}
const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2)
const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}` }

/** Un fichier en cours d'écriture : une image, un son, ou les deux. */
class Take {
  private out!: Output
  private video?: VideoSampleSource
  private audio?: AudioSampleSource
  private lane?: Lane
  private temp: Awaited<ReturnType<typeof tempFile>> = null
  private next = 0
  /** Numéro de la dernière image confiée à l'encodeur. */
  private last = -1
  private waiting = 0
  private ext = 'mp4'
  error?: unknown
  constructor(readonly name: string, private fps: number, private clock: Clock, private eye?: Eye, private ear?: Ear, private rate = 48000, private channels = 2) {}
  async open() {
    const fail = (e: unknown) => { this.error ??= e }
    let codec: VideoCodec | undefined
    const { w, h } = this.eye?.size() ?? { w: 0, h: 0 }, k = Math.min(1, 3840 / Math.max(w, h, 1)), W = even(w * k), H = even(h * k)
    if (this.eye) {
      const bitrate = Math.round(Math.min(24e6, Math.max(2.5e6, W * H * this.fps * 0.11)))
      for (const c of ['avc', 'vp9', 'vp8'] as const) if (await canEncodeVideo(c, { width: W, height: H, bitrate }).catch(() => false)) { codec = c; break }
      if (!codec) throw new RecorderError(L('Cet appareil ne sait pas enregistrer de vidéo à cette taille.', 'This device cannot record video at this size.'), 'encoder')
      this.video = new VideoSampleSource({ codec, bitrate, keyFrameInterval: 1, latencyMode: 'realtime', onEncodedPacket: () => this.awake(), sizeChangeBehavior: 'contain', ...(W !== w || H !== h ? { transform: { width: W, height: H } } : {}) })
    }
    const mp4 = !codec || codec === 'avc'
    if (this.ear) {
      let sound: AudioCodec | undefined
      for (const c of mp4 ? (['aac', 'opus'] as const) : (['opus'] as const)) if (await canEncodeAudio(c, { numberOfChannels: this.channels, sampleRate: this.rate, bitrate: 160000 }).catch(() => false)) { sound = c; break }
      // Dernier recours sans encodeur : son non compressé, accepté partout.
      this.audio = new AudioSampleSource(sound ? { codec: sound, bitrate: 160000 } : { codec: mp4 ? 'pcm-s16' : 'opus', bitrate: 160000 })
      const src = this.audio, lane = this.lane = new Lane(this.rate, this.channels, (planes, at) => {
        const data = new Float32Array(planes.length * planes[0].length)
        planes.forEach((p, c) => data.set(p, c * p.length))
        const s = new AudioSample({ data, format: 'f32-planar', numberOfChannels: planes.length, sampleRate: this.rate, timestamp: at / this.rate })
        src.add(s).catch(fail).finally(() => s.close())
      })
      this.ear.onblock = (planes, end, rate) => lane.push(rate === this.rate ? planes : planes.map(p => rerate(p, rate, this.rate)), end, this.clock)
    }
    this.ext = !this.eye ? (mp4 ? 'm4a' : 'webm') : mp4 ? 'mp4' : 'webm'
    this.temp = await tempFile(this.ext)
    this.out = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: this.temp ? false : 'in-memory' }) : new WebMOutputFormat(), target: this.temp ? new StreamTarget(this.temp.stream as WritableStream<StreamTargetChunk>, { chunked: true, chunkSize: 4 << 20 }) : new BufferTarget() })
    if (this.video) this.out.addVideoTrack(this.video, { frameRate: this.fps })
    if (this.audio) this.out.addAudioTrack(this.audio)
    await this.out.start()
  }
  /** Écrit les images dues jusqu'à maintenant. La cadence est constante même si la source ne l'est pas. */
  tick(now: number) {
    const t = this.clock.at(now)
    if (this.video && this.eye) while (this.next / this.fps < t - 1e-6) void this.shoot()
    // Un son d'ordinateur muet n'envoie parfois rien : on avance quand même.
    if (this.lane && t - this.lane.cursor / this.rate > 1) this.lane.silence(Math.round((t - 0.5) * this.rate))
  }
  private async shoot(must = false) {
    const i = this.next++
    // Encodeur débordé : l'image précédente reste affichée un peu plus longtemps.
    if (this.waiting > this.fps && !must) return
    const s = this.eye!.shot(i / this.fps, 1 / this.fps)
    if (!s) return
    this.waiting++; this.last = i
    try { await this.video!.add(s) } catch (e) { this.error ??= e } finally { this.waiting--; s.close() }
  }
  private awake = () => {}
  /** Première image, un peu avant le départ : l'encodeur met parfois plus d'une seconde à rendre la première. */
  warm() { return this.video ? new Promise<void>(ok => { this.awake = ok; void this.shoot(true) }) : Promise.resolve() }
  heard(end: number) { return !this.ear || this.ear.heard >= end }
  async finish(frames: number): Promise<File> {
    // La dernière image est toujours écrite : c'est elle qui fixe la durée.
    if (this.video) { this.next = Math.min(this.next, frames); while (this.next < frames - 1) void this.shoot(); if (this.last < frames - 1) { this.next = frames - 1; void this.shoot(true) } }
    if (this.lane) this.lane.silence(Math.round((frames / this.fps) * this.rate))
    if (this.ear) this.ear.onblock = undefined
    await this.out.finalize()
    const type = `${this.eye ? 'video' : 'audio'}/${this.ext === 'webm' ? 'webm' : 'mp4'}`, name = `${this.name}.${this.ext}`
    if (this.temp) return new File([await this.temp.handle.getFile()], name, { type })
    return new File([(this.out.target as BufferTarget).buffer!], name, { type })
  }
  async discard() { if (this.ear) this.ear.onblock = undefined; await this.out?.cancel().catch(() => {}); await this.temp?.stream.abort?.().catch(() => {}); await this.temp?.remove() }
}

/** Horloge à part : les minuteries d'un onglet caché sont ralenties, or on enregistre justement une autre fenêtre. */
function metronome(ms: number, fn: () => void): () => void {
  try {
    const w = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' })
    let spare = 0
    w.onmessage = fn
    w.onerror = e => { e.preventDefault(); spare ||= setInterval(fn, ms) as unknown as number }
    w.postMessage({ cmd: 'tick', every: ms })
    return () => { w.terminate(); clearInterval(spare) }
  } catch { const id = setInterval(fn, ms); return () => clearInterval(id) }
}
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

// --- Séance ---------------------------------------------------------------------------
/** Demande les autorisations, ouvre les appareils et lance l'enregistrement. À appeler depuis un clic. */
export async function startRecording(o: RecordOptions): Promise<Session> {
  const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices, open: MediaStream[] = []
  const release = () => { for (const s of open) for (const t of s.getTracks()) { t.onended = null; t.stop() } }
  if (!o.screen && !o.camera && !o.mic) throw new RecorderError(L('Choisissez au moins l’écran, la caméra ou le micro.', 'Choose at least the screen, the camera or the microphone.'), 'missing')
  if (typeof VideoEncoder === 'undefined' && (o.screen || o.camera)) throw new RecorderError(L('Ce navigateur ne sait pas enregistrer de vidéo. Mettez-le à jour.', 'This browser cannot record video. Update it.'), 'unsupported')
  if ((o.screen && !canScreen()) || !md) throw explain(null, o.screen ? 'screen' : o.camera ? 'camera' : 'mic')
  void sweepTakes()
  const streams: { screen?: MediaStream; camera?: MediaStream; mic?: MediaStream } = {}, fps = o.fps ?? 30, clean = o.clean !== false
  let need: Need = 'screen'
  try {
    // L'écran d'abord : le navigateur n'accepte cette demande que juste après un clic.
    if (o.screen) {
      const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      open.push(streams.screen = await md.getDisplayMedia({ video: { frameRate: { ideal: fps } }, audio: o.systemAudio && canSystemAudio() ? raw : false, systemAudio: o.systemAudio ? 'include' : 'exclude', selfBrowserSurface: 'exclude', surfaceSwitching: 'include' } as DisplayMediaStreamOptions))
    }
    if (o.camera || o.mic) {
      need = o.camera && o.mic ? 'both' : o.camera ? 'camera' : 'mic'
      const s = await md.getUserMedia({
        video: o.camera ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: fps }, ...(o.cameraId ? { deviceId: { exact: o.cameraId } } : { facingMode: 'user' }) } : false,
        audio: o.mic ? { echoCancellation: clean, noiseSuppression: clean, autoGainControl: clean, ...(o.micId ? { deviceId: { exact: o.micId } } : {}) } : false,
      })
      open.push(s)
      if (o.camera) streams.camera = new MediaStream(s.getVideoTracks())
      if (o.mic) streams.mic = new MediaStream(s.getAudioTracks())
    }
  } catch (e) {
    release()
    // Une demande groupée ne dit pas lequel des deux appareils manque.
    if (need === 'both' && (e as DOMException)?.name === 'NotFoundError') { const d = await devices(); need = d.cameras.length ? 'mic' : d.mics.length ? 'camera' : 'both' }
    throw explain(e, need)
  }

  const clock = new Clock(), takes: Take[] = [], eyes: Eye[] = [], ears: Ear[] = []
  const tracks = { screen: streams.screen?.getVideoTracks()[0], system: streams.screen?.getAudioTracks()[0], camera: streams.camera?.getVideoTracks()[0], mic: streams.mic?.getAudioTracks()[0] }
  const eye = (t: MediaStreamTrack | undefined) => { if (!t) return undefined; const e = new Eye(t); eyes.push(e); return e }
  const ear = (t: MediaStreamTrack | undefined) => { if (!t) return undefined; const e = new Ear(t); ears.push(e); return e }
  const seen = { screen: eye(tracks.screen), camera: eye(tracks.camera) }, heard = { system: ear(tracks.system), mic: ear(tracks.mic) }
  const meter = heard.mic ?? heard.system
  let phase: Session['phase'] = 'countdown', endMetro = () => {}, lock: { release(): Promise<void> } | undefined, startAt = Infinity, warm = 0, gone = false, result: Promise<File[]> | undefined
  const shut = () => { gone = true; phase = 'done'; endMetro(); for (const e of [...eyes, ...ears]) e.close(); release(); void lock?.release().catch(() => {}) }
  const abandon = async () => { shut(); await Promise.all(takes.map(t => t.discard())) }

  const date = stamp(), spec = (t?: MediaStreamTrack): [number, number] => { const s = t?.getSettings(); return [s?.sampleRate && s.sampleRate >= 44100 ? s.sampleRate : 48000, Math.min(2, Math.max(1, s?.channelCount ?? 2))] }
  const micIn = !heard.mic ? null : seen.camera ? 'camera' : seen.screen && !heard.system ? 'screen' : 'alone'
  if (seen.screen) { const own = micIn === 'screen'; takes.push(new Take(`${L('Écran', 'Screen')} ${date}`, fps, clock, seen.screen, own ? heard.mic : heard.system, ...spec(own ? tracks.mic : tracks.system))) }
  if (seen.camera) takes.push(new Take(`${L('Caméra', 'Camera')} ${date}`, fps, clock, seen.camera, micIn === 'camera' ? heard.mic : undefined, ...spec(tracks.mic)))
  if (micIn === 'alone') takes.push(new Take(`${L('Micro', 'Microphone')} ${date}`, fps, clock, undefined, heard.mic, ...spec(tracks.mic)))

  let begin!: () => void, fail!: (e: unknown) => void
  const started = new Promise<void>((ok, no) => { begin = ok; fail = no })
  started.catch(() => {})
  const freeze = (message: string) => {
    if (gone || phase === 'done') return
    const early = phase === 'countdown'
    clock.stop(performance.now())
    phase = 'done'
    if (early) fail(new RecorderError(message, 'failed'))
    session.onended?.(message)
  }
  const session: Session = {
    streams, started,
    get phase() { return phase },
    countdown: () => (phase === 'countdown' ? (startAt === Infinity ? (o.countdown ?? 0) : Math.max(0, (startAt - performance.now()) / 1000)) : 0),
    level: () => meter?.level() ?? 0,
    seconds: () => clock.at(performance.now()),
    pause() { if (phase === 'recording') { clock.stop(performance.now()); phase = 'paused' } },
    resume() { if (phase === 'paused') { clock.start(performance.now()); phase = 'recording' } },
    stop: () => (result ??= (async () => {
      const now = performance.now()
      clock.stop(now)
      phase = 'done'
      const end = clock.parts.at(-1)?.b ?? now, dur = clock.at(now)
      if (dur < 0.05) { await abandon(); return [] }
      for (const t of takes) t.tick(now)
      // Les derniers blocs de son arrivent un peu après l'arrêt.
      for (let i = 0; i < 15 && !takes.every(t => t.heard(end)); i++) await wait(20)
      const frames = Math.max(1, Math.round(dur * fps))
      try {
        const bad = takes.find(t => t.error)
        if (bad) throw bad.error
        return await Promise.all(takes.map(t => t.finish(frames)))
      } catch (e) {
        await Promise.all(takes.map(t => t.discard()))
        throw new RecorderError(e instanceof DOMException && e.name === 'QuotaExceededError' ? L('Il n’y a plus assez de place sur l’appareil pour garder l’enregistrement.', 'There is not enough space on the device to keep the recording.') : L('L’enregistrement n’a pas pu être écrit.', 'The recording could not be written.'), 'encoder', e)
      } finally { shut() }
    })()),
    async cancel() { if (result) { await result.catch(() => {}); return } result = Promise.resolve([]); fail(new DOMException('cancel', 'AbortError')); await abandon() },
  }
  if (tracks.screen) tracks.screen.onended = () => freeze(L('Le partage d’écran a été arrêté. L’enregistrement est conservé.', 'Screen sharing was stopped. The recording is kept.'))
  if (tracks.camera) tracks.camera.onended = () => freeze(L('La caméra a été débranchée. L’enregistrement est conservé.', 'The camera was disconnected. The recording is kept.'))
  if (tracks.mic) tracks.mic.onended = () => freeze(L('Le micro a été débranché. L’enregistrement est conservé.', 'The microphone was disconnected. The recording is kept.'))

  try {
    // Tout doit tourner avant le départ : la première image existe dès l'instant zéro.
    await Promise.race([Promise.all(eyes.map(e => e.first)), wait(8000).then(() => { throw new RecorderError(L('La source choisie n’envoie aucune image. Réessayez avec une autre.', 'The selected source sends no picture. Try another one.'), 'failed') })])
    await Promise.all(takes.map(t => t.open()))
  } catch (e) { await abandon(); throw e instanceof RecorderError ? e : new RecorderError(L('L’enregistrement n’a pas pu démarrer.', 'Recording could not start.'), 'encoder', e) }
  void (navigator as { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then(l => { if (gone) void l.release(); else lock = l }, () => {})
  startAt = performance.now() + (o.countdown ?? 0) * 1000
  const step = () => {
    if (gone) return
    const now = performance.now()
    if (phase === 'countdown' && !warm && now >= startAt - 1200) { warm = 1; void Promise.all(takes.map(t => t.warm())).then(() => { warm = 2 }) }
    if (phase === 'countdown' && now >= startAt && (warm === 2 || now > startAt + 5000)) { clock.start(now); phase = 'recording'; begin() }
    if (phase === 'recording') for (const t of takes) t.tick(now)
    if (phase !== 'done' && takes.some(t => t.error)) freeze(L('L’enregistrement s’est interrompu : la place ou la mémoire manque.', 'Recording was interrupted: not enough space or memory.'))
  }
  endMetro = metronome(Math.max(4, 500 / fps), step)
  step()
  return session
}
