import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Copy, Eye, EyeOff, Flag, Lock, LockOpen, Magnet, Maximize2, Minus, MousePointer2, Plus, Redo2, Scissors, Snowflake, SquareSplitHorizontal, Trash2, Undo2, Volume2, VolumeX, Volume1 } from 'lucide-react'
import { ANIMATED, type Asset, type Clip, type Project, type Track, clamp, duration, end, isKeyed, isVisual, sourceTime } from '../model.ts'
import * as E from '../edit.ts'
import { PEAKS, peaksOf, thumb } from '../engine/media.ts'
import { addAsset, cancelLive, cmd, editLive, edit, endLive, get, importFiles, onTick, redo, seek, select, set, setSettings, time, undo, useProject, useStore } from '../store.ts'
import { L, timecode } from '../i18n.ts'
import { Btn, K, Menu, cx, type Item } from './kit.tsx'
import { track as follow, useMobile, useSize } from './hooks.ts'
import { droppedFiles } from '../files.ts'

const RULER = 24, TOP = 12
const MINP = 1.5, MAXP = 480
const heightOf = (t: Track, p: Project) => (t.main ? 64 : t.type === 'audio' ? 44 : p.clips.some(c => c.track === t.id && (c.kind === 'video' || c.kind === 'image')) ? 48 : 30)
interface Rowz { t: Track; y: number; h: number }
const rowsOf = (p: Project): Rowz[] => { let y = RULER + TOP; return p.tracks.map(t => { const h = heightOf(t, p), r = { t, y, h }; y += h + 4; return r }) }
/** Le rendu demandé depuis l'extérieur (bouton « tout voir », ajout d'un média). */
export let fitTimeline = () => {}

export function Timeline() {
  const p = useProject(), sel = useStore(s => s.sel), pps = useStore(s => s.pps), blade = useStore(s => s.blade), stamp = useStore(s => s.stamp), cut = useStore(s => s.cut), settings = useStore(s => s.settings)
  const past = useStore(s => s.past.length), future = useStore(s => s.future.length)
  const box = useRef<HTMLDivElement>(null), size = useSize(box), mobile = useMobile(), head = mobile ? 44 : 116
  const [view, setView] = useState({ x: 0, w: 1200 }), [snapAt, setSnapAt] = useState<number | null>(null), [target, setTarget] = useState<string | null>(null), [marquee, setMarquee] = useState<null | { x: number; y: number; w: number; h: number }>(null)
  const [drag, setDrag] = useState<string[]>([]), [menu, setMenu] = useState<{ x: number; y: number; items: Item[] } | null>(null)
  const rows = useMemo(() => rowsOf(p), [p]), total = duration(p), last = rows.at(-1)!, inner = { w: head + Math.max(total * pps + size.w * 0.5, size.w - head), h: last.y + last.h + 48 }
  const dragging = useRef(false)

  // --- Zoom et défilement ---
  const anchor = useRef<{ t: number; px: number } | null>(null)
  const zoomTo = useCallback((k: number, px?: number) => {
    const b = box.current!, old = get().pps
    k = clamp(k, MINP, MAXP)
    const vis = time() * old + head - b.scrollLeft, at = px ?? (vis > head && vis < b.clientWidth ? vis : b.clientWidth / 2)
    anchor.current = { t: (b.scrollLeft + at - head) / old, px: at }
    set({ pps: k })
  }, [head])
  useLayoutEffect(() => { const a = anchor.current; if (a) { box.current!.scrollLeft = a.t * pps + head - a.px; anchor.current = null } }, [pps, head])
  fitTimeline = () => { const d = duration(get().project!); if (d && box.current) { set({ pps: clamp((box.current.clientWidth - head - 48) / d, MINP, MAXP) }); box.current.scrollLeft = 0 } }
  useEffect(() => {
    const b = box.current!
    let pinch: { d: number; k: number } | null = null
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(get().pps * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)), e.clientX - b.getBoundingClientRect().left) }
      else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && b.scrollHeight <= b.clientHeight + 2) { e.preventDefault(); b.scrollLeft += e.deltaY }
    }
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
    const ts = (e: TouchEvent) => { if (e.touches.length === 2) pinch = { d: dist(e), k: get().pps } }
    const tm = (e: TouchEvent) => { if (dragging.current && e.cancelable) e.preventDefault(); if (pinch && e.touches.length === 2) { if (e.cancelable) e.preventDefault(); zoomTo(pinch.k * dist(e) / pinch.d, (e.touches[0].clientX + e.touches[1].clientX) / 2 - b.getBoundingClientRect().left) } }
    const te = () => { pinch = null }
    b.addEventListener('wheel', wheel, { passive: false }); b.addEventListener('touchstart', ts, { passive: true }); b.addEventListener('touchmove', tm, { passive: false }); b.addEventListener('touchend', te)
    return () => { b.removeEventListener('wheel', wheel); b.removeEventListener('touchstart', ts); b.removeEventListener('touchmove', tm); b.removeEventListener('touchend', te) }
  }, [zoomTo])
  useEffect(() => { const b = box.current!; let raf = 0; const f = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setView({ x: b.scrollLeft, w: b.clientWidth })) }; f(); b.addEventListener('scroll', f, { passive: true }); return () => { b.removeEventListener('scroll', f); cancelAnimationFrame(raf) } }, [size.w, pps])

  // --- Tête de lecture, sans passer par React ---
  const ph = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const f = (t: number) => {
      const b = box.current, el = ph.current
      if (!b || !el) return
      const x = head + t * get().pps
      if (get().playing && !dragging.current && (x > b.scrollLeft + b.clientWidth - 48 || x < b.scrollLeft + head)) b.scrollLeft = x - head - 48
      el.style.transform = `translateX(${x}px)`; el.style.opacity = x < b.scrollLeft + head - 1 ? '0' : '1'
    }
    f(time())
    return onTick(f)
  }, [pps, head, view.x])

  const tAt = (clientX: number) => { const b = box.current!; return (clientX - b.getBoundingClientRect().left + b.scrollLeft - head) / get().pps }
  const yAt = (clientY: number) => { const b = box.current!; return clientY - b.getBoundingClientRect().top + b.scrollTop }
  /** Fait défiler quand on tire près d'un bord. */
  const edgeScroll = (x: number) => { const b = box.current!, r = b.getBoundingClientRect(); if (x > r.right - 32) b.scrollLeft += 14; else if (x < r.left + head + 24) b.scrollLeft -= 14 }
  const scrub = (e: React.PointerEvent) => {
    if (e.button) return
    e.preventDefault(); seek(tAt(e.clientX))
    follow(e, m => { edgeScroll(m.clientX); seek(tAt(m.clientX)) }, () => {})
  }

  // --- Déplacer et rogner ---
  const dragged = useRef(0)
  const grab = (e: React.PointerEvent, c: Clip, mode: 'move' | 'l' | 'r') => {
    if (e.button || get().blade) return
    e.stopPropagation()
    const locked = p.tracks.find(t => t.id === c.track)?.locked, touch = e.pointerType === 'touch', multi = e.shiftKey || e.ctrlKey || e.metaKey, was = get().sel.includes(c.id)
    if (!touch || mode !== 'move') { e.preventDefault(); if (!was || multi) select([c.id], multi) }
    const x0 = e.clientX, y0 = e.clientY, t0 = tAt(x0), base = rowsOf(get().project!), row0 = base.find(r => r.t.id === c.track)!
    let moved = false, ready = !touch || mode !== 'move', timer = 0
    if (!ready) timer = window.setTimeout(() => { ready = true; dragging.current = true; navigator.vibrate?.(12); if (!get().sel.includes(c.id)) select([c.id]); setDrag([c.id]) }, 260)
    const off = follow(e, m => {
      if (!ready) { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 8) { clearTimeout(timer); off() } return }
      if (locked || (!moved && Math.abs(m.clientX - x0) < 3 && Math.abs(m.clientY - y0) < 5)) return
      moved = true; dragging.current = true
      edgeScroll(m.clientX)
      const { settings: st, sel: ids, project } = get(), k = get().pps, tol = 8 / k, d = tAt(m.clientX) - t0, pts = E.snapPoints(project!, ids.includes(c.id) ? ids : [c.id], time())
      const free = m.altKey || !st.snap
      if (mode === 'move') {
        const own = ids.includes(c.id) ? get().project!.clips.filter(x => ids.includes(x.id)) : [c], starts = [c.start + d, c.start + d + c.dur], s = free ? null : E.snap(pts.filter(x => !own.some(o => Math.abs(o.start - x) < 1e-6 && o.id !== c.id)), starts, tol)
        const y = yAt(m.clientY), r = base.find(r => y >= r.y - 2 && y < r.y + r.h + 2), to = Math.abs(m.clientY - y0) < 10 ? undefined : r ? r.t.id : y < base[0].y ? 'new-top' : y > base.at(-1)!.y + base.at(-1)!.h ? 'new-audio' : undefined
        setSnapAt(s ? s.at : null); setTarget(r && r !== row0 ? r.t.id : null); setDrag(own.map(o => o.id))
        editLive(L('Déplacer', 'Move'), q => E.move(q, own.map(o => o.id), c.id, c.start + d + (s?.d ?? 0), to, { magnet: st.magnet }))
      } else {
        const at = (mode === 'l' ? c.start : end(c)) + d, s = free ? null : E.snap(pts, [at], tol)
        setSnapAt(s ? s.at : null)
        editLive(L('Rogner', 'Trim'), q => E.trim(q, c.id, mode, at + (s?.d ?? 0), st.magnet))
      }
    }, (_u, cancelled) => {
      clearTimeout(timer); dragging.current = false; if (moved) dragged.current = performance.now(); setSnapAt(null); setTarget(null); setDrag([])
      if (cancelled && !touch) cancelLive(); else endLive()
      if (!moved && mode === 'move' && !cancelled) { if (touch) select([c.id]); else if (was && !multi) select([c.id]) }
    })

  }
  /** Fond de la timeline : clic pour se placer, glisser pour sélectionner. */
  const background = (e: React.PointerEvent) => {
    if (e.button || (e.target as HTMLElement).closest('button, .clip, .head')) return
    const x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === 'touch', add = e.shiftKey
    let on = false
    follow(e, m => {
      if (touch) return
      if (!on && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return
      on = true; edgeScroll(m.clientX)
      const a = [tAt(x0), tAt(m.clientX)].sort((x, y) => x - y), b = [yAt(y0), yAt(m.clientY)].sort((x, y) => x - y)
      setMarquee({ x: head + a[0] * pps, y: b[0], w: (a[1] - a[0]) * pps, h: b[1] - b[0] })
      const ids = p.clips.filter(c => { const r = rows.find(r => r.t.id === c.track)!; return !r.t.locked && c.start < a[1] && end(c) > a[0] && r.y < b[1] && r.y + r.h > b[0] }).map(c => c.id)
      set({ sel: E.withGroup(p, ids), cut: null })
    }, (_, cancelled) => { setMarquee(null); if (!on && !cancelled) { if (!add) set({ sel: [], cut: null }); seek(tAt(x0)) } })
  }
  const clickClip = (e: React.MouseEvent, c: Clip) => { if (get().blade) { const t = tAt(e.clientX); edit(L('Couper', 'Split'), q => E.split(q, t, E.withGroup(q, [c.id]))) } }
  const context = (e: React.MouseEvent, c?: Clip) => {
    e.preventDefault()
    if (c && !sel.includes(c.id)) select([c.id])
    const v = c?.kind === 'video', items: Item[] = c ? [
      { label: L('Couper ici', 'Split here'), key: 'S', run: cmd.split }, { label: L('Dupliquer', 'Duplicate'), key: K('Ctrl+D'), run: cmd.duplicate }, { label: L('Copier', 'Copy'), key: K('Ctrl+C'), run: cmd.copy }, { label: L('Coller les réglages', 'Paste attributes'), key: K('Ctrl+Alt+V'), run: cmd.pasteLook, off: !get().clipboard.length }, { label: '', sep: true },
      ...(v ? [{ label: L('Arrêt sur image', 'Freeze frame'), key: 'F', run: cmd.freeze }, { label: L('Séparer le son', 'Detach audio'), run: cmd.detach, off: c.muted || !p.assets.find(a => a.id === c.asset)?.hasAudio }] : []),
      ...(v || c.kind === 'audio' ? [{ label: L('Lire à l’envers', 'Reverse'), run: cmd.reverse, on: !!c.reverse }, { label: L('Couper les silences', 'Remove silences'), run: () => set({ dialog: { type: 'silences', clip: c.id } }) }] : []),
      { label: c.off ? L('Réactiver', 'Enable') : L('Désactiver', 'Disable'), key: 'V', run: cmd.toggleOff }, ...(sel.length > 1 ? [{ label: L('Grouper', 'Group'), key: K('Ctrl+G'), run: cmd.group }] : []), ...(c.group ? [{ label: L('Dégrouper', 'Ungroup'), run: cmd.ungroup }] : []),
      { label: '', sep: true }, { label: L('Supprimer', 'Delete'), key: 'Suppr', danger: true, run: () => cmd.remove() }, { label: L('Supprimer et refermer', 'Ripple delete'), key: K('Maj+Suppr'), danger: true, run: () => cmd.remove(true) },
    ] : [{ label: L('Coller', 'Paste'), key: K('Ctrl+V'), run: () => { seek(tAt(e.clientX)); cmd.paste() }, off: !get().clipboard.length }, { label: L('Tout sélectionner', 'Select all'), key: K('Ctrl+A'), run: cmd.selectAll }, { label: L('Poser un repère', 'Add marker'), key: 'M', run: () => { seek(tAt(e.clientX)); cmd.marker() } }, { label: L('Tout voir', 'Zoom to fit'), key: K('Maj+Z'), run: fitTimeline }]
    setMenu({ x: e.clientX, y: e.clientY, items })
  }
  // --- Dépôt depuis la bibliothèque ou l'ordinateur ---
  const over = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.some(t => t === 'Files' || t === 'text/raccord')) return
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; edgeScroll(e.clientX)
    const y = yAt(e.clientY); setTarget(rows.find(r => y >= r.y && y < r.y + r.h)?.t.id ?? null)
    const t = tAt(e.clientX), s = E.snap(E.snapPoints(p, [], time()), [t], 10 / pps); setSnapAt(Math.max(0, t + (s?.d ?? 0)))
  }
  const drop = async (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation()
    const t = snapAt ?? tAt(e.clientX), tr = p.tracks.find(x => x.id === target), data = e.dataTransfer.getData('text/raccord')
    setSnapAt(null); setTarget(null)
    if (data) { const d = JSON.parse(data) as { asset?: string }; if (d.asset) addAsset(d.asset, t, tr && !tr.main ? { track: tr.id, insert: false } : { insert: !!tr?.main || !p.clips.length }); return }
    await importFiles(await droppedFiles(e.dataTransfer), { place: true, at: t, track: tr && !tr.main ? tr.id : undefined })
  }

  const from = (view.x - 400) / pps, to = (view.x + view.w + 400) / pps
  const cuts = useMemo(() => p.clips.filter(isVisual).map(b => ({ b, a: E.neighbour(p, b) })).filter(x => x.a), [p])
  const has = sel.length > 0
  return <div className={cx('time', blade && 'blade', matchMedia('(pointer: coarse)').matches && 'touch')} style={{ '--head': `${head}px` } as React.CSSProperties}>
    <div className="tools" role="toolbar" aria-label={L('Outils de montage', 'Editing tools')}>
      <Btn kind="quiet" label={`${L('Annuler', 'Undo')} (${K('Ctrl+Z')})`} disabled={!past} icon={<Undo2 size={18} />} onClick={undo} />
      <Btn kind="quiet" label={`${L('Rétablir', 'Redo')} (${K('Ctrl+Maj+Z')})`} disabled={!future} icon={<Redo2 size={18} />} onClick={redo} />
      <i className="sep" />
      <Btn kind="quiet" className="hide-m" active={!blade} label={`${L('Sélection', 'Select')} (A)`} icon={<MousePointer2 size={18} />} onClick={() => set({ blade: false })} />
      <Btn kind="quiet" className="hide-m" active={blade} label={`${L('Lame', 'Blade')} (B)`} icon={<Scissors size={18} />} onClick={() => set({ blade: !blade })} />
      <Btn kind="quiet" label={`${L('Couper à la tête de lecture', 'Split at playhead')} (S)`} icon={<SquareSplitHorizontal size={18} />} onClick={cmd.split} />
      <Btn kind="quiet" disabled={!has} label={`${L('Supprimer', 'Delete')} (${K('Suppr')})`} icon={<Trash2 size={18} />} onClick={() => cmd.remove()} />
      <Btn kind="quiet" disabled={!has} label={`${L('Dupliquer', 'Duplicate')} (${K('Ctrl+D')})`} icon={<Copy size={18} />} onClick={cmd.duplicate} />
      <Btn kind="quiet" className="hide-m" label={`${L('Arrêt sur image', 'Freeze frame')} (F)`} icon={<Snowflake size={18} />} onClick={cmd.freeze} />
      <Btn kind="quiet" className="hide-m" label={`${L('Repère', 'Marker')} (M)`} icon={<Flag size={18} />} onClick={cmd.marker} />
      <span className="gap" />
      <Btn kind="quiet" active={settings.magnet} label={L('Aimant : les plans de la piste principale restent collés', 'Magnet: main track clips stay together')} icon={<Magnet size={18} />} onClick={() => setSettings({ magnet: !settings.magnet })} />
      <i className="sep" />
      <Btn kind="quiet" className="hide-m" label={L('Dézoomer', 'Zoom out')} icon={<Minus size={18} />} onClick={() => zoomTo(pps / 1.4)} />
      <input className="hide-m" type="range" aria-label={L('Zoom de la timeline', 'Timeline zoom')} min={0} max={1} step={0.001} value={Math.log(pps / MINP) / Math.log(MAXP / MINP)} style={{ '--a': '0%', '--b': `${(Math.log(pps / MINP) / Math.log(MAXP / MINP)) * 100}%` } as React.CSSProperties} onChange={e => zoomTo(MINP * (MAXP / MINP) ** +e.target.value)} />
      <Btn kind="quiet" className="hide-m" label={L('Zoomer', 'Zoom in')} icon={<Plus size={18} />} onClick={() => zoomTo(pps * 1.4)} />
      <Btn kind="quiet" label={`${L('Tout voir', 'Zoom to fit')} (${K('Maj+Z')})`} icon={<Maximize2 size={18} />} onClick={fitTimeline} />
    </div>
    <div className="tl" ref={box} onPointerDown={background} onDragOver={over} onDragLeave={() => { setSnapAt(null); setTarget(null) }} onDrop={e => void drop(e)} onContextMenu={e => { if (!(e.target as HTMLElement).closest('.clip')) context(e) }}>
      <div className="inner" style={{ width: inner.w, height: inner.h }}>
        <div className="corner" />
        <div className="ruler" onPointerDown={scrub}><Ruler view={view} pps={pps} head={head} fps={p.fps} /></div>
        {rows.map(r => <div key={r.t.id} className={cx('lane', r.t.main && 'main', target === r.t.id && 'target')} style={{ top: r.y, height: r.h }}><Head t={r.t} p={p} mobile={mobile} /></div>)}
        {p.clips.map(c => { const r = rows.find(r => r.t.id === c.track); return r && end(c) > from && c.start < to ? <ClipView key={c.id} c={c} a={p.assets.find(a => a.id === c.asset)} fps={p.fps} x={head + c.start * pps} y={r.y} h={r.h} pps={pps} l={Math.max(0, Math.floor((view.x - 300 - c.start * pps) / 256) * 256)} w={Math.ceil((view.w + 900) / 256) * 256} sel={sel.includes(c.id)} drag={drag.includes(c.id)} locked={!!r.t.locked} stamp={stamp} grab={grab} click={clickClip} context={context} /> : null })}
        {cuts.map(({ b }) => { const r = rows.find(r => r.t.id === b.track), d = b.trans?.dur ?? 0; return r && b.start > from && b.start < to && (d || pps > 6) ? <button key={'x' + b.id} type="button" className={cx('cutmark', !!d && 'has', cut === b.id && 'on')} aria-label={L('Transition à ce raccord', 'Transition at this cut')} title={L('Transition', 'Transition')} style={{ left: head + (b.start - d / 2) * pps, top: r.y + (d ? r.h * 0.3 : (r.h - 22) / 2), height: d ? r.h * 0.4 : 22, width: d ? Math.max(14, d * pps) : undefined }} onPointerDown={e => { if (d || get().blade) return; const x = tAt(e.clientX), left = x < b.start ? p.clips.find(c => c.track === b.track && Math.abs(end(c) - b.start) < 1e-3) : null; grab(e, left ?? b, left ? 'r' : 'l') }} onClick={() => { if (performance.now() - dragged.current > 80) set({ cut: b.id, sel: [], panel: 'transitions', sheet: true }) }}><i /></button> : null })}
        {p.markers.map(m => <button key={m.id} type="button" className="marker" aria-label={L('Repère', 'Marker')} title={m.name || timecode(m.t, p.fps)} style={{ left: head + m.t * pps, background: m.color }} onClick={() => seek(m.t)} />)}
        {snapAt !== null && <i className="snapline" style={{ left: head + snapAt * pps }} />}
        {marquee && <i className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        <div className="playhead" ref={ph} />
      </div>
    </div>
    {menu && <Menu {...menu} close={() => setMenu(null)} />}
  </div>
}

function Head({ t, p, mobile }: { t: Track; p: Project; mobile: boolean }) {
  const up = (label: string, k: 'hidden' | 'muted' | 'locked') => edit(label, q => { const x = q.tracks.find(x => x.id === t.id)!; if (x[k]) delete x[k]; else x[k] = true })
  const vis = p.tracks.filter(x => x.type === t.type), i = t.type === 'visual' ? vis.length - 1 - vis.indexOf(t) : vis.indexOf(t) + 1
  const name = t.name ?? (t.caption ? L('Sous-titres', 'Captions') : t.main ? L('Vidéo', 'Video') : t.type === 'audio' ? `${L('Son', 'Audio')} ${i}` : `${L('Calque', 'Layer')} ${i}`), sound = t.type === 'audio' || p.clips.some(c => c.track === t.id && c.kind === 'video')
  return <div className="head" onPointerDown={e => e.stopPropagation()}>
    {!mobile && <span className="nm" title={name}>{name}</span>}
    {!mobile && <Btn kind="quiet" active={!!t.locked} label={t.locked ? L('Déverrouiller', 'Unlock') : L('Verrouiller', 'Lock')} icon={t.locked ? <Lock size={14} /> : <LockOpen size={14} />} onClick={() => up(L('Verrouiller la piste', 'Lock track'), 'locked')} />}
    {t.type === 'visual' && (!mobile || !sound) && <Btn kind="quiet" active={!!t.hidden} label={t.hidden ? L('Afficher', 'Show') : L('Masquer', 'Hide')} icon={t.hidden ? <EyeOff size={14} /> : <Eye size={14} />} onClick={() => up(L('Masquer la piste', 'Hide track'), 'hidden')} />}
    {sound && <Btn kind="quiet" active={!!t.muted} label={t.muted ? L('Remettre le son', 'Unmute') : L('Couper le son', 'Mute')} icon={t.muted ? <VolumeX size={14} /> : <Volume2 size={14} />} onClick={() => up(L('Couper le son', 'Mute track'), 'muted')} />}
  </div>
}

function Ruler({ view, pps, head, fps }: { view: { x: number; w: number }; pps: number; head: number; fps: number }) {
  const ref = useRef<HTMLCanvasElement>(null), theme = useStore(s => s.settings.theme)
  useEffect(() => {
    const c = ref.current!, w = view.w - head, d = devicePixelRatio, g = c.getContext('2d')!, css = getComputedStyle(c)
    c.width = w * d; c.height = RULER * d; c.style.width = w + 'px'
    g.scale(d, d); g.font = '400 10px "IBM Plex Mono"'
    const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600], big = steps.find(s => s * pps >= 84) ?? 3600, i = steps.indexOf(big), small = steps.slice(0, i).find(s => s * pps >= 7 && Math.abs(big / s - Math.round(big / s)) < 1e-6) ?? big
    const t1 = css.getPropertyValue('--t3'), t2 = css.getPropertyValue('--line2')
    for (let n = Math.floor(view.x / pps / small); n * small * pps - view.x < w; n++) {
      if (n < 0) continue
      const t = n * small, x = Math.round(t * pps - view.x) + 0.5, main = Math.abs(t / big - Math.round(t / big)) < 1e-6
      g.strokeStyle = t2; g.beginPath(); g.moveTo(x, main ? 12 : 19); g.lineTo(x, RULER); g.stroke()
      if (main) { g.fillStyle = t1; g.fillText(big < 1 ? timecode(t, fps) : timecode(t, fps).replace(/:\d\d$/, ''), x + 4, 14) }
    }
  }, [view, pps, head, fps, theme])
  return <canvas ref={ref} />
}

interface ClipProps { c: Clip; a?: Asset; fps: number; x: number; y: number; h: number; pps: number; l: number; w: number; sel: boolean; drag: boolean; locked: boolean; stamp: number; grab: (e: React.PointerEvent, c: Clip, m: 'move' | 'l' | 'r') => void; click: (e: React.MouseEvent, c: Clip) => void; context: (e: React.MouseEvent, c: Clip) => void }
const ClipView = memo(function ClipView({ c, a, fps, x, y, h, pps, l, w, sel, drag, locked, stamp, grab, click, context }: ClipProps) {
  const width = Math.max(3, c.dur * pps - 1), keys = sel ? [...new Set(ANIMATED.flatMap(k => { const v = c[k]; return isKeyed(v) ? v.map(q => Math.round(q.t * 1000) / 1000) : [] }))] : []
  const label = c.kind === 'text' ? c.text!.text.replaceAll('\n', ' ') || L('Texte', 'Text') : c.name
  return <div className={cx('clip', c.kind, sel && 'sel', drag && 'drag', c.off && 'off', locked && 'locked')} data-clip={c.id} style={{ left: x, top: y + 2, width, height: h - 4 }} role="button" tabIndex={-1} aria-label={`${label}, ${c.dur.toFixed(1)} s`} aria-pressed={sel}
    onPointerDown={e => grab(e, c, 'move')} onClick={e => click(e, c)} onContextMenu={e => context(e, c)} onDoubleClick={() => { seek(clamp(time(), c.start, end(c) - 1 / fps)); set({ sheet: true }) }}>
    {a && <Strip c={c} a={a} fps={fps} pps={pps} h={h - 4} l={l} w={Math.min(w, width - l)} stamp={stamp} />}
    {!!c.fadeIn && <i className="fade in" style={{ width: c.fadeIn * pps }} />}{!!c.fadeOut && <i className="fade out" style={{ width: c.fadeOut * pps }} />}
    {width > 28 && <span className="cap">{c.freeze ? <span className="tag">{L('figé', 'freeze')}</span> : c.ramp ? <span className="tag">{L('rampe', 'ramp')}</span> : c.speed !== 1 && <span className="tag">×{+c.speed.toFixed(2)}</span>}{c.reverse && <span className="tag">{L('inversé', 'reversed')}</span>}{c.muted && c.kind === 'video' && <VolumeX size={12} />}{c.kind === 'audio' && <Volume1 size={12} />}{label}</span>}
    {keys.map(k => <i key={k} className="kf" style={{ left: k * pps }} />)}
    {!locked && width > 14 && <><i className="edge l" onPointerDown={e => grab(e, c, 'l')} /><i className="edge r" onPointerDown={e => grab(e, c, 'r')} /></>}
  </div>
})
/** Vignettes et forme d'onde, dessinées seulement sur la partie visible. */
function Strip({ c, a, fps, pps, h, l, w, stamp }: { c: Clip; a: Asset; fps: number; pps: number; h: number; l: number; w: number; stamp: number }) {
  const ref = useRef<HTMLCanvasElement>(null), [n, again] = useState(0), theme = useStore(s => s.settings.theme)
  useEffect(() => {
    const cv = ref.current
    if (!cv || w <= 0) return
    const d = Math.min(2, devicePixelRatio), g = cv.getContext('2d')!, css = getComputedStyle(cv), bar = (a.kind === 'video' && a.hasAudio && !c.muted && !c.freeze) ? 16 : 0, ih = c.kind === 'audio' ? 0 : h - bar
    cv.width = Math.max(1, Math.round(w * d)); cv.height = Math.round(h * d); g.scale(d, d)
    let pend = 0
    if (ih) {
      const tw = Math.max(24, (ih * a.width) / Math.max(1, a.height)), first = Math.floor(l / tw)
      for (let i = first; i * tw < l + w; i++) {
        const t = a.kind === 'image' ? 0 : sourceTime(c, clamp(((i + 0.5) * tw) / pps, 0, c.dur), fps), img = thumb(a, t, () => { cancelAnimationFrame(pend); pend = requestAnimationFrame(() => again(x => x + 1)) })
        if (img) g.drawImage(img, i * tw - l, 0, tw + 0.5, ih)
      }
    }
    if (c.kind === 'audio' || bar) {
      const pk = peaksOf(a.id), hh = c.kind === 'audio' ? h : bar, top = h - hh, vol = typeof c.volume === 'number' ? Math.min(1.4, c.volume) : 1
      if (bar) { g.fillStyle = css.getPropertyValue('--a'); g.fillRect(0, top, w, hh) }
      g.fillStyle = css.getPropertyValue('--a2')
      if (pk) for (let px = 0; px < w; px += 2) {
        const s0 = sourceTime(c, clamp((l + px) / pps, 0, c.dur), 1e6), s1 = sourceTime(c, clamp((l + px + 2) / pps, 0, c.dur), 1e6), i0 = Math.floor(Math.min(s0, s1) * PEAKS), i1 = Math.max(i0 + 1, Math.min(i0 + 400, Math.ceil(Math.max(s0, s1) * PEAKS)))
        let m = 0
        for (let i = i0; i < i1; i++) if (pk.data[i] > m) m = pk.data[i]
        const v = Math.min(1, (m / 255) * vol) * (hh - 4)
        if (c.kind === 'audio') g.fillRect(px, top + (hh - v) / 2, 1.4, Math.max(1, v)); else g.fillRect(px, h - v - 1, 1.4, Math.max(0.5, v))
      }
    }
    return () => cancelAnimationFrame(pend)
  }, [c, a, fps, pps, h, l, w, stamp, n, theme])
  return w > 0 ? <canvas ref={ref} style={{ left: l, width: w, height: h }} /> : null
}
