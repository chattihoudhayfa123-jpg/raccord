import { readFileSync } from 'node:fs'
/** Parcours complet dans une page ouverte : importer, titrer, regarder, exporter, relire l'export. */
export async function journey(p) {
  await p.waitForFunction('window.RT', null, { timeout: 60000 })
  const video = readFileSync(new URL('../browser/media/personne.mp4', import.meta.url)).toString('base64')
  const r = await p.evaluate(async v => {
    const step = {}
    RT.create()
    const bytes = Uint8Array.from(atob(v), x => x.charCodeAt(0))
    await RT.importFiles([{ file: new File([bytes], 'personne.mp4', { type: 'video/mp4' }) }], { place: true })
    step.clips = RT.get().project.clips.length
    RT.edit('x', q => { q.clips[0].dur = 1; q.clips[0].filter = { id: 'sarcelle', amount: 1 } })
    step.image = (await RT.snapshot(RT.get().project, 0.5)).size
    const wide = RT.get().project
    const b = await RT.exportProject(wide, { format: 'mp4', height: 360, fps: 24, quality: 'medium', title: 'essai' }, { signal: new AbortController().signal, onProgress() {} })
    const head = new Uint8Array(await b.slice(4, 8).arrayBuffer())
    step.mp4 = b.size; step.sign = String.fromCharCode(...head); step.isolated = crossOriginIsolated
    const back = document.createElement('video'); back.muted = true; back.src = URL.createObjectURL(b)
    step.seconds = await new Promise(ok => { back.onloadedmetadata = () => ok(back.duration); back.onerror = () => ok('illisible'); setTimeout(() => ok('sans réponse'), 10000) })
    return step
  }, video)
  console.log(JSON.stringify(r))
  const ok = r.clips === 1 && r.image > 5000 && r.mp4 > 3000 && r.sign === 'ftyp' && Math.abs(r.seconds - 1) < 0.2
  console.log(ok ? 'PARCOURS OK' : 'PARCOURS EN ÉCHEC'); if (!ok) process.exitCode = 1
}
