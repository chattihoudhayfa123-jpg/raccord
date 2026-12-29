// Détourage, flou d'arrière-plan et stabilisation, dans l'application.
import { check, withPage } from './lib.mjs'
import { writeFileSync } from 'node:fs'
// Le deuxième tour utilise une vidéo de téléphone, tournée d'un quart de tour dans le fichier.
for (const [file, port] of [['personne.mp4', 5251], ['personne_rot.mp4', 5252]]) await withPage(port, async p => {
  await p.waitForFunction('window.RT', null, { timeout: 25000 }); await p.evaluate("RT.create()")
  const id = await p.evaluate(async file => { const [a] = await RT.importFiles([{ file: new File([await (await fetch('/tests/browser/media/' + file)).blob()], 'personne.mp4', { type: 'video/mp4' }) }], { place: true }); return RT.get().project.clips.find(c => c.asset === a.id).id }, file)
  const px = async (o, pts) => { await p.evaluate(([id, o]) => RT.edit('x', q => { q.bg.color = '#00ff00'; Object.assign(q.clips.find(c => c.id === id), o) }), [id, o]); const r = await p.evaluate(async pts => { const b = await RT.snapshot(RT.get().project, 1), m = await createImageBitmap(b), c = new OffscreenCanvas(m.width, m.height), g = c.getContext('2d'); g.drawImage(m, 0, 0); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return { p: pts.map(([x, y]) => [...g.getImageData(x * m.width, y * m.height, 1, 1).data]), png: btoa(s) } }, pts); if (process.argv.includes('--vues')) writeFileSync(`../vues/cut-${o.cutout?.mode}-${file.length}.png`, Buffer.from(r.png, 'base64')); return r.p }
  const green = c => c[1] > 200 && c[0] < 60 && c[2] < 60, [face, shirt, l, r] = await px({ cutout: { mode: 'remove', feather: 20, color: '#000000', blur: 50 } }, [[0.33, 0.55], [0.33, 0.9], [0.08, 0.3], [0.8, 0.5]])
  check('personne gardée', !green(face) && !green(shirt), [face, shirt]); check('fond retiré', green(l) && green(r), [l, r])
  if (file !== 'personne.mp4') return
  await px({ cutout: { mode: 'blur', feather: 20, color: '#000000', blur: 60 } }, [[0, 0]])
  await p.evaluate(id => { RT.edit('x', q => { delete q.clips[0].cutout }); RT.set({ sel: [id], tab: 'image' }) }, id)
  await p.click('.insp button:has-text("Stabiliser")'); await p.waitForFunction(() => RT.get().tasks.length === 0 && Array.isArray(RT.get().project.clips[0].x), null, { timeout: 40000 })
  // Le tremblement est connu : la correction doit l'annuler à peu de chose près.
  const left = await p.evaluate(() => { const c = RT.get().project.clips[0], v = t => { const k = c.x, i = Math.max(1, k.findIndex(q => q.t >= t)); const a = k[i - 1], b = k[i] ?? a; return a.v + (b.v - a.v) * Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t)) }, raw = [], fix = []; for (let n = 5; n < 85; n++) { const d = -(18 * Math.sin(n * 0.9) + 9 * Math.sin(n * 1.7)) / 1120; raw.push(d); fix.push(d * (typeof c.scale === 'number' ? c.scale : 1) + v(n / 30)) } const j = l => l.slice(1).reduce((s, x, i) => s + Math.abs(x - l[i]), 0) / l.length; return [j(raw), j(fix)] })
  check('tremblement réduit d’au moins 70 %', left[1] < left[0] * 0.3, left)
}, '/?test=1')
