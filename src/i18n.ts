export type Lang = 'fr' | 'en'
const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('raccord.lang') : null
export let lang: Lang = stored === 'fr' || stored === 'en' ? stored : typeof navigator !== 'undefined' && !navigator.language?.startsWith('fr') ? 'en' : 'fr'
/** Texte dans la langue active : L('Couper', 'Split'). */
export const L = (fr: string, en: string) => (lang === 'fr' ? fr : en)
export function setLang(l: Lang) {
  lang = l
  localStorage.setItem('raccord.lang', l)
  document.documentElement.lang = l
}
export const plural = (n: number, one: string, many: string) => `${n} ${n < 2 ? one : many}`
export function fmtSize(b: number) {
  const u = lang === 'fr' ? ['o', 'Ko', 'Mo', 'Go'] : ['B', 'KB', 'MB', 'GB']
  let i = 0
  while (b >= 1000 && i < 3) { b /= 1000; i++ }
  return `${b.toLocaleString(lang, { maximumFractionDigits: b < 10 && i ? 1 : 0 })} ${u[i]}`
}
/** 01:02:03:04 (h:min:s:images), sans les heures quand elles valent zéro. */
export function timecode(t: number, fps: number) {
  const f = Math.max(0, Math.round(t * fps)), r = Math.round(fps)
  const s = Math.floor(f / r), p = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  return `${h ? p(h) + ':' : ''}${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(f % r)}`
}
export function fmtDur(t: number) {
  const s = Math.max(0, Math.round(t)), p = (n: number) => String(n).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`
}
