// Thème clair, anglais, filtre .cube et police importés par l'interface.
import { readFileSync } from 'node:fs'
import { check, withPage } from './lib.mjs'
const vues = process.argv.includes('--vues')
await withPage(5255, async p => {
  await p.waitForFunction('window.RT', null, { timeout: 30000 })
  await p.evaluate(async () => { RT.create(); await RT.importFiles([{ file: new File([await (await fetch('/tests/browser/media/personne.mp4')).blob()], 'personne.mp4', { type: 'video/mp4' }) }], { place: true }); const id = RT.get().project.clips[0].id; RT.set({ sel: [id], panel: 'filters' }) })
  const pix = () => p.evaluate(async () => { const b = await createImageBitmap(await RT.snapshot(RT.get().project, 0.5)), g = new OffscreenCanvas(b.width, b.height).getContext('2d'); g.drawImage(b, 0, 0); return [...g.getImageData(b.width * .1, b.height * .1, 1, 1).data] })
  const before = await pix(), choose = async (button, files) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), button.click()]); await c.setFiles(files) }
  // Table qui échange le rouge et le bleu.
  let cube = 'LUT_3D_SIZE 2\n'; for (const b of [0, 1]) for (const g of [0, 1]) for (const r of [0, 1]) cube += `${b} ${g} ${r}\n`
  await choose(p.getByTitle(/\.cube/), [{ name: 'echange.cube', mimeType: 'text/plain', buffer: Buffer.from(cube) }]); await p.waitForTimeout(500)
  if (!(await p.evaluate(() => !!RT.get().project.clips[0].filter))) await p.getByText('echange', { exact: false }).first().click()
  await p.waitForTimeout(400); const after = await pix()
  check('LUT importée et appliquée', Math.abs(after[0] - before[2]) < 14 && Math.abs(after[2] - before[0]) < 14, [before, after])
  await p.evaluate(() => { RT.set({ panel: 'text' }) }); await p.waitForTimeout(500)
  await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('t'); await p.waitForTimeout(500); await p.evaluate(() => { const c = RT.get().project.clips.find(c => c.text); RT.set({ sel: [c.id], tab: 'text' }) }); await p.waitForTimeout(500)
  await choose(p.getByRole('button', { name: /Ajouter une police/ }).first(), [{ name: 'Griffe.woff2', mimeType: 'font/woff2', buffer: readFileSync('node_modules/@fontsource/lobster/files/lobster-latin-400-normal.woff2') }]); await p.waitForTimeout(500)
  check('police importée et utilisée', await p.evaluate(() => RT.get().project.clips.some(c => c.text && /Griffe/.test(c.text.font))), await p.evaluate(() => RT.get().project.clips.filter(c => c.text).map(c => c.text.font)))
  await p.evaluate(() => RT.set({ dialog: { type: 'settings' } })); await p.waitForTimeout(400); const pick = t => p.locator('button, label, [role=radio]').filter({ hasText: new RegExp('^' + t + '$') }).first().click(); await pick('Clair'); await pick('English'); await p.waitForTimeout(300)
  check('interface en anglais', await p.getByText('Settings', { exact: true }).first().isVisible())
  await p.getByRole('button', { name: 'Done' }).click(); await p.waitForTimeout(500)
  const left = await p.evaluate(() => (document.body.innerText.match(/\b(Médias|Texte|Sous-titres|Sons|Formes|Filtres|Effets|Exporter|Taille|Couleur|Police|Graisse|Piste|Calque|Vidéo)\b/g) ?? []))
  check('aucun reste de français', !left.length, left)
  // Contraste des textes visibles dans le thème clair.
  const faint = await p.evaluate(() => { const L = c => { const v = c.map(x => (x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2] }, rgb = s => s.match(/[\d.]+/g).map(Number), out = []; for (const e of document.querySelectorAll('button,label,h1,h2,h3,p,span')) { if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || !e.offsetParent || e.closest(':disabled,.clip,[aria-disabled=true]')) continue; let b = e, bg; while (b) { const c = rgb(getComputedStyle(b).backgroundColor); if (c[3] === undefined || c[3] > .9) { bg = c; break } b = b.parentElement } const s = getComputedStyle(e), f = rgb(s.color); if (!bg || (f[3] ?? 1) < 1) continue; const a = L(f.slice(0, 3)), d = L(bg.slice(0, 3)), k = (Math.max(a, d) + .05) / (Math.min(a, d) + .05); if (k < 4.4) out.push([e.textContent.slice(0, 20), +k.toFixed(2)]) } return out.slice(0, 12) })
  check('thème clair lisible', !faint.length, faint)
  if (vues) await p.screenshot({ path: '../vues/clair.png' })
}, '/?test=1', { viewport: { width: 1440, height: 900 }, locale: 'fr-FR' })
