import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, ChevronFirst, ChevronLast, Columns2, Frame, Import, Maximize, Pause, Play, Repeat, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react'
import { type Clip, clamp, duration, end, isVisual, setAnim, val } from '../model.ts'
import { boxOf, shownAt, type Box } from '../engine/layout.ts'
import { attach, editLive, endLive, get, importFiles, onTick, player, seek, select, set, setSettings, step, time, toast, useProject, useStore, cmd } from '../store.ts'
import { pickFiles, saveBlob, safeName } from '../files.ts'
import { L, timecode } from '../i18n.ts'
import { Btn, MenuBtn } from './kit.tsx'
import { track, useSize } from './hooks.ts'

/** Un canevas neuf par projet, et un autre si la carte graphique a perdu le sien. */
export function Viewer() { const id = useStore(s => s.project!.id), [gen, setGen] = useState(0); return <Screen key={id + gen} lost={() => setTimeout(() => setGen(n => n + 1), 400)} /> }
function Screen({ lost }: { lost: () => void }) {
  const p = useProject(), playing = useStore(s => s.playing), settings = useStore(s => s.settings), sel = useStore(s => s.sel), compare = useStore(s => s.compare), guides = useStore(s => s.guides), loop = useStore(s => s.loop)
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), size = useSize(stage), root = useRef<HTMLDivElement>(null)
  const k = Math.min((size.w - 32) / p.w, (size.h - 24) / p.h), w = Math.max(16, Math.round(p.w * k)), h = Math.max(16, Math.round(p.h * k)), empty = !p.clips.length
  useEffect(() => { const c = canvas.current!; let on = true; const f = (e: Event) => { e.preventDefault(); if (on) lost() }; c.addEventListener('webglcontextlost', f); try { const off = attach(c); return () => { on = false; off?.() } } catch (e) { console.error(e); toast(L('L’accélération graphique est coupée : activez WebGL dans le navigateur.', 'Graphics acceleration is off: enable WebGL in the browser.'), { kind: 'error' }) } }, [p.id])
  // L'aperçu se calcule à la taille utile, plafonnée par le réglage de qualité.
  useEffect(() => { if (!size.w) return; const cap = settings.previewHeight / Math.min(p.w, p.h), z = Math.min(cap, k * devicePixelRatio, 1); player?.resize(p.w * z, p.h * z) }, [size.w, size.h, p.w, p.h, p.id, settings.previewHeight, k])
  useEffect(() => { if (player) { player.scene.plain = compare; player.refresh() } }, [compare])
  useEffect(() => { if (player) player.loop = loop ? range() : null }, [loop, sel, p])
  const tc = useRef<HTMLElement>(null)
  useEffect(() => { const f = (t: number) => { if (tc.current) tc.current.textContent = timecode(t, p.fps) }; f(time()); return onTick(f) }, [p.fps])
  const shot = async () => { const { snapshot } = await import('../engine/export.ts'); await saveBlob(`${safeName(p.name)} ${timecode(time(), p.fps).replaceAll(':', '-')}.png`, await snapshot(p, time())); toast(L('Image enregistrée', 'Frame saved')) }
  return <div className="view" ref={root}>
    <div className="stage" ref={stage} onPointerDown={e => { if (e.target === stage.current) set({ sel: [] }) }}>
      <div className="frame" style={{ width: w, height: h, left: (size.w - w) / 2, top: (size.h - h) / 2, visibility: size.w ? 'visible' : 'hidden' }}>
        <canvas ref={canvas} aria-label={L('Aperçu du montage', 'Preview')} style={{ opacity: empty ? 0 : 1 }} />
        {!empty && !playing && <Overlay w={w} h={h} guides={guides} />}
      </div>
      {empty && <div className="drop"><h2>{L('Déposez vos vidéos, photos et musiques ici', 'Drop your videos, photos and music here')}</h2><Btn kind="primary" className="big" icon={<Import size={18} />} onClick={async () => { await importFiles(await pickFiles(), { place: true }) }}>{L('Choisir des fichiers', 'Choose files')}</Btn><p className="hint">{L('Vos fichiers restent sur cet appareil.', 'Your files stay on this device.')}</p></div>}
    </div>
    <div className="transport">
      <span className="tc"><b ref={tc}>00:00:00</b> / {timecode(duration(p), p.fps)}</span>
      <div className="mid">
        <Btn kind="quiet" className="hide-m" label={L('Début', 'Start')} icon={<ChevronFirst size={18} />} onClick={() => seek(0)} />
        <Btn kind="quiet" label={L('Image précédente', 'Previous frame')} icon={<StepBack size={18} />} onClick={() => step(-1)} />
        <Btn className="play" kind="quiet" label={playing ? L('Pause (Espace)', 'Pause (Space)') : L('Lecture (Espace)', 'Play (Space)')} icon={playing ? <Pause size={18} /> : <Play size={18} />} onClick={cmd.play} />
        <Btn kind="quiet" label={L('Image suivante', 'Next frame')} icon={<StepForward size={18} />} onClick={() => step(1)} />
        <Btn kind="quiet" className="hide-m" label={L('Fin', 'End')} icon={<ChevronLast size={18} />} onClick={() => seek(duration(p))} />
      </div>
      <div className="end">
        <Btn kind="quiet" className="hide-m" active={loop} label={L('Lire la sélection en boucle', 'Loop selection')} icon={<Repeat size={18} />} onClick={() => set({ loop: !loop })} />
        <Btn kind="quiet" className="hide-m" label={L('Avant / après (maintenir)', 'Before / after (hold)')} active={compare} icon={<Columns2 size={18} />} onPointerDown={() => set({ compare: true })} onPointerUp={() => set({ compare: false })} onPointerLeave={() => compare && set({ compare: false })} />
        <Btn kind="quiet" label={settings.volume ? L('Couper le son de l’aperçu', 'Mute preview') : L('Remettre le son', 'Unmute')} icon={settings.volume ? <Volume2 size={18} /> : <VolumeX size={18} />} onClick={() => setSettings({ volume: settings.volume ? 0 : 1 })} />
        <MenuBtn kind="quiet" label={L('Affichage', 'View')} icon={<Frame size={18} />} items={() => [
          { label: L('Zones de sécurité et tiers', 'Safe areas and thirds'), on: guides, run: () => set({ guides: !guides }) }, { label: '', sep: true },
          ...[1080, 720, 480, 360].map(v => ({ label: `${L('Aperçu', 'Preview')} ${v}p`, on: settings.previewHeight === v, run: () => setSettings({ previewHeight: v }) })), { label: '', sep: true },
          { label: L('Enregistrer cette image', 'Save this frame'), run: () => void shot() },
        ]} />
        <Btn kind="quiet" className="hide-m" label={L('Enregistrer cette image', 'Save this frame')} disabled={empty} icon={<Camera size={18} />} onClick={() => void shot()} />
        <Btn kind="quiet" label={L('Plein écran', 'Full screen')} icon={<Maximize size={18} />} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : root.current!.requestFullscreen?.())} />
      </div>
    </div>
  </div>
}
function range() { const s = get(), c = s.project!.clips.filter(c => s.sel.includes(c.id)); return c.length ? { a: Math.min(...c.map(x => x.start)), b: Math.max(...c.map(end)) } : { a: 0, b: duration(s.project!) } }

const CORNERS = [[-1, -1, 'nwse'], [1, -1, 'nesw'], [1, 1, 'nwse'], [-1, 1, 'nesw']] as const
/** Sélection, déplacement, échelle et rotation directement sur l'image. */
function Overlay({ w, h, guides }: { w: number; h: number; guides: boolean }) {
  const p = useProject(), sel = useStore(s => s.sel), svg = useRef<SVGSVGElement>(null), [, force] = useState(0), [snap, setSnap] = useState<{ x?: number; y?: number }>({})
  useEffect(() => onTick(() => force(n => n + 1)), [])
  useStore(s => s.stamp)
  const t = Math.min(time(), Math.max(0, duration(p) - 0.5 / p.fps)), shown = useMemo(() => shownAt(p, t).flatMap(s => (s.other ? [s, { clip: s.other.clip, local: s.other.local }] : [s])), [p, t])
  const box = (c: Clip, local: number): Box | null => { const s = player?.scene.sizeOf(c); if (!s) return null; const g = player!.scene.gl; const b = boxOf(c, local, g.w, g.h, s.w, s.h), k = w / g.w; return { cx: b.cx * k, cy: b.cy * k, w: b.w * k, h: b.h * k, rot: b.rot } }
  const list = shown.filter(s => s.clip.kind !== 'adjust').map(s => ({ ...s, b: box(s.clip, s.local) })).filter(s => s.b), cur = list.find(s => sel.includes(s.clip.id)), locked = (c: Clip) => !!p.tracks.find(x => x.id === c.track)?.locked
  const pt = (e: { clientX: number; clientY: number }) => { const r = svg.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) * w / r.width, y: (e.clientY - r.top) * h / r.height } }
  const inside = (b: Box, x: number, y: number) => { const a = (-b.rot * Math.PI) / 180, dx = x - b.cx, dy = y - b.cy, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= Math.max(12, b.w / 2) && Math.abs(v) <= Math.max(12, b.h / 2) }
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const down = (e: React.PointerEvent) => {
    if (e.button) return
    const q = pt(e)
    pointers.current.set(e.pointerId, q)
    if (pointers.current.size === 2 && cur && !locked(cur.clip)) return pinch(cur.clip, cur.local)
    const hit = (cur && inside(cur.b!, q.x, q.y) ? cur : undefined) ?? [...list].reverse().find(s => inside(s.b!, q.x, q.y))
    if (!hit) { set({ sel: [] }); track(e, () => {}, () => pointers.current.delete(e.pointerId)); return }
    if (!sel.includes(hit.clip.id)) select([hit.clip.id], e.shiftKey)
    const c = hit.clip, x0 = val(c.x, hit.local), y0 = val(c.y, hit.local), ids = get().sel
    let on = false
    track(e, m => {
      const n = pt(m)
      pointers.current.set(m.pointerId, n)
      if (pointers.current.size > 1 || locked(c) || (!on && Math.hypot(n.x - q.x, n.y - q.y) < 4)) return
      on = true
      let dx = (n.x - q.x) / w, dy = (n.y - q.y) / h
      if (m.shiftKey) { if (Math.abs(n.x - q.x) > Math.abs(n.y - q.y)) dy = 0; else dx = 0 }
      const g: { x?: number; y?: number } = {}, hw = hit.b!.w / 2 / w, hh = hit.b!.h / 2 / h, tol = 6
      if (!m.altKey) {
        for (const [at, off] of [[0, 0], [-0.5, -hw], [0.5, hw]] as const) if (g.x === undefined && Math.abs(x0 + dx + off - at) * w < tol) { dx = at - off - x0; g.x = (at + 0.5) * w }
        for (const [at, off] of [[0, 0], [-0.5, -hh], [0.5, hh]] as const) if (g.y === undefined && Math.abs(y0 + dy + off - at) * h < tol) { dy = at - off - y0; g.y = (at + 0.5) * h }
      }
      setSnap(g); shift(ids, t, dx, dy)
    }, () => { pointers.current.delete(e.pointerId); setSnap({}); endLive() })
  }
  /** Deux doigts : échelle et rotation. */
  const pinch = (c: Clip, local: number) => {
    const ids = [...pointers.current.keys()], [a, b] = [...pointers.current.values()], d0 = Math.hypot(b.x - a.x, b.y - a.y), a0 = Math.atan2(b.y - a.y, b.x - a.x), s0 = val(c.scale, local, 1), r0 = val(c.rot, local)
    const m = (e: PointerEvent) => { if (!ids.includes(e.pointerId)) return; pointers.current.set(e.pointerId, pt(e)); const [u, v] = ids.map(i => pointers.current.get(i)); if (!u || !v) return; let r = r0 + ((Math.atan2(v.y - u.y, v.x - u.x) - a0) * 180) / Math.PI; if (Math.abs(r - Math.round(r / 90) * 90) < 4) r = Math.round(r / 90) * 90; editLive(L('Transformer', 'Transform'), q => { const x = q.clips.find(x => x.id === c.id)!; x.scale = setAnim(x.scale, local, clamp(s0 * Math.hypot(v.x - u.x, v.y - u.y) / d0, 0.02, 20), q.fps); x.rot = setAnim(x.rot, local, r, q.fps) }) }
    const up = (e: PointerEvent) => { if (ids.includes(e.pointerId)) { removeEventListener('pointermove', m); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); pointers.current.delete(e.pointerId); endLive() } }
    addEventListener('pointermove', m); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }
  const scale = (e: React.PointerEvent, c: Clip, local: number, b: Box) => {
    e.stopPropagation()
    const q = pt(e), d0 = Math.hypot(q.x - b.cx, q.y - b.cy), s0 = val(c.scale, local, 1)
    track(e, m => { const n = pt(m); editLive(L('Échelle', 'Scale'), pr => { const x = pr.clips.find(x => x.id === c.id)!; let s = s0 * Math.hypot(n.x - b.cx, n.y - b.cy) / Math.max(4, d0); if (Math.abs(s - 1) < 0.015) s = 1; x.scale = setAnim(x.scale, local, clamp(s, 0.02, 20), pr.fps) }) }, () => endLive())
  }
  const rotate = (e: React.PointerEvent, c: Clip, local: number, b: Box) => {
    e.stopPropagation()
    track(e, m => { const n = pt(m); let r = (Math.atan2(n.y - b.cy, n.x - b.cx) * 180) / Math.PI - 90; const st = m.shiftKey ? 15 : 90, near = Math.round(r / st) * st; if (m.shiftKey || Math.abs(r - near) < 3) r = near; r = ((r + 540) % 360) - 180; editLive(L('Rotation', 'Rotation'), pr => { const x = pr.clips.find(x => x.id === c.id)!; x.rot = setAnim(x.rot, local, r, pr.fps) }) }, () => endLive())
  }
  return <svg className="over" ref={svg} viewBox={`0 0 ${w} ${h}`} onPointerDown={down} onDoubleClick={() => { if (cur?.clip.kind === 'text') { set({ tab: 'text', sheet: true }); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.insp textarea')?.select()) } }}>
    <rect className="hit" width={w} height={h} />
    {guides && <g className="safe"><rect x={w * 0.05} y={h * 0.05} width={w * 0.9} height={h * 0.9} /><rect x={w * 0.1} y={h * 0.1} width={w * 0.8} height={h * 0.8} />{[1, 2].map(i => <path key={i} opacity=".6" d={`M${(w * i) / 3} 0V${h}M0 ${(h * i) / 3}H${w}`} />)}</g>}
    {snap.x !== undefined && <path className="guide" d={`M${snap.x} 0V${h}`} />}{snap.y !== undefined && <path className="guide" d={`M0 ${snap.y}H${w}`} />}
    {list.filter(s => sel.includes(s.clip.id) && s !== cur).map(s => <rect key={s.clip.id} className="sel" opacity=".6" x={s.b!.cx - s.b!.w / 2} y={s.b!.cy - s.b!.h / 2} width={s.b!.w} height={s.b!.h} transform={`rotate(${s.b!.rot} ${s.b!.cx} ${s.b!.cy})`} />)}
    {cur && <g transform={`translate(${cur.b!.cx} ${cur.b!.cy}) rotate(${cur.b!.rot})`}>
      <rect className="sel" x={-cur.b!.w / 2} y={-cur.b!.h / 2} width={cur.b!.w} height={cur.b!.h} />
      {!locked(cur.clip) && CORNERS.map(([x, y, cu]) => <g key={cu + x} transform={`translate(${(x * cur.b!.w) / 2} ${(y * cur.b!.h) / 2})`} style={{ cursor: `${cu}-resize` }} onPointerDown={e => scale(e, cur.clip, cur.local, cur.b!)}><circle className="hit" r="18" /><circle className="h" r="5" /></g>)}
      {!locked(cur.clip) && <g transform={`translate(0 ${Math.min(cur.b!.h / 2 + 24, h - cur.b!.cy - 10 > cur.b!.h / 2 ? cur.b!.h / 2 + 24 : cur.b!.h / 2 - 24)})`} style={{ cursor: 'grab' }} onPointerDown={e => rotate(e, cur.clip, cur.local, cur.b!)}><circle className="hit" r="18" /><circle className="h" r="6" /><path d="M-2.5 -1a2.7 2.7 0 1 1 1 2.6" fill="none" stroke="var(--accent)" /></g>}
    </g>}
  </svg>
}
export function shift(ids: string[], t: number, dx: number, dy: number) {
  editLive(L('Déplacer dans l’image', 'Move in frame'), q => { for (const x of q.clips) if (ids.includes(x.id) && isVisual(x) && x.kind !== 'adjust') { const l = clamp(t - x.start, 0, x.dur); x.x = setAnim(x.x, l, val(x.x, l) + dx, q.fps); x.y = setAnim(x.y, l, val(x.y, l) + dy, q.fps) } })
}
