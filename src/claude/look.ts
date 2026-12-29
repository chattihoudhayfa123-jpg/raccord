/** Planche d'images pour Claude : le montage tel qu'il sera exporté, ou un fichier de la bibliothèque. */
import { type Project, duration, makeClip, newProject } from '../model.ts'
import { Scene } from '../engine/scene.ts'
import { loadFontsOf } from '../engine/fonts.ts'

const stamp = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`
export async function sheet(p: Project, o: { asset?: string; times?: number[]; from?: number; to?: number; count?: number }): Promise<{ data: string; times: number[] }> {
  let q = p
  if (o.asset) {
    const a = p.assets.find(x => x.id === o.asset)
    if (!a) throw new Error(`No media "${o.asset}".`)
    if (a.kind === 'audio') throw new Error('This media is sound only.')
    q = newProject({ w: a.width || 1280, h: a.height || 720, fps: a.fps || 30 }); q.assets = [a]
    q.clips = [makeClip(a.kind, { id: 'look-' + a.id, asset: a.id, track: 'main', dur: a.kind === 'image' ? 5 : a.duration })]
  }
  const len = duration(q)
  if (!len) throw new Error('The timeline is empty.')
  const from = Math.max(0, Math.min(o.from ?? 0, len)), to = Math.max(from, Math.min(o.to ?? len, len)), n = Math.min(12, Math.max(1, Math.round(o.count ?? 8)))
  const still = o.asset && p.assets.find(x => x.id === o.asset)!.kind === 'image'
  const times = (o.times?.length ? o.times.slice(0, 12) : still ? [0] : Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 0.5)) / n)).map(t => Math.min(Math.max(0, t), Math.max(0, len - 0.5 / q.fps)))
  const wide = q.w >= q.h, cols = Math.min(times.length, wide ? (times.length <= 2 ? times.length : times.length <= 4 ? 2 : 3) : times.length <= 5 ? times.length : 6), rows = Math.ceil(times.length / cols)
  const k = Math.min(1540 / cols / q.w, 1540 / rows / (q.h * 1.06), 1), w = Math.max(2, Math.round((q.w * k) / 2) * 2), h = Math.max(2, Math.round((q.h * k) / 2) * 2), bar = 22
  const out = new OffscreenCanvas(cols * (w + 6) - 6, rows * (h + bar + 6) - 6), g = out.getContext('2d')!, cv = new OffscreenCanvas(w, h), s = new Scene(cv)
  g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, out.width, out.height); g.font = '600 15px sans-serif'; g.textBaseline = 'middle'
  try {
    await loadFontsOf(q); s.p = q; s.resize(w, h)
    // Dans l'ordre du temps, pour ne pas faire reculer le lecteur ; rangées ensuite à leur place.
    for (const i of times.map((_, i) => i).sort((a, b) => times[a] - times[b])) {
      await s.prepare(times[i]); s.draw(times[i])
      const x = (i % cols) * (w + 6), y = Math.floor(i / cols) * (h + bar + 6)
      g.drawImage(cv, x, y + bar); g.fillStyle = '#ffffff'; g.fillText(`${stamp(times[i])}  (${times[i].toFixed(2)} s)`, x + 4, y + bar / 2 + 1)
    }
  } finally { s.destroy() }
  const b = new Uint8Array(await (await out.convertToBlob({ type: 'image/jpeg', quality: 0.82 })).arrayBuffer())
  let bin = ''
  for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode(...b.subarray(i, i + 8192))
  return { data: btoa(bin), times }
}
