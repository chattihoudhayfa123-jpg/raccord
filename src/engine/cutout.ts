/** Détourage de personne sans fond vert : façade du fil de vision (cutout.worker.ts). */
import { L } from '../i18n.ts'
import type { Answer, Ask, Face } from './cutout.worker.ts'

/** Détourage de personne : masque de 0 (fond) à 255 (sujet), dans l'orientation de l'image reçue. */
export interface Matte { data: Uint8Array; w: number; h: number }
export interface CutoutState { phase: 'idle' | 'loading' | 'ready' | 'error'; message?: string }

type Reply = { data?: Uint8Array<ArrayBuffer>; w?: number; h?: number; faces?: Face[] }
type Body<T> = T extends { id: number } ? Omit<T, 'id'> : never
export class VisionError extends Error {}

/** Un fil de vision et son modèle, chargés à la première demande. */
export class VisionLink {
  private worker?: Worker
  private jobs = new Map<number, { ok: (r: Reply) => void; no: (e: Error) => void }>()
  private n = 0
  private opening?: Promise<void>
  private failedAt = 0
  constructor(readonly task: 'segment' | 'faces', private onState?: (s: CutoutState) => void) {}
  ready(): Promise<void> {
    // Après un échec, on ne réessaie pas à chaque image.
    if (this.opening && !(this.failedAt && performance.now() - this.failedAt > 8000)) return this.opening
    this.failedAt = 0
    this.onState?.({ phase: 'loading', message: L('Chargement du détourage…', 'Loading background removal…') })
    this.opening = (async () => {
      try {
        if (typeof WebAssembly === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new VisionError(L('Cet appareil ne permet pas l’analyse d’image. Mettez le navigateur à jour.', 'This device cannot analyse pictures. Update the browser.'))
        this.worker = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' })
        this.worker.onmessage = (e: MessageEvent<Answer>) => {
          const m = e.data
          if ('tick' in m) return
          const j = this.jobs.get(m.id)
          this.jobs.delete(m.id)
          if (m.error !== undefined) j?.no(new Error(m.error)); else j?.ok(m)
        }
        this.worker.onerror = e => { e.preventDefault(); this.drop(new Error(e.message || 'worker')) }
        await this.send({ cmd: 'init', base: new URL(`${import.meta.env.BASE_URL}models/`, document.baseURI).href, task: this.task })
        this.onState?.({ phase: 'ready' })
      } catch (e) {
        this.drop(e instanceof Error ? e : new Error(String(e)))
        this.failedAt = performance.now()
        const err = e instanceof VisionError ? e : new VisionError(!navigator.onLine
          ? L('L’analyse d’image n’est pas encore sur cet appareil. Connectez-vous une fois à Internet pour la charger.', 'Picture analysis is not on this device yet. Connect to the Internet once to load it.')
          : L('L’analyse d’image n’a pas pu démarrer. Rechargez Raccord ; si cela persiste, fermez d’autres applications pour libérer de la mémoire.', 'Picture analysis could not start. Reload Raccord; if it persists, close other apps to free memory.'), { cause: e })
        this.onState?.({ phase: 'error', message: err.message })
        throw err
      }
    })()
    // Sans écouteur, un échec serait signalé comme non géré.
    this.opening.catch(() => {})
    return this.opening
  }
  private send(body: Body<Ask>, move: Transferable[] = []): Promise<Reply> {
    if (!this.worker) return Promise.reject(new Error('closed'))
    const id = ++this.n, w = this.worker
    return new Promise((ok, no) => { this.jobs.set(id, { ok, no }); w.postMessage({ ...body, id } as Ask, move) })
  }
  async ask(body: Body<Ask>, move: Transferable[] = []): Promise<Reply> {
    try { await this.ready() } catch (e) { for (const m of move) if ('close' in m) (m as ImageBitmap).close(); throw e }
    return this.send(body, move)
  }
  tell(m: Extract<Ask, { cmd: 'forget' }>) { this.worker?.postMessage(m) }
  private drop(e: Error) {
    this.worker?.terminate(); this.worker = undefined
    for (const j of this.jobs.values()) j.no(e)
    this.jobs.clear()
  }
  /** Libère le modèle et sa mémoire (environ 60 Mo). Il sera rechargé à la prochaine demande. */
  close() { this.drop(new DOMException('closed', 'AbortError')); this.opening = undefined; this.failedAt = 0 }
}

export let cutoutState: CutoutState = { phase: 'idle' }
const listeners = new Set<(s: CutoutState) => void>()
const setState = (s: CutoutState) => { cutoutState = s; for (const l of listeners) l(s) }
/** Suit le chargement du modèle. Appelle aussitôt avec l'état courant ; renvoie de quoi se désabonner. */
export function onCutoutState(cb: (s: CutoutState) => void): () => void { listeners.add(cb); cb(cutoutState); return () => { listeners.delete(cb) } }

const link = new VisionLink('segment', setState)
/** Charge le modèle (à appeler quand on active le détourage, pour ne pas attendre à la première image). */
export const ready = () => link.ready()
/**
 * Masque du sujet pour une image. `key` identifie la suite d'images (un clip), `t` l'instant dans la source : le lissage
 * suit cette suite et repart de zéro si t recule ou saute. Mêmes images dans le même ordre, même résultat.
 * `rot` : rotation horaire à appliquer à l'image pour la voir droite (le modèle attend des gens debout).
 * `fine` : masque plus détaillé, pour l'export ; un peu plus lent.
 */
export async function segment(src: TexImageSource, key: string, t: number, rot = 0, fine = false): Promise<Matte | null> {
  const w = 'displayWidth' in src ? src.displayWidth : src.width, h = 'displayHeight' in src ? src.displayHeight : src.height
  if (!w || !h) return null
  let frame: VideoFrame | ImageBitmap
  if (typeof VideoFrame !== 'undefined' && src instanceof VideoFrame) frame = src.clone()
  else { const k = Math.min(1, 1280 / Math.max(w, h)); frame = await createImageBitmap(src as ImageBitmapSource, k < 1 ? { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k), resizeQuality: 'medium' } : {}) }
  const r = await link.ask({ cmd: 'segment', frame, key, t, rot, fine }, [frame])
  return r.data ? { data: r.data, w: r.w!, h: r.h! } : null
}
/** Oublie le lissage d'un clip (source remplacée), ou de tous. */
export const forgetCutout = (key?: string) => link.tell({ cmd: 'forget', key })
/** Décharge le modèle : utile quand plus aucun clip n'est détouré. */
export function unloadCutout() { link.close(); setState({ phase: 'idle' }) }
