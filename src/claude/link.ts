/** Connexion à Claude sur le même ordinateur : la page se branche sur le petit serveur installé avec l'extension Claude. */
import { useSyncExternalStore } from 'react'
import { create, get, importFiles, set } from '../store.ts'
import { exportProject, type ExportJob } from '../engine/export.ts'
import { parseCaptions, toClips } from '../engine/captions.ts'
import { putCaptions } from '../ui/Words.tsx'
import { L, plural } from '../i18n.ts'
import { runTool, type Ctx, type ExportAsk, type Result } from './tools.ts'

const PORTS = Array.from({ length: 10 }, (_, i) => 47820 + i), KEY = 'raccord.claude.link'
export interface Link { on: boolean; looking: boolean; /** Applications reliées. */ peers: { port: number; name: string }[]; /** Étape en cours. */ busy: string | null; problem: 'none' | 'absent' | 'elsewhere' }
let state: Link = { on: localStorage.getItem(KEY) === '1', looking: false, peers: [], busy: null, problem: 'none' }
const subs = new Set<() => void>(), put = (o: Partial<Link>) => { state = { ...state, ...o }; subs.forEach(f => f()) }
export const useLink = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => state)
export const linkState = () => state
const open = new Map<number, AbortController>(), jobs = new Map<string, AbortController>()
let timer = 0

export const LABELS: Record<string, () => string> = {
  state: () => L('Lecture du projet', 'Reading the project'), look: () => L('Regarde des images', 'Looking at frames'), transcript: () => L('Écoute les paroles', 'Listening to the speech'), analyze: () => L('Analyse', 'Analysing'), catalog: () => L('Consulte le catalogue', 'Browsing the catalog'),
  edit: () => L('Montage', 'Editing'), auto_captions: () => L('Sous-titres', 'Captions'), auto: () => L('Outil automatique', 'Automatic tool'), undo: () => L('Annulation', 'Undoing'), skill: () => L('Relit ses notes de montage', 'Reading editing notes'), project: () => L('Projets', 'Projects'), export: () => L('Export', 'Exporting'), import: () => L('Import', 'Importing'),
}
const url = (port: number, path: string) => `http://127.0.0.1:${port}${path}`
const post = (port: number, path: string, body: BodyInit) => fetch(url(port, path), { method: 'POST', body })

/** Écrit le film sur le disque par morceaux, par le serveur local. */
function saver(port: number): NonNullable<Ctx['save']> {
  return async (o: ExportAsk, report, signal) => {
    const p = get().project!, r = await post(port, '/save', JSON.stringify({ name: o.name, ext: o.format })), f = (await r.json()) as { t: string; path: string; error?: string }
    if (!r.ok) throw new Error(`The file could not be created: ${f.error}`)
    let at = 0
    const target = new WritableStream<{ data: Uint8Array<ArrayBuffer>; position: number } | Blob>({
      async write(c) { const d = c instanceof Blob ? c : c.data, pos = c instanceof Blob ? at : c.position, w = await post(port, `/write?t=${f.t}&at=${pos}`, d as BodyInit); if (!w.ok) throw new Error(((await w.json()) as { error: string }).error); at = pos + (c instanceof Blob ? c.size : c.data.byteLength) },
    })
    try {
      const b = await exportProject(p, { format: o.format, height: o.height, fps: p.fps, quality: o.quality, from: o.from, to: o.to, title: o.name }, { signal, onProgress: x => report(x), target } as ExportJob)
      if (b && !at) await post(port, `/write?t=${f.t}&at=0`, b)
      await post(port, `/close?t=${f.t}`, '')
      return `Saved: ${f.path}`
    } catch (e) { await post(port, `/close?t=${f.t}&failed=1`, '').catch(() => {}); throw e }
  }
}
async function bring(port: number, files: { t: string; name: string; type: string; size: number }[], report: (x: number) => void, signal: AbortSignal): Promise<Result> {
  if (!get().project) create()
  const out: string[] = []
  for (const [i, f] of files.entries()) {
    const r = await fetch(url(port, `/file?t=${f.t}`), { signal })
    if (!r.ok) throw new Error(`${f.name} could not be read.`)
    const file = new File([await r.blob()], f.name, { type: f.type })
    if (/\.(srt|vtt|ass)$/i.test(f.name)) { const c = toClips(parseCaptions(await file.arrayBuffer())); if (!c.length) throw new Error(`${f.name} holds no caption.`); putCaptions(c, `Claude : ${L('sous-titres', 'captions')}`, true); out.push(`${f.name}: ${c.length} captions placed`) } else {
      const [a] = await importFiles([{ file }])
      out.push(a ? `${a.id} | ${a.kind} | ${a.name}${a.kind === 'image' ? '' : ` | ${a.duration.toFixed(2)} s`}${a.width ? ` | ${a.width}x${a.height}` : ''}${a.kind === 'video' && !a.hasAudio ? ' | no sound' : ''}` : `${f.name}: this file could not be opened`)
    }
    report((i + 1) / files.length)
  }
  return { text: out.join('\n') }
}
async function serve(port: number, m: { id: string; name: string; input: never }) {
  const stop = new AbortController(); jobs.set(m.id, stop)
  put({ busy: LABELS[m.name]?.() ?? m.name })
  let last = 0
  const report = (x: number) => { const n = performance.now(); if (n - last > 500) { last = n; void post(port, '/result', JSON.stringify({ type: 'progress', id: m.id, value: x })).catch(() => {}) } }
  let answer: { result?: Result; error?: string }
  try { answer = { result: m.name === 'import' ? await bring(port, (m.input as { files: never }).files, report, stop.signal) : await runTool(m.name, m.input, { signal: stop.signal, report, save: saver(port) }) } } catch (e) { answer = { error: e instanceof Error ? e.message : String(e) } }
  jobs.delete(m.id); if (!jobs.size) put({ busy: null })
  await post(port, '/result', JSON.stringify({ type: 'result', id: m.id, ...answer })).catch(() => {})
}
async function listen(port: number, name: string) {
  const stop = new AbortController(); open.set(port, stop)
  try {
    const r = await fetch(url(port, '/events'), { signal: stop.signal }), rd = r.body!.pipeThrough(new TextDecoderStream()).getReader()
    if (!r.ok) return
    put({ peers: [...state.peers.filter(p => p.port !== port), { port, name }], problem: 'none' })
    for (let rest = ''; ;) {
      const { done, value } = await rd.read()
      if (done) break
      rest += value
      for (let i; (i = rest.indexOf('\n')) >= 0;) {
        const l = rest.slice(0, i); rest = rest.slice(i + 1)
        if (!l) continue
        const m = JSON.parse(l)
        if (m.type === 'hello' && m.client) put({ peers: state.peers.map(p => (p.port === port ? { ...p, name: m.client } : p)) })
        if (m.type === 'call') void serve(port, m)
        if (m.type === 'cancel') jobs.get(m.id)?.abort()
        if (m.type === 'replaced') { off(); put({ problem: 'elsewhere' }) }
      }
    }
  } catch { /* serveur fermé */ } finally { open.delete(port); put({ peers: state.peers.filter(p => p.port !== port) }); if (state.on) again(2000) }
}
function again(ms: number) { clearTimeout(timer); timer = window.setTimeout(() => void look(), ms) }
async function look(first = false) {
  if (!state.on) return
  if (document.hidden && !first) return again(5000)
  if (first) put({ looking: true })
  const found = await Promise.all(PORTS.filter(p => !open.has(p)).map(async p => { try { const r = await fetch(url(p, '/raccord'), { signal: AbortSignal.timeout(first ? 30000 : 3000) }), o = await r.json(); return o.app === 'raccord' ? { p, name: String(o.client || 'Claude') } : null } catch { return null } }))
  if (!state.on) return
  for (const f of found) if (f && !open.has(f.p)) void listen(f.p, f.name)
  const any = found.some(Boolean) || open.size > 0
  put({ looking: false, problem: any ? 'none' : 'absent' })
  again(any ? 20000 : 5000)
}
export function connect() { localStorage.setItem(KEY, '1'); put({ on: true, problem: 'none' }); void look(true) }
export function off() { localStorage.removeItem(KEY); clearTimeout(timer); put({ on: false, looking: false, peers: [], busy: null, problem: 'none' }); for (const c of [...open.values(), ...jobs.values()]) c.abort() }
export const stopJobs = () => { for (const c of jobs.values()) c.abort() }
/** À l'ouverture : reprend la connexion si la personne l'avait activée. */
export function resume() { if (state.on) void look(); if (location.hash === '#claude') { if (!get().project) create(); set({ panel: 'claude', sheet: true }) } }
export const peersText = () => (state.peers.length ? plural(state.peers.length, L('application reliée', 'app connected'), L('applications reliées', 'apps connected')) : '')
