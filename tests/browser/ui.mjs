import path from 'node:path'
import { withPage, check, near } from './lib.mjs'
const out = process.argv[2], M = path.resolve('tests/browser/media')
await withPage(5204, async p => {
  await p.waitForSelector('.home'); if (out) await p.screenshot({ path: out + '/1-accueil.png' })
  await p.click('.ratio >> nth=0'); await p.waitForSelector('.editor'); await p.waitForTimeout(300)
  if (out) await p.screenshot({ path: out + '/2-vide.png' })
  await p.evaluate(async () => { const f = async n => new File([await (await fetch('/tests/browser/media/' + n)).blob()], n, { type: n.endsWith('png') ? 'image/png' : n.endsWith('mp3') ? 'audio/mpeg' : 'video/mp4' }); const { importFiles } = window.RT; await importFiles([{ file: await f('compte.mp4') }, { file: await f('fondvert.mp4') }], { place: true, at: 0 }); await importFiles([{ file: await f('la440.mp3') }], { place: true, at: 0 }) })
  await p.waitForTimeout(1200)
  const st = () => p.evaluate(() => { const s = window.RT.get(); return { n: s.project.clips.length, sel: s.sel, past: s.past.length, dur: s.project.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0), t: window.RT.time(), clips: s.project.clips.map(c => [c.kind, +c.start.toFixed(3), +c.dur.toFixed(3), c.track]) } })
  let s = await st(); check('trois clips posés, deux à la suite', s.n === 3 && s.clips[1][1] === s.clips[0][2], s)
  if (out) await p.screenshot({ path: out + '/3-montage.png' })
  await p.keyboard.press('Space'); await p.waitForTimeout(1500); const t1 = (await st()).t; await p.keyboard.press('Space'); check('lecture en temps réel', t1 > .9 && t1 < 1.8, t1)
  await p.evaluate(() => window.RT.seek(3)); await p.keyboard.press('Escape'); await p.keyboard.press('s'); s = await st(); check('S coupe toutes les pistes', s.n === 5, s)
  await p.keyboard.press('Control+z'); check('annuler', (await st()).n === 3); await p.keyboard.press('Control+Shift+z'); check('rétablir', (await st()).n === 5)
  const past = (await st()).past
  // Glisser un clip à la souris, puis rogner
  const clip = async i => (await p.locator('.clip').nth(i).boundingBox()); const boxes = await p.evaluate(() => [...document.querySelectorAll('.clip')].map(e => ({ id: e.dataset.clip, r: e.getBoundingClientRect().toJSON() })))
  const a = boxes[0].r; await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(a.x + a.width / 2 + 40, a.y + a.height / 2, { steps: 4 }); await p.mouse.move(a.x + a.width * 1.5 + 60, a.y + a.height / 2, { steps: 8 }); if (out) await p.screenshot({ path: out + '/4-glisse.png' }); await p.mouse.up()
  s = await st(); check('réordonner à la souris', s.clips[0][1] > 0 && s.past === past + 1, s); await p.keyboard.press('Control+z')
  const b = await clip(0); await p.mouse.click(b.x + b.width / 2, b.y + 20); await p.waitForTimeout(100); await p.mouse.move(b.x + b.width - 3, b.y + 30); await p.mouse.down(); await p.mouse.move(b.x + b.width - 60, b.y + 30, { steps: 6 }); await p.mouse.up(); s = await st(); check('rogner à la souris, la suite remonte', s.clips[0][2] < 2.95 && near(s.clips.filter(c => c[3] === 'main').sort((x, y) => x[1] - y[1])[1][1], s.clips[0][2], .01), s)
  if (out) await p.screenshot({ path: out + '/5-selection.png' })
  await p.keyboard.press('t'); await p.waitForTimeout(500); s = await st(); check('T ajoute un titre', s.clips.some(c => c[0] === 'text')); if (out) await p.screenshot({ path: out + '/6-titre.png' })
  // Déplacer le titre dans l'image
  const f = await p.locator('.stage .frame').boundingBox(); await p.mouse.move(f.x + f.width / 2, f.y + f.height / 2); await p.mouse.down(); await p.mouse.move(f.x + f.width / 2 + 60, f.y + f.height / 2 + 50, { steps: 6 }); await p.mouse.up(); const pos = await p.evaluate(() => { const c = window.RT.get().project.clips.find(c => c.kind === 'text'); return [c.x, c.y] }); check('déplacer dans l’image', pos[0] > .05 && pos[1] > .05, pos)
  await p.keyboard.press('Control+e'); await p.waitForSelector('.modal'); await p.waitForTimeout(400); if (out) await p.screenshot({ path: out + '/7-export.png' }); await p.keyboard.press('Escape'); await p.waitForTimeout(900)
  await p.click('.top .btn >> nth=0'); await p.waitForSelector('.card'); check('projet retrouvé à l’accueil', await p.locator('.card').count() === 1); if (out) await p.screenshot({ path: out + '/8-projets.png' })
  await p.reload(); await p.waitForSelector('.card'); await p.click('.card .open'); await p.waitForSelector('.clip'); await p.waitForTimeout(900); check('rechargement : fichiers et montage retrouvés', await p.evaluate(() => { const s = window.RT.get(); return s.missing.length === 0 && s.project.clips.length === 6 })); if (out) await p.screenshot({ path: out + '/9-rouvert.png' })
}, '/index.html?test=1', { viewport: { width: 1440, height: 900 }, locale: 'fr-FR' })
