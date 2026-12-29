/** Vignettes vivantes : chaque effet est rendu par le vrai moteur, sur les images du projet. */
import { useEffect, useRef } from 'react'
import { type Asset, type Clip, type Project, end, isVisual, makeClip, newProject, uid } from '../model.ts'
import { Scene } from '../engine/scene.ts'
import { library, poster } from '../engine/media.ts'
import { loadFontsOf } from '../engine/fonts.ts'
import type { Effect, Filter, Transition } from '../engine/fx/index.ts'
import { get, time } from '../store.ts'

const W = 320, H = 200
let scene: Scene | null = null, canvas: OffscreenCanvas | null = null, chain: Promise<unknown> = Promise.resolve()
const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Deux petits paysages dessinés ici, quand le projet n'a pas encore d'image. */
function sample(night: boolean) {
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d')!, sky = g.createLinearGradient(0, 0, 0, H * 0.7)
  for (const [i, s] of (night ? ['#1d3350', '#48658a', '#c99a86'] : ['#5d93b8', '#b9d0d4', '#f0d2a4']).entries()) sky.addColorStop(i / 2, s)
  g.fillStyle = sky; g.fillRect(0, 0, W, H)
  g.fillStyle = night ? '#f3e6d3' : '#fff3d6'; g.beginPath(); g.arc(night ? 70 : 226, night ? 50 : 78, night ? 14 : 22, 0, 7); g.fill()
  const hill = (y: number, a: number, f: number, o: number, s: string) => { g.fillStyle = s; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 4) g.lineTo(x, y + Math.sin(x * f + o) * a + Math.sin(x * f * 2.7 + o * 3) * a * 0.35); g.lineTo(W, H); g.fill() }
  hill(108, 18, 0.018, night ? 4 : 1, night ? '#4c5f7d' : '#8aa6a3'); hill(130, 14, 0.026, night ? 1 : 3, night ? '#2f4159' : '#5c7f6d'); hill(158, 8, 0.02, night ? 2 : 5, night ? '#1b2a3b' : '#3f5b41')
  const x = night ? 222 : 104 // une personne de dos, pour juger la peau et les vêtements
  g.fillStyle = night ? '#a8453a' : '#d9a441'; g.beginPath(); g.roundRect(x - 17, 118, 34, 60, 14); g.fill()
  g.fillStyle = '#c98f6b'; g.beginPath(); g.arc(x, 104, 12, 0, 7); g.fill(); g.fillStyle = '#4a3024'; g.beginPath(); g.arc(x, 100, 13, Math.PI, 0); g.fill()
  return c.transferToImageBitmap()
}
const own: { key: string; ids: string[]; job: Promise<string[]> | null } = { key: '-', ids: [], job: null }
function pictures(): Promise<string[]> {
  const p = get().project, t = time(), vis = (p?.clips ?? []).filter(c => c.asset && isVisual(c)).sort((a, b) => a.start - b.start), i = Math.max(0, vis.findIndex(c => t < end(c))), a = vis[i]?.asset, b = vis.slice(i + 1).find(c => c.asset !== a)?.asset, key = `${a ?? ''}|${b ?? ''}`
  if (own.key === key && own.job) return own.job
  const old = own.ids
  own.key = key
  return (own.job = (async () => {
  const bmp = async (id: string | undefined, night: boolean) => { const x: Asset | undefined = p?.assets.find(x => x.id === id); return (x && (await poster(x).catch(() => null))) || sample(night) }
  const ids = await Promise.all([bmp(a, false), bmp(b, true)].map(async q => { const id = 'apercu-' + uid(); library.set(id, { id, file: new Blob(), bitmap: await q, chunks: new Map() }); return id }))
  own.ids = ids
  setTimeout(() => { for (const id of old) library.delete(id) }, 4000)
  return ids
  })())
}
export interface Shot { p: Project; at: number; from: number; to: number }
export type Maker = ((img: string[]) => Shot) & { alone?: boolean }
const still = (id: string, o: Partial<Clip> = {}) => makeClip('image', { id: 'ap' + id, track: 'main', asset: id, fit: 'cover', dur: 4, ...o })
const mini = (clips: Clip[], o: Partial<Project> = {}) => newProject({ w: W, h: H, clips, ...o })
export const filterShot = (f: Filter): Maker => ([a]) => ({ p: mini([still(a, { filter: { id: f.id, amount: 1 } })]), at: 1, from: 1, to: 1 })
export const effectShot = (e: Effect): Maker => ([a]) => ({ p: mini([still(a, { fx: [{ uid: 'x', id: e.id, amount: 1, params: {} }] })]), at: 1.3, from: 0, to: 4 })
export const transShot = (t: Transition): Maker => ([a, b]) => ({ p: mini([still(a, { dur: 1.2 }), still(b, { start: 1.2, dur: 1.4, trans: { id: t.id, dur: 0.9 } })]), at: 1.2, from: 0.55, to: 1.85 })
/** Clips de texte et de formes sur fond neutre. */
export const clipsShot = (make: (p: Project) => Clip[], at?: number): Maker => Object.assign(() => {
  const p = mini([], { bg: { type: 'color', color: '#262626', blur: 0 } }), cs = make(p).map((c, i) => ({ ...c, track: 'v' + i })), dur = Math.max(...cs.map(end))
  return { p: { ...p, tracks: [...cs.map((_, i) => ({ id: 'v' + i, type: 'visual' as const })).reverse(), ...p.tracks], clips: cs }, at: at ?? dur / 2, from: 0, to: dur }
}, { alone: true })

/** Vignettes déjà calculées, pour rouvrir un panneau sans attendre. */
const done = new Map<string, ImageBitmap>()
const breathe = () => new Promise<void>(r => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))))
function render(shot: Shot, t: number, out: HTMLCanvasElement, alive: () => boolean, keep?: string) {
  chain = chain.then(async () => {
    if (!alive()) return
    // Une vignette par image affichée : l'interface reste fluide pendant que les effets se compilent.
    await breathe()
    if (!alive()) return
    if (!scene) { canvas = new OffscreenCanvas(W, H); scene = new Scene(canvas); scene.resize(W, H) }
    if (shot.p.clips.some(c => c.text)) await loadFontsOf(shot.p)
    scene.p = shot.p
    await scene.prepare(t)
    if (keep) await scene.gl.warm(() => scene!.draw(t))
    scene.draw(t)
    out.getContext('2d')!.drawImage(canvas!, 0, 0, out.width, out.height)
    scene.forget(shot.p.clips.map(c => c.id))
    if (keep) { if (done.size > 400) { for (const b of done.values()) b.close(); done.clear() } done.set(keep, await createImageBitmap(out)) }
  }).catch(e => console.warn('aperçu', e))
  return chain
}
/** Image fixe, puis mouvement au survol. */
export function Preview({ make, id }: { make: Maker; id: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!, host = el.closest('button') ?? el
    let on = true, shot: Shot | null = null, raf = 0
    const io = new IntersectionObserver(async ([e]) => { if (!e.isIntersecting) return; io.disconnect(); const pics = make.alone ? [] : await pictures(); shot = make(pics); if (!on) return; const key = `${make.alone ? '' : own.key}|${id}`, hit = done.get(key); if (hit) el.getContext('2d')!.drawImage(hit, 0, 0); else void render(shot, shot.at, el, () => on, key) }, { rootMargin: '120px' })
    io.observe(el)
    const enter = () => {
      if (!shot || shot.to <= shot.from || reduce) return
      const s = shot, t0 = performance.now()
      let busy = false
      const loop = () => { raf = requestAnimationFrame(loop); if (busy) return; busy = true; void render(s, s.from + (((performance.now() - t0) / 1000) % (s.to - s.from)), el, () => on && !!raf).then(() => { busy = false }) }
      cancelAnimationFrame(raf); loop()
    }
    const out = () => { cancelAnimationFrame(raf); raf = 0; if (shot) void render(shot, shot.at, el, () => on) }
    host.addEventListener('pointerenter', enter); host.addEventListener('pointerleave', out); host.addEventListener('focus', enter); host.addEventListener('blur', out)
    return () => { on = false; cancelAnimationFrame(raf); io.disconnect(); host.removeEventListener('pointerenter', enter); host.removeEventListener('pointerleave', out); host.removeEventListener('focus', enter); host.removeEventListener('blur', out) }
  }, [id])
  return <canvas ref={ref} width={W * 0.75} height={H * 0.75} aria-hidden="true" />
}
