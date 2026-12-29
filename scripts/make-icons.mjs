import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
const b = await chromium.launch({ channel: 'msedge', headless: true }), p = await b.newPage()
const M = c => `<path d="M1 2h20L11 22H1z" fill="${c}"/><path d="M26 2h9v20H16z" fill="#f0803c"/>`
// k : largeur du dessin par rapport à l'icône ; r : rayon des coins
const icon = async (file, size, k, r, bg = '#141414') => { await p.setViewportSize({ width: size, height: size }); await p.setContent(`<body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;border-radius:${r * size}px;background:${bg};display:grid;place-items:center"><svg viewBox="0 0 36 24" width="${size * k}">${M('#ededed')}</svg></div>`); await p.screenshot({ path: file, omitBackground: true }) }
mkdirSync('desktop/build', { recursive: true })
await icon('public/icon-192.png', 192, .62, .22); await icon('public/icon-512.png', 512, .62, .22); await icon('public/icon-maskable.png', 512, .5, 0); await icon('public/apple-touch-icon.png', 180, .6, 0)
await icon('desktop/build/icon.png', 1024, .62, .22); await icon('claude/icon.png', 512, .62, .22); await icon('mobile/icon.png', 1024, .5, 0)
const img = f => `data:image/webp;base64,${readFileSync(f).toString('base64')}`, font = readFileSync('node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2').toString('base64')
await p.setViewportSize({ width: 1200, height: 630 })
for (const [l, t] of [['fr', 'Montez vos vidéos sans filigrane, sans compte et sans payer'], ['en', 'Edit your videos with no watermark, no account and nothing to pay']]) {
  await p.setContent(`<style>@font-face{font-family:I;src:url(data:font/woff2;base64,${font});font-weight:400 700}body{margin:0;width:1200px;height:630px;overflow:hidden;background:#141414;color:#ededed;font:500 50px/1.12 I;letter-spacing:-.02em;position:relative}</style><svg viewBox="0 0 36 24" width="66" style="position:absolute;left:64px;top:56px">${M('#ededed')}</svg><p style="position:absolute;left:64px;top:122px;margin:0;width:900px">${t}</p><img src="${img(`site/img/editeur-${l}.webp`)}" style="position:absolute;left:64px;top:280px;width:1240px;border-radius:12px;outline:1px solid #333">`)
  await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())])); await p.screenshot({ path: `site/img/og-${l}.png` })
}
await b.close()
