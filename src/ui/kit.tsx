import { type ComponentProps, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, X } from 'lucide-react'
import { clamp } from '../model.ts'
import { endLive } from '../store.ts'
import { L, lang } from '../i18n.ts'

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')
export const Logo = ({ size = 24 }: { size?: number }) => <svg width={size * 1.5} height={size} viewBox="0 0 36 24" aria-hidden="true"><path d="M1 2h20L11 22H1z" fill="currentColor" /><path d="M26 2h9v20H16z" fill="var(--accent)" /></svg>

type BtnProps = ComponentProps<'button'> & { kind?: 'primary' | 'plain' | 'quiet' | 'danger'; icon?: ReactNode; active?: boolean; label?: string }
export function Btn({ kind = 'plain', icon, active, label, children, className, ...p }: BtnProps) {
  return <button type="button" title={label} aria-label={label} aria-pressed={active} {...p} className={cx('btn', kind, !children && 'square', active && 'on', className)}>{icon}{children && <span>{children}</span>}</button>
}
export function Switch({ on, set, children }: { on: boolean; set: (v: boolean) => void; children?: ReactNode }) {
  return <label className="switch"><span>{children}</span><input type="checkbox" role="switch" checked={on} onChange={e => set(e.target.checked)} /><i /></label>
}
/** Champ numérique : flèches, molette du clavier, et « , » ou « . » acceptés. */
export function Num({ value, set, min = -1e9, max = 1e9, step = 1, digits = 0, unit = '', label, done }: { value: number; set: (v: number) => void; min?: number; max?: number; step?: number; digits?: number; unit?: string; label: string; done?: () => void }) {
  const show = () => value.toLocaleString(lang, { maximumFractionDigits: digits, useGrouping: false }), [txt, setTxt] = useState<string | null>(null)
  const apply = (s: string) => { const v = parseFloat(s.replace(',', '.').replace(/[^\d.-]/g, '')); if (Number.isFinite(v)) set(clamp(v, min, max)); (done ?? endLive)() }
  return <input className="num" inputMode="decimal" aria-label={label} value={txt ?? show() + unit} onFocus={e => { setTxt(show()); requestAnimationFrame(() => e.target.select()) }} onChange={e => setTxt(e.target.value)}
    onBlur={() => { if (txt !== null && txt !== show()) apply(txt); setTxt(null) }}
    onKeyDown={e => {
      if (e.key === 'Enter') e.currentTarget.blur()
      if (e.key === 'Escape') { setTxt(null); e.currentTarget.blur() }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = clamp(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1), min, max); set(v); setTxt(v.toLocaleString(lang, { maximumFractionDigits: digits, useGrouping: false })) }
      e.stopPropagation()
    }} />
}
export interface SliderProps { label: string; value: number; set: (v: number) => void; min: number; max: number; step?: number; def?: number; digits?: number; unit?: string; after?: ReactNode; done?: () => void; hideNum?: boolean }
/** Réglage continu. Double-clic sur le nom : retour à la valeur par défaut. */
export function Slider({ label, value, set, min, max, step = 1, def, digits = 0, unit, after, done = endLive, hideNum }: SliderProps) {
  const id = useId(), k = (v: number) => (clamp(v, min, max) - min) / (max - min), zero = min < 0 && max > 0 ? k(0) : 0, a = Math.min(zero, k(value)), b = Math.max(zero, k(value))
  return <div className="row slider">
    <label htmlFor={id} onDoubleClick={() => { if (def !== undefined) { set(def); done() } }} title={def !== undefined ? L('Double-clic : valeur par défaut', 'Double-click: default value') : undefined}>{label}</label>
    <input id={id} type="range" min={min} max={max} step={step} value={clamp(value, min, max)} style={{ '--a': `${a * 100}%`, '--b': `${b * 100}%` } as React.CSSProperties}
      onChange={e => { let v = +e.target.value; if (def !== undefined && Math.abs(v - def) < (max - min) * 0.012) v = def; set(v) }} onPointerUp={done} onKeyUp={done} onBlur={done} />
    {!hideNum && <Num label={label} value={value} set={set} min={min} max={max} step={step} digits={digits} unit={unit} done={done} />}
    {after}
  </div>
}
export function Seg<T extends string>({ value, set, options, label }: { value: T; set: (v: T) => void; options: { v: T; label: string; icon?: ReactNode }[]; label: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(o => <button key={o.v} type="button" role="radio" aria-checked={o.v === value} title={o.label} className={cx(o.v === value && 'on')} onClick={() => set(o.v)}>{o.icon ?? o.label}</button>)}</div>
}
export function Select<T extends string | number>({ value, set, options, label }: { value: T; set: (v: T) => void; options: { v: T; label: string }[]; label: string }) {
  return <span className="select"><select aria-label={label} value={String(value)} onChange={e => { const o = options.find(o => String(o.v) === e.target.value); if (o) set(o.v) }}>{options.map(o => <option key={String(o.v)} value={String(o.v)}>{o.label}</option>)}</select><ChevronDown size={14} /></span>
}
export const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="row"><span className="lab">{label}</span>{children}</div>
export function Color({ value, set, label }: { value: string; set: (v: string) => void; label: string }) {
  const [txt, setTxt] = useState<string | null>(null)
  return <span className="color"><input type="color" aria-label={label} value={value.slice(0, 7)} onChange={e => set(e.target.value)} onBlur={endLive} /><input aria-label={`${label} (hex)`} className="num hex" value={txt ?? value.toUpperCase()} onChange={e => { setTxt(e.target.value); const m = /^#?([0-9a-f]{6})$/i.exec(e.target.value.trim()); if (m) set('#' + m[1].toLowerCase()) }} onBlur={() => { setTxt(null); endLive() }} onKeyDown={e => e.stopPropagation()} /></span>
}
/** Section repliable du panneau de réglages. */
export function Section({ title, children, on, toggle, open: open0 = true, reset }: { title: string; children?: ReactNode; on?: boolean; toggle?: (v: boolean) => void; open?: boolean; reset?: () => void }) {
  const [open, setOpen] = useState(open0), shown = toggle ? on : open
  return <section className={cx('section', shown && 'open')}>
    <header>{toggle ? <Switch on={!!on} set={toggle}>{title}</Switch> : <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>{title}<ChevronDown size={14} /></button>}{reset && shown && <button type="button" className="link" onClick={reset}>{L('Réinitialiser', 'Reset')}</button>}</header>
    {shown && children && <div className="body">{children}</div>}
  </section>
}
export function Modal({ title, close, children, foot, wide }: { title: string; close: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => { const d = ref.current!; d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} className={cx('modal', wide && 'wide')} aria-label={title} onCancel={e => { e.preventDefault(); close() }} onPointerDown={e => { if (e.target === ref.current) close() }} onKeyDown={e => e.stopPropagation()}>
    <div className="modal-in"><header><h2>{title}</h2><Btn kind="quiet" label={L('Fermer', 'Close')} icon={<X size={18} />} onClick={close} /></header><div className="modal-body">{children}</div>{foot && <footer>{foot}</footer>}</div>
  </dialog>
}
export interface Item { label: string; run?: () => void; key?: string; danger?: boolean; off?: boolean; on?: boolean; sep?: boolean }
export function Menu({ x, y, items, close }: { x: number; y: number; items: Item[]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ x, y })
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); setPos({ x: Math.max(8, Math.min(x, innerWidth - r.width - 8)), y: Math.max(8, Math.min(y, innerHeight - r.height - 8)) }); ref.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus() }, [x, y])
  useEffect(() => { const f = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close() }; addEventListener('pointerdown', f, true); addEventListener('blur', close); return () => { removeEventListener('pointerdown', f, true); removeEventListener('blur', close) } }, [close])
  const go = (d: number) => { const b = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')], i = b.indexOf(document.activeElement as HTMLElement); b[(i + d + b.length) % b.length]?.focus() }
  return createPortal(<div ref={ref} className="menu" role="menu" style={{ left: pos.x, top: pos.y }} onKeyDown={e => { if (e.key === 'Escape') close(); if (e.key === 'ArrowDown') { e.preventDefault(); go(1) } if (e.key === 'ArrowUp') { e.preventDefault(); go(-1) } e.stopPropagation() }}>
    {items.map((i, k) => (i.sep ? <hr key={k} /> : <button key={k} type="button" role="menuitem" disabled={i.off} className={cx(i.danger && 'danger')} onClick={() => { close(); i.run?.() }}><span>{i.label}</span>{i.on && <Check size={14} />}{i.key && <kbd>{i.key}</kbd>}</button>))}
  </div>, document.body)
}
/** Bouton qui ouvre un menu sous lui. */
export function MenuBtn({ items, ...p }: Omit<BtnProps, 'onClick'> & { items: () => Item[] }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  return <><Btn {...p} aria-haspopup="menu" aria-expanded={!!at} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setAt(at ? null : { x: r.left, y: r.bottom + 4 }) }} />{at && <Menu {...at} items={items()} close={() => setAt(null)} />}</>
}
export const Empty = ({ icon, children }: { icon?: ReactNode; children: ReactNode }) => <div className="empty">{icon}<p>{children}</p></div>
/** Dessine une ImageBitmap dans un canvas. */
export function Bitmap({ img, className }: { img: ImageBitmap | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { const c = ref.current; if (!c || !img) return; c.width = Math.min(480, img.width); c.height = Math.round((c.width * img.height) / img.width); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height) }, [img])
  return <canvas ref={ref} className={className} />
}
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const K = (s: string) => (isMac ? s.replace('Ctrl', '⌘').replace('Maj', '⇧').replace('Alt', '⌥').replaceAll('+', '') : lang === 'fr' ? s : s.replace('Maj', 'Shift').replace('Suppr', 'Del').replace('Espace', 'Space'))
