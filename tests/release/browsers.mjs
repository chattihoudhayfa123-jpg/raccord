// Ouvre le site construit dans un autre navigateur. Argument : webkit, firefox ou chromium.
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import * as pw from 'playwright-core'
import { journey } from './lib.mjs'
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const s = createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = join('dist', p); if (!existsSync(f) || statSync(f).isDirectory()) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless' }).end(readFileSync(f)) })
await new Promise(ok => s.listen(5310, ok))
const b = await pw[process.argv[2]].launch({ timeout: 60000, ...(process.argv[2] === 'firefox' ? { firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false, 'webgl.angle.force-warp': true } } : {}) })
try { const p = await b.newPage(); console.log(b.version(), await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); return ['WebGL2', !!g, 'VideoEncoder', typeof VideoEncoder].join(' ') })); p.on('pageerror', e => console.log('ERREUR', e.message)); await p.goto('http://localhost:5310/?test=1'); await journey(p) } catch (e) { console.log(String(e).slice(0, 600)); process.exitCode = 1 } finally { await b.close(); s.close() }
