import { chromium } from 'playwright-core'
import { createServer } from 'vite'
/** Ouvre le banc dans Edge et passe la page à `fn`. */
export async function withPage(port, fn, path = '/tests/browser/harness.html', opts = {}) {
  const v = await createServer({ configFile: 'vite.config.ts', logLevel: 'error', cacheDir: `node_modules/.vite-${port}`, server: { port, strictPort: true, hmr: false, watch: null } })
  await v.listen()
  const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
  try {
    const p = await (await b.newContext(opts)).newPage(), errors = []
    p.setDefaultTimeout(9000); p.setDefaultNavigationTimeout(30000)
    p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/404|^INFO: Created TensorFlow/.test(m.text())) errors.push(m.text()) })
    await p.goto(`http://localhost:${port}${path}`)
    if (path.includes('harness')) await p.waitForFunction('window.R', null, { timeout: 30000 })
    await fn(p, errors)
    if (errors.length) { console.log('ERREURS PAGE', [...new Set(errors)].slice(0, 6).map(e => e.slice(0, 500))); process.exitCode = 1 }
  } finally { await b.close(); await v.close() }
}
let bad = 0
export function check(name, ok, detail = '') { if (!ok) { bad++; process.exitCode = 1 } console.log(`${ok ? 'ok ' : 'NON'} ${name}${ok ? '' : ' → ' + JSON.stringify(detail)}`) }
export const near = (a, b, tol) => Math.abs(a - b) <= tol
