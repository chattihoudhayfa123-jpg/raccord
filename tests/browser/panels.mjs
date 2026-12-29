import { withPage, check } from './lib.mjs'
const out = process.argv[2], mobile = process.argv[3] === 'mobile'
export const load = p => p.evaluate(async () => { const f = async n => new File([await (await fetch('/tests/browser/media/' + n)).blob()], n, { type: n.endsWith('png') ? 'image/png' : n.endsWith('mp3') ? 'audio/mpeg' : 'video/mp4' }); await window.RT.importFiles([{ file: await f('compte.mp4') }, { file: await f('fondvert.mp4') }], { place: true, at: 0 }) })
await withPage(mobile ? 5206 : 5205, async p => {
  await p.waitForSelector('.home'); await p.click('.ratio >> nth=0'); await p.waitForSelector('.editor'); await load(p); await p.evaluate(() => { window.RT.seek(1); window.RT.set({ sel: [] }) })
  const n = await p.locator('.rail button').count(), names = ['media', 'text', 'captions', 'audio', 'shapes', 'transitions', 'filters', 'effects']
  for (const id of names) { const t0 = Date.now(); await p.evaluate(id => window.RT.set({ panel: id, sheet: true }), id); await p.waitForTimeout(id === 'media' ? 300 : 1500); if (out) await p.screenshot({ path: `${out}/p-${mobile ? 'm-' : ''}${id}.png` }); if (process.env.T) console.log(id, Date.now() - t0, 'ms') }
  if (!mobile) {
    check('huit panneaux', n === 8, n)
    await p.evaluate(() => window.RT.set({ panel: 'transitions' })); await p.waitForTimeout(200); await p.click('.panel .tile >> nth=1'); check('transition posée au clic', await p.evaluate(() => !!window.RT.get().project.clips.find(c => c.trans)?.trans.id)); await p.waitForTimeout(400); await p.screenshot({ path: out + '/p-trans-regl.png' })
    await p.evaluate(() => window.RT.set({ panel: 'filters', sel: [] })); await p.waitForTimeout(200); await p.click('.panel .tile >> nth=0'); check('filtre posé sur le plan visé', await p.evaluate(() => !!window.RT.get().project.clips[0].filter))
    await p.evaluate(() => window.RT.set({ panel: 'effects' })); await p.waitForTimeout(200); await p.click('.panel .tile >> nth=0'); check('effet posé', await p.evaluate(() => window.RT.get().project.clips[0].fx?.length === 1)); await p.waitForTimeout(500); await p.screenshot({ path: out + '/p-effet-regl.png' })
    await p.evaluate(() => window.RT.set({ panel: 'shapes' })); await p.waitForTimeout(200); await p.click('.panel .tile >> nth=0'); check('forme posée', await p.evaluate(() => window.RT.get().project.clips.some(c => c.kind === 'shape')))
  }
}, '/index.html?test=1', mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-FR' } : { viewport: { width: 1440, height: 900 }, locale: 'fr-FR' })
