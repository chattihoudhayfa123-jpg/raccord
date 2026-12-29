/** Mixage. Le même graphe sert à l'écoute et à l'export. */
import { type Clip, type Project, clamp, duration, hasSound, sourceAdvance, val } from '../model.ts'
import { CHUNK, RATE, chunk } from './media.ts'
import { needsProcessing, processed, processedNow } from './audio-fx.ts'

interface Span { from: number; to: number; inFade: number; outFade: number }
/** Partie audible d'un clip : une transition fait se chevaucher les sons des deux plans. */
function spanOf(p: Project, c: Clip): Span {
  const next = p.clips.find(x => x.trans && x.track === c.track && Math.abs(c.start + c.dur - x.start) < 0.5 / p.fps), pre = (c.trans?.dur ?? 0) / 2, post = (next?.trans?.dur ?? 0) / 2
  return { from: c.start - pre, to: c.start + c.dur + post, inFade: pre * 2, outFade: post * 2 }
}
/** Clips qui font du son, pistes coupées exclues. */
export function audible(p: Project): Clip[] {
  return p.clips.filter(c => {
    const t = p.tracks.find(t => t.id === c.track)
    return !c.muted && !c.off && !!t && !t.muted && hasSound(p, c)
  })
}
export function gainAt(p: Project, c: Clip, t: number, s = spanOf(p, c), ducks?: { a: number; b: number }[]) {
  const local = t - c.start
  let g = Math.max(0, val(c.volume, clamp(local, 0, c.dur), 1)) * (p.tracks.find(x => x.id === c.track)?.volume ?? 1)
  if (c.fadeIn) g *= clamp(local / c.fadeIn, 0, 1)
  if (c.fadeOut) g *= clamp((c.dur - local) / c.fadeOut, 0, 1)
  if (s.inFade) g *= Math.sin(clamp((t - s.from) / s.inFade, 0, 1) * Math.PI / 2)
  if (s.outFade) g *= Math.cos(clamp((t - s.to + s.outFade) / s.outFade, 0, 1) * Math.PI / 2)
  if (c.duck && ducks) { let k = 0; for (const d of ducks) { const x = Math.min((t - d.a + 0.25) / 0.25, (d.b + 0.4 - t) / 0.4); if (x > k) k = Math.min(1, x) } g *= 1 - 0.72 * k }
  return g
}
/** Passages où une voix parle : la musique marquée « duck » baisse. */
const duckRanges = (p: Project) => audible(p).filter(c => !c.duck && (c.kind === 'video' || c.voice !== undefined || p.clips.some(x => x.duck && x.track !== c.track))).map(c => ({ a: c.start, b: c.start + c.dur }))

/** Écrêtage doux : transparent jusqu'à -1,4 dB, puis arrondi pour ne jamais saturer durement. */
const HEADROOM = 8
const SOFT = (() => { const n = 16385, c = new Float32Array(n), k = 0.85; for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * HEADROOM, a = Math.abs(x); c[i] = a <= k ? x : Math.sign(x) * (k + (1 - k) * Math.tanh((a - k) / (1 - k)) * 0.98) } return c })()

export class Mixer {
  readonly master: GainNode
  private limiter: WaveShaperNode
  private buses = new Map<string, { input: GainNode; span: Span; next: number; live: Set<AudioBufferSourceNode>; busy: boolean }>()
  private ducks: { a: number; b: number }[]
  private dead = false
  /** `at` : heure du contexte correspondant à l'instant `t0` du projet. */
  constructor(private ctx: BaseAudioContext, private p: Project, private t0: number, private at: number, out: AudioNode, private until = Infinity) {
    this.master = new GainNode(ctx)
    // Pas de compresseur ici : celui du navigateur retarde le son de 6 ms et relève le volume.
    this.limiter = new WaveShaperNode(ctx, { curve: SOFT })
    const down = new GainNode(ctx, { gain: 1 / HEADROOM })
    this.master.connect(down).connect(this.limiter).connect(out)
    this.ducks = p.clips.some(c => c.duck) ? duckRanges(p) : []
  }
  private when(t: number) { return this.at + t - this.t0 }
  private bus(c: Clip) {
    let b = this.buses.get(c.id)
    if (b) return b
    const input = new GainNode(this.ctx), vol = new GainNode(this.ctx, { gain: 0 }), span = spanOf(this.p, c)
    let n: AudioNode = input
    const chain = (x: AudioNode) => { n.connect(x); n = x }
    if (c.voice) {
      // « Voix claire » : coupe les graves inutiles, éclaircit et resserre le niveau.
      const k = c.voice
      chain(new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 60 + 50 * k, Q: 0.7 })); chain(new BiquadFilterNode(this.ctx, { type: 'peaking', frequency: 300, Q: 1, gain: -3 * k })); chain(new BiquadFilterNode(this.ctx, { type: 'peaking', frequency: 3400, Q: 0.9, gain: 4.5 * k }))
      chain(new DynamicsCompressorNode(this.ctx, { threshold: -14 - 14 * k, knee: 12, ratio: 1 + 3 * k, attack: 0.005, release: 0.15 })); chain(new GainNode(this.ctx, { gain: 1 + 0.25 * k }))
    }
    if (c.eq && (c.eq.low || c.eq.mid || c.eq.high)) { chain(new BiquadFilterNode(this.ctx, { type: 'lowshelf', frequency: 180, gain: c.eq.low })); chain(new BiquadFilterNode(this.ctx, { type: 'peaking', frequency: 1200, Q: 0.7, gain: c.eq.mid })); chain(new BiquadFilterNode(this.ctx, { type: 'highshelf', frequency: 5200, gain: c.eq.high })) }
    if (c.pan) chain(new StereoPannerNode(this.ctx, { pan: clamp(c.pan, -1, 1) }))
    chain(vol); vol.connect(this.master)
    // Volume : fixe s'il ne bouge pas, sinon une rampe toutes les 20 ms.
    const a = Math.max(span.from, this.t0), z = Math.min(span.to, this.until === Infinity ? span.to : this.until), g = (t: number) => gainAt(this.p, c, t, span, this.ducks)
    const still = typeof c.volume === 'number' && !c.fadeIn && !c.fadeOut && !span.inFade && !span.outFade && !(c.duck && this.ducks.length)
    if (still) vol.gain.setValueAtTime(g((a + z) / 2), 0)
    else { vol.gain.setValueAtTime(g(a), Math.max(0, this.when(a))); let last = g(a); for (let t = a + 0.02; t < z; t += 0.02) { const v = g(t); if (Math.abs(v - last) > 1e-4 || Math.abs(g(t + 0.02) - v) > 1e-4) { vol.gain.linearRampToValueAtTime(v, Math.max(0, this.when(t))); last = v } } }
    this.buses.set(c.id, b = { input, span, next: a, live: new Set(), busy: false })
    return b
  }
  private play(b: { input: GainNode; live: Set<AudioBufferSourceNode> }, buffer: AudioBuffer, t: number, offset: number, len: number, rate = 1) {
    let when = this.when(t)
    const now = this.ctx instanceof OfflineAudioContext ? 0 : this.ctx.currentTime
    if (when < now) { const late = now - when; when = now; offset += late * rate; len -= late * rate }
    if (len <= 0 || offset >= buffer.duration) return null
    const s = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate })
    s.connect(b.input); s.start(when, Math.max(0, offset), len)
    b.live.add(s); s.onended = () => { b.live.delete(s); s.disconnect() }
    return s
  }
  /** Programme les sons jusqu'à l'instant `to` du projet. */
  async feed(to: number) {
    const jobs: Promise<void>[] = []
    for (const c of audible(this.p)) {
      const s = spanOf(this.p, c)
      if (s.to <= this.t0 || s.from >= to || s.from >= this.until) continue
      const b = this.bus(c)
      if (!b.busy && b.next < Math.min(to, s.to)) { b.busy = true; jobs.push(this.fill(c, b, Math.min(to, this.until)).catch(() => { b.next = to }).finally(() => { b.busy = false })) }
    }
    await Promise.all(jobs)
  }
  private async fill(c: Clip, b: NonNullable<ReturnType<Mixer['bus']>>, to: number) {
    const offline = this.ctx instanceof OfflineAudioContext, len = this.p.assets.find(a => a.id === c.asset)?.duration ?? 0
    if (needsProcessing(c)) {
      const buf = offline ? await processed(c) : processedNow(c) ?? await processed(c)
      if (this.dead || !buf) return
      const t = Math.max(b.next, c.start), z = Math.min(b.span.to, c.start + c.dur)
      this.play(b, buf, t, t - c.start, z - t)
      b.next = b.span.to
      return
    }
    if (c.ramp?.length) {
      // Vitesse variable : morceaux d'un dixième de seconde à vitesse constante, sans trou entre eux.
      const step = 0.1
      while (b.next < Math.min(to, c.start + c.dur) && !this.dead) {
        const t = Math.max(b.next, c.start), z = Math.min(c.start + c.dur, t + step), a = c.in + sourceAdvance(c, t - c.start), e = c.in + sourceAdvance(c, z - c.start)
        const k = Math.floor(a / CHUNK), buf = await chunk(c.asset!, k), rate = (e - a) / (z - t)
        if (this.dead) return
        this.play(b, buf, t, a - k * CHUNK, Math.min(e, (k + 1) * CHUNK) - a, rate)
        if (e > (k + 1) * CHUNK) { const n = await chunk(c.asset!, k + 1); this.play(b, n, t + ((k + 1) * CHUNK - a) / rate, 0, e - (k + 1) * CHUNK, rate) }
        b.next = z
      }
      return
    }
    while (b.next < Math.min(to, b.span.to) && !this.dead) {
      const src = c.in + (b.next - c.start) * c.speed
      if (src >= len) { b.next = b.span.to; return }
      if (src < 0) { b.next = c.start - c.in / c.speed; continue }
      const k = Math.floor(src / CHUNK + 1e-9), buf = await chunk(c.asset!, k)
      if (this.dead) return
      const from = src - k * CHUNK, endSrc = Math.min((k + 1) * CHUNK, c.in + (b.span.to - c.start) * c.speed, len), n = endSrc - src
      this.play(b, buf, b.next, from, n, c.speed)
      b.next += n / c.speed
    }
  }
  stop() {
    this.dead = true
    for (const b of this.buses.values()) for (const s of b.live) { try { s.stop() } catch { /* déjà fini */ } s.disconnect() }
    this.master.disconnect(); this.limiter.disconnect(); this.buses.clear()
  }
}

/** Rend [a, b) du mixage final, à l'échantillon près. Un court pré-roulement stabilise les filtres. */
export async function renderMix(p: Project, a: number, b: number): Promise<AudioBuffer> {
  const pre = Math.min(a, 0.5), n = Math.round((b - a) * RATE), skip = Math.round(pre * RATE)
  const ctx = new OfflineAudioContext(2, skip + n, RATE), m = new Mixer(ctx, p, a - pre, 0, ctx.destination, b)
  await m.feed(b)
  const r = await ctx.startRendering(), out = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE })
  for (let c = 0; c < 2; c++) out.copyToChannel(r.getChannelData(c).subarray(skip, skip + n), c)
  return out
}
export const silent = (p: Project) => !audible(p).length || duration(p) === 0
