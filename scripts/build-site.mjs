// Assemble le site publié : pages, images, polices et application web, dans public-site/.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { PAGES, SITE, SITEMAP } from '../site/pages.mjs'

const OUT = 'public-site'
rmSync(OUT, { recursive: true, force: true })
cpSync('site/static', OUT, { recursive: true })
cpSync('site/img', `${OUT}/img`, { recursive: true })
mkdirSync(`${OUT}/fonts`, { recursive: true })
cpSync('node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2', `${OUT}/fonts/instrument-sans.woff2`)
cpSync('node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2', `${OUT}/fonts/plex-mono.woff2`)
for (const f of ['icon.svg', 'icon-192.png', 'apple-touch-icon.png']) if (existsSync(`public/${f}`)) cpSync(`public/${f}`, `${OUT}/${f}`)
for (const [f, html] of Object.entries(PAGES)) { mkdirSync(dirname(`${OUT}/${f}`), { recursive: true }); writeFileSync(`${OUT}/${f}`, html) }
writeFileSync(`${OUT}/robots.txt`, `User-agent: *\nDisallow: /stats/\nSitemap: ${SITE}/sitemap.xml\n`)
writeFileSync(`${OUT}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${SITEMAP.map(p => `<url><loc>${SITE}${p}</loc></url>`).join('')}</urlset>\n`)
if (existsSync('dist/index.html')) cpSync('dist', `${OUT}/app`, { recursive: true }); else console.warn('Application absente : lancez « npm run build » avant.')
console.log(`site prêt dans ${OUT}/`)
