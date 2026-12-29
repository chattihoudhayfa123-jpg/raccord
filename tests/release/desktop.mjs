// Ouvre l'application de bureau construite et y monte une vidéo. Argument : chemin de l'exécutable.
import { _electron } from 'playwright-core'
import { journey } from './lib.mjs'
const app = await _electron.launch({ executablePath: process.argv[2], args: process.platform === 'linux' ? ['--no-sandbox'] : [], env: { ...process.env, RACCORD_TEST: '1' }, timeout: 60000 })
const stop = setTimeout(() => { console.log('trop long'); process.exit(1) }, 150000)
try { const p = await app.firstWindow(); p.on('pageerror', e => { console.log('ERREUR', e.message); process.exitCode = 1 }); await journey(p); await p.screenshot({ path: `capture-${process.platform}.png` }) } finally { clearTimeout(stop); await app.close() }
