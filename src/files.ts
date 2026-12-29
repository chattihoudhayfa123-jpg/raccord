/** Ouvrir et enregistrer des fichiers, dans le navigateur comme dans les applications installées. */
import { addCustomFont } from './engine/fonts.ts'
import { kvGet, kvSet } from './storage.ts'
import type { Incoming } from './store.ts'
import { ACCEPT } from './engine/media.ts'

/** Pont fourni par l'application de bureau ou mobile. */
export interface Native { platform: string; save?(name: string, data: Blob): Promise<void>; share?(): Promise<void>; /** Dossier du dernier enregistrement. */ folder?(): string; onOpen?(cb: (f: File[]) => void): void }
interface Desktop { platform: string; onOpen(cb: (f: { name: string; url: string }) => void): void }
interface Saver { begin(o: { name: string; mime: string }): Promise<{ id: string; folder: string }>; write(o: { id: string; data: string }): Promise<void>; end(o: { id: string }): Promise<{ uri: string }>; share(o: { uri: string; mime: string }): Promise<void> }
const host = globalThis as { raccordDesktop?: Desktop; Capacitor?: { isNativePlatform(): boolean; registerPlugin?(n: string): unknown; Plugins?: Record<string, unknown> } }
const base64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b) })
const TYPES: Record<string, string> = { mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif', png: 'image/png', mp3: 'audio/mpeg', wav: 'audio/x-wav', srt: 'application/x-subrip', vtt: 'text/vtt', raccord: 'application/octet-stream' }
function mobile(): Native {
  const s = host.Capacitor!.Plugins!.Saver as Saver
  let last: { uri: string; mime: string; folder: string } | null = null
  return {
    platform: 'android', folder: () => last?.folder ?? '',
    share: async () => { if (last) await s.share(last) },
    // Par morceaux : le pont ne transporte que du texte, une longue vidéo d'un bloc saturerait la mémoire.
    async save(name, data) {
      const mime = TYPES[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream', { id, folder } = await s.begin({ name, mime }), STEP = 3 << 20
      for (let i = 0; i < data.size; i += STEP) await s.write({ id, data: await base64(data.slice(i, i + STEP)) })
      last = { ...(await s.end({ id })), mime, folder }
    },
  }
}
const desk = host.raccordDesktop
export const native: Native | undefined = desk ? { platform: desk.platform, onOpen: cb => desk.onOpen(async f => cb([new File([await (await fetch(f.url)).blob()], f.name)])) } : host.Capacitor?.isNativePlatform() && host.Capacitor.Plugins?.Saver ? mobile() : undefined
type Picker = Window & { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]>; showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> }

export async function pickFiles(o: { accept?: string; multiple?: boolean } = {}): Promise<Incoming[]> {
  const w = window as Picker
  if (w.showOpenFilePicker && !o.accept) {
    try { return await Promise.all((await w.showOpenFilePicker({ multiple: o.multiple !== false })).map(async handle => ({ handle, file: await handle.getFile() }))) } catch (e) { if ((e as DOMException).name === 'AbortError') return [] }
  }
  return new Promise(ok => {
    const i = document.createElement('input')
    i.type = 'file'; i.multiple = o.multiple !== false; i.accept = o.accept ?? ACCEPT
    i.onchange = () => ok([...(i.files ?? [])].map(file => ({ file }))); i.oncancel = () => ok([])
    i.click()
  })
}
export async function droppedFiles(d: DataTransfer): Promise<Incoming[]> {
  const items = [...d.items].filter(i => i.kind === 'file'), jobs = items.map(async i => {
    const file = i.getAsFile(), g = (i as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle?.()
    const h = await g?.catch(() => null)
    if (h?.kind === 'directory') { const out: Incoming[] = []; for await (const e of (h as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) if (e.kind === 'file' && !e.name.startsWith('.')) out.push({ handle: e as FileSystemFileHandle, file: await (e as FileSystemFileHandle).getFile() }); return out }
    return file ? [{ file, handle: (h as FileSystemFileHandle | null) ?? undefined }] : []
  })
  return (await Promise.all(jobs)).flat()
}
/** Prépare la destination d'un export : écriture directe sur le disque si possible, sinon téléchargement. */
export async function saveTarget(name: string, mime: string): Promise<{ stream?: FileSystemWritableFileStream; done: (b: Blob | null) => Promise<void> } | null> {
  const w = window as Picker, ext = '.' + name.split('.').pop()
  if (w.showSaveFilePicker && !native?.save) {
    try { const h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: ext.slice(1).toUpperCase(), accept: { [mime]: [ext] } }] }), stream = await h.createWritable(); return { stream, done: async () => {} } } catch (e) { if ((e as DOMException).name === 'AbortError') return null }
  }
  return { done: async b => { if (b) await saveBlob(name, b) } }
}
export async function saveBlob(name: string, b: Blob) {
  if (native?.save) { await native.save(name, b); return }
  const a = document.createElement('a'), url = URL.createObjectURL(b)
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
/** Nom de fichier sans caractère interdit. */
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'raccord'

/** Polices ajoutées par la personne : gardées sur l'appareil d'une séance à l'autre. */
export async function keepFont(name: string, buffer: ArrayBuffer) {
  const d = await addCustomFont(name, buffer), l = (await kvGet<{ name: string; buffer: ArrayBuffer }[]>('fonts')) ?? []
  await kvSet('fonts', [...l.filter(f => f.name !== name), { name, buffer }])
  return d
}
export async function restoreFonts() { for (const f of (await kvGet<{ name: string; buffer: ArrayBuffer }[]>('fonts')) ?? []) await addCustomFont(f.name, f.buffer).catch(() => {}) }
