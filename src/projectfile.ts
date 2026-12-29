/**
 * Fichier .raccord : le projet et ses médias en un seul fichier, pour l'archiver ou changer d'appareil.
 * Une signature, la taille de l'en-tête, l'en-tête JSON, puis les médias bout à bout. Rien n'est recopié en mémoire.
 */
import type { Project } from './model.ts'
import { uid } from './model.ts'
import { mediaOf } from './engine/media.ts'
import { L } from './i18n.ts'

const MAGIC = 'RACCORD1', MAX_HEAD = 256e6
interface Head { project: Project; files: { id: string; name: string; type: string; size: number }[] }
export function packProject(p: Project): { blob: Blob; missing: number } {
  const have = p.assets.flatMap(a => { const f = mediaOf(a.id)?.file; return f ? [{ a, f }] : [] })
  const head: Head = { project: p, files: have.map(({ a, f }) => ({ id: a.id, name: a.name, type: f.type, size: f.size })) }, json = new TextEncoder().encode(JSON.stringify(head)), n = new Uint8Array(4)
  new DataView(n.buffer).setUint32(0, json.length)
  return { blob: new Blob([MAGIC, n, json, ...have.map(x => x.f)], { type: 'application/x-raccord' }), missing: p.assets.length - have.length }
}
const bad = () => new Error(L('Ce fichier n’est pas un projet Raccord lisible.', 'This file is not a readable Raccord project.'))
export async function unpackProject(b: Blob): Promise<{ project: Project; files: Map<string, File> }> {
  const top = await b.slice(0, 12).arrayBuffer()
  if (top.byteLength < 12 || new TextDecoder().decode(top.slice(0, 8)) !== MAGIC) throw bad()
  const n = new DataView(top).getUint32(8)
  if (n > MAX_HEAD || 12 + n > b.size) throw bad()
  let head: Head
  try { head = JSON.parse(await b.slice(12, 12 + n).text()) as Head } catch { throw bad() }
  const p = head.project
  if (p?.v !== 1 || !Array.isArray(p.clips) || !Array.isArray(p.assets) || !Array.isArray(p.tracks) || !Array.isArray(head.files)) throw bad()
  const files = new Map<string, File>(), ids = new Map(p.assets.map(a => [a.id, uid() + uid()]))
  let at = 12 + n
  for (const f of head.files) { const id = ids.get(f.id), size = Number(f.size); if (!(size >= 0) || at + size > b.size) throw bad(); if (id) files.set(id, new File([b.slice(at, at + size)], String(f.name), { type: String(f.type) })); at += size }
  // Nouveaux identifiants : ouvrir deux fois le même fichier donne deux projets indépendants.
  return { files, project: { ...p, id: uid() + uid(), markers: p.markers ?? [], assets: p.assets.map(a => ({ ...a, id: ids.get(a.id)! })), clips: p.clips.map(c => (c.asset ? { ...c, asset: ids.get(c.asset) ?? c.asset } : c)), updatedAt: Date.now() } }
}
