/** Projets et fichiers gardés sur l'appareil (IndexedDB). Rien ne part sur le réseau. */
import type { Asset, Project } from './model.ts'
import { library } from './engine/media.ts'

const NAME = 'raccord'
let opening: Promise<IDBDatabase> | undefined
function db() {
  return (opening ??= new Promise((ok, ko) => {
    const r = indexedDB.open(NAME, 1)
    r.onupgradeneeded = () => { for (const s of ['projects', 'files', 'kv']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s) }
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = undefined }; ok(r.result) }
    r.onerror = () => { opening = undefined; ko(r.error) }
  }))
}
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const d = await db()
  return new Promise((ok, ko) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok((r as IDBRequest<T> | undefined)?.result as T); t.onerror = t.onabort = () => ko(t.error) })
}
export const kvGet = <T>(k: string) => tx<T | undefined>('kv', 'readonly', s => s.get(k))
export const kvSet = (k: string, v: unknown) => tx('kv', 'readwrite', s => s.put(v, k))
export const kvDel = (k: string) => tx('kv', 'readwrite', s => s.delete(k))

export interface ProjectCard { id: string; name: string; updatedAt: number; duration: number; w: number; h: number; poster?: Blob }
export async function listProjects(): Promise<ProjectCard[]> { return ((await kvGet<ProjectCard[]>('projects')) ?? []).sort((a, b) => b.updatedAt - a.updatedAt) }
export async function saveProject(p: Project, card: Omit<ProjectCard, 'id' | 'name' | 'updatedAt' | 'w' | 'h'>) {
  await tx('projects', 'readwrite', s => s.put(p, p.id))
  const all = (await kvGet<ProjectCard[]>('projects')) ?? [], old = all.find(x => x.id === p.id)
  await kvSet('projects', [...all.filter(x => x.id !== p.id), { ...card, poster: card.poster ?? old?.poster, id: p.id, name: p.name, updatedAt: p.updatedAt, w: p.w, h: p.h }])
}
export const loadProject = (id: string) => tx<Project | undefined>('projects', 'readonly', s => s.get(id))
export async function deleteProject(id: string) {
  await tx('projects', 'readwrite', s => s.delete(id))
  await kvSet('projects', ((await kvGet<ProjectCard[]>('projects')) ?? []).filter(x => x.id !== id))
  await sweep()
}
/** Efface les fichiers qui n'appartiennent plus à aucun projet. */
export async function sweep(keep: string[] = []) {
  const all = await tx<Project[]>('projects', 'readonly', s => s.getAll()), used = new Set([...keep, ...all.flatMap(p => p.assets.map(a => a.id))])
  for (const k of await tx<IDBValidKey[]>('files', 'readonly', s => s.getAllKeys())) if (!used.has(String(k))) { await tx('files', 'readwrite', s => s.delete(k)); await kvDel('peaks:' + k) }
}

type Stored = { blob?: Blob; handle?: FileSystemFileHandle }
type Handle = FileSystemFileHandle & { queryPermission?(o: object): Promise<PermissionState>; requestPermission?(o: object): Promise<PermissionState> }
/** Au-delà, on garde un lien vers le fichier plutôt qu'une copie, quand le navigateur le permet. */
const BIG = 150e6
/** Renvoie faux si l'appareil n'a plus la place : le montage marche, mais le fichier sera à redonner. */
export async function storeFile(a: Asset, file: Blob, handle?: FileSystemFileHandle): Promise<boolean> {
  try {
    void navigator.storage?.persist?.()
    await tx('files', 'readwrite', s => s.put((handle && file.size > BIG ? { handle } : { blob: file }) satisfies Stored, a.id))
    return true
  } catch { return false }
}
export type Restored = { file: Blob } | { locked: FileSystemFileHandle } | null
export async function restoreFile(id: string): Promise<Restored> {
  const live = library.get(id)?.file
  if (live) return { file: live }
  const r = await tx<Stored | undefined>('files', 'readonly', s => s.get(id)).catch(() => undefined)
  if (r?.blob) return { file: r.blob }
  if (r?.handle) {
    const h = r.handle as Handle
    if ((await h.queryPermission?.({ mode: 'read' })) === 'granted') { try { return { file: await h.getFile() } } catch { return null } }
    return { locked: h }
  }
  return null
}
/** Demande l'accès aux fichiers liés (un clic de l'utilisateur est nécessaire). */
export async function unlock(h: FileSystemFileHandle): Promise<Blob | null> {
  try { return (await (h as Handle).requestPermission?.({ mode: 'read' })) === 'granted' ? await h.getFile() : null } catch { return null }
}
export async function usage() { const e = await navigator.storage?.estimate?.().catch(() => null); return { used: e?.usage ?? 0, quota: e?.quota ?? 0 } }
