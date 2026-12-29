// Lance l'application de bureau construite comme le ferait un utilisateur et y monte une vidéo. Argument : chemin de l'exécutable.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
import { journey } from './lib.mjs'
const wait = ms => new Promise(ok => setTimeout(ok, ms)), port = 9333
// Les machines d'essai n'ont pas de carte graphique : le rendu passe par le processeur.
const args = [`--remote-debugging-port=${port}`, '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(process.platform === 'linux' ? ['--no-sandbox', '--use-angle=swiftshader'] : [])]
const app = spawn(process.argv[2], args, { env: { ...process.env, RACCORD_TEST: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''; app.stdout.on('data', d => log += d); app.stderr.on('data', d => log += d); app.on('error', e => log += e)
const fail = why => { console.log(why); console.log(log.slice(-3000)); app.kill(); process.exit(1) }
setTimeout(() => fail('trop long'), 150000).unref()
try {
  let b, p
  for (let i = 0; i < 60 && !p; i++) {
    if (app.exitCode !== null) fail('l’application s’est fermée, code ' + app.exitCode)
    b ??= await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 }).catch(() => null)
    p = b?.contexts().flatMap(c => c.pages()).find(x => x.url().startsWith('app://raccord')); if (!p) await wait(1000)
  }
  if (!p) fail('aucune fenêtre')
  p.on('pageerror', e => { console.log('ERREUR', e.message); process.exitCode = 1 })
  await journey(p); await p.screenshot({ path: `capture-${process.platform}.png` }); await b.close()
} catch (e) { fail(String(e).slice(0, 1500)) }
app.kill(); process.exit(process.exitCode ?? 0)
