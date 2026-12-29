import { type RefObject, useEffect, useState, useSyncExternalStore } from 'react'
export function useSize<T extends HTMLElement>(ref: RefObject<T | null>) {
  const [s, set] = useState({ w: 0, h: 0 })
  useEffect(() => { const el = ref.current; if (!el) return; const o = new ResizeObserver(() => set({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect() }, [ref])
  return s
}
export function useMedia(q: string) { return useSyncExternalStore(f => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => matchMedia(q).matches) }
export const useMobile = () => useMedia('(max-width: 820px), (max-height: 520px) and (max-width: 960px) and (orientation: landscape)')
/** Suit un pointeur jusqu'à ce qu'il soit relâché, même hors de l'élément. */
export function track(e: { pointerId: number }, move: (e: PointerEvent) => void, up: (e: PointerEvent, cancelled: boolean) => void) {
  const id = e.pointerId, m = (x: PointerEvent) => { if (x.pointerId === id) move(x) }
  const off = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', c); removeEventListener('keydown', k, true) }
  const u = (x: PointerEvent) => { if (x.pointerId === id) { off(); up(x, false) } }, c = (x: PointerEvent) => { if (x.pointerId === id) { off(); up(x, true) } }
  const k = (x: KeyboardEvent) => { if (x.key === 'Escape') { x.stopPropagation(); off(); up(new PointerEvent('pointerup'), true) } }
  addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', c); addEventListener('keydown', k, true)
  return off
}
