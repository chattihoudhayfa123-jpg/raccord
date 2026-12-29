/** Lecture : une horloge (celle du son), une image par rafraîchissement de l'écran. */
import { type Project, duration, snapFrame } from '../model.ts'
import { RATE } from './media.ts'
import { Mixer } from './audio.ts'
import { Scene } from './scene.ts'

export class Player {
  readonly scene: Scene
  playing = false
  time = 0
  /** Vitesse de lecture (touches J, K, L). Le son n'est joué qu'à la vitesse normale. */
  rate = 1
  loop: { a: number; b: number } | null = null
  private p: Project
  private ctx?: AudioContext
  private analyser?: AnalyserNode
  private out?: GainNode
  private mixer?: Mixer
  private base = 0
  private startT = 0
  private raf = 0
  private wantSeek: number | null = null
  private seeking = false
  private timer = 0
  onTime?: (t: number) => void
  onState?: (playing: boolean) => void
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, p: Project) { this.scene = new Scene(canvas); this.p = p; this.scene.p = p }
  setProject(p: Project) {
    const old = this.p
    this.p = p; this.scene.p = p
    const gone = old.clips.filter(c => { const n = p.clips.find(x => x.id === c.id); return !n || n.asset !== c.asset }).map(c => c.id)
    if (gone.length) this.scene.forget(gone)
    if (this.playing) { if (old.clips !== p.clips || old.tracks !== p.tracks) this.restartSoon() } else this.refresh()
  }
  private restart = 0
  private restartSoon() { clearTimeout(this.restart); this.restart = window.setTimeout(() => { if (this.playing) this.startAudio(this.time) }, 120) }
  resize(w: number, h: number) { this.scene.resize(w, h); if (!this.playing) this.refresh() }
  private audio() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' })
      this.out = new GainNode(this.ctx); this.analyser = new AnalyserNode(this.ctx, { fftSize: 1024 })
      this.out.connect(this.analyser).connect(this.ctx.destination)
    }
    return this.ctx
  }
  setVolume(v: number) { this.audio(); this.out!.gain.value = v }
  /** Niveau de sortie de 0 à 1, pour le vumètre. */
  level() { if (!this.analyser || !this.playing) return 0; const d = new Float32Array(this.analyser.fftSize); this.analyser.getFloatTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); return m }
  private startAudio(t: number) {
    this.mixer?.stop(); this.mixer = undefined
    const ctx = this.audio()
    this.base = ctx.currentTime + (this.rate === 1 ? 0.06 : 0); this.startT = t
    if (this.rate !== 1) return
    const m = this.mixer = new Mixer(ctx, this.p, t, this.base, this.out!)
    void m.feed(t + 2)
    clearInterval(this.timer)
    this.timer = window.setInterval(() => { if (this.playing && this.mixer === m) void m.feed(this.time + 2.5) }, 200)
  }
  private clock() { return this.startT + Math.max(0, this.ctx!.currentTime - this.base) * this.rate }
  async play(rate = 1) {
    const end = duration(this.p)
    if (!end) return
    if (rate > 0 && this.time >= end - 0.5 / this.p.fps) this.time = 0
    this.rate = rate
    const ctx = this.audio()
    // Certains navigateurs n'ouvrent le son qu'après un clic : on n'attend pas indéfiniment.
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 400))])
    this.playing = true
    this.startAudio(this.time)
    this.onState?.(true)
    cancelAnimationFrame(this.raf)
    this.raf = requestAnimationFrame(this.tick)
  }
  private tick = () => {
    if (!this.playing) return
    const end = duration(this.p)
    let t = this.clock()
    if (this.loop && t >= this.loop.b) { t = this.loop.a; this.time = t; this.startAudio(t) }
    if (t >= end || t < 0) { this.time = Math.max(0, Math.min(end, t)); this.pause(); return }
    this.time = t
    const f = Math.floor(t * this.p.fps + 1e-6) / this.p.fps
    this.scene.live(f); this.scene.draw(f)
    this.onTime?.(t)
    this.raf = requestAnimationFrame(this.tick)
  }
  pause() {
    if (!this.playing) return
    this.playing = false
    cancelAnimationFrame(this.raf); clearInterval(this.timer); clearTimeout(this.restart)
    this.mixer?.stop(); this.mixer = undefined
    this.time = snapFrame(this.time, this.p.fps)
    this.onState?.(false); this.onTime?.(this.time)
    this.refresh()
  }
  toggle() { return this.playing && this.rate === 1 ? (this.pause(), Promise.resolve()) : this.play(1) }
  seek(t: number) {
    t = Math.max(0, Math.min(t, duration(this.p)))
    this.time = t
    this.onTime?.(t)
    if (this.playing) this.startAudio(t)
    else this.refresh()
  }
  /** Redessine l'image exacte ; les demandes en rafale sont regroupées. */
  refresh() { this.wantSeek = this.time; if (!this.seeking) void this.drain() }
  private async drain() {
    this.seeking = true
    try {
      while (this.wantSeek !== null && !this.playing) {
        const end = duration(this.p), t = Math.min(this.wantSeek, Math.max(0, end - 0.5 / this.p.fps))
        this.wantSeek = null
        await this.scene.prepare(t)
        if (!this.playing) this.scene.draw(t)
      }
    } finally { this.seeking = false; this.scene.prune(8000) }
  }
  /** Attend que l'image affichée soit à jour (tests, capture). */
  async settled() { while (this.seeking || this.wantSeek !== null) await new Promise(r => setTimeout(r, 10)) }
  destroy() { this.pause(); void this.ctx?.close(); this.scene.destroy() }
}
