/**
 * Enregistreur. Jamais le vrai écran, la vraie caméra ni le vrai micro : caméra et micro factices du navigateur, et
 * capture d'un onglet d'essai choisi par son titre. Le test s'arrête si autre chose qu'un onglet est proposé.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { check, near } from './lib.mjs'

const PORT = 5241, SOURCE = 'Onglet d essai Raccord', dir = mkdtempSync(join(tmpdir(), 'raccord-'))
const run = (bin, a) => execFileSync(bin, ['-v', 'error', ...a], { maxBuffer: 1 << 28 })
const probe = f => { const j = JSON.parse(run('ffprobe', ['-show_entries', 'stream=codec_type,codec_name,width,height,duration,nb_frames,avg_frame_rate,sample_rate,channels:format=duration', '-of', 'json', f])); const s = k => j.streams.find(x => x.codec_type === k); return { dur: +j.format.duration, v: s('video'), a: s('audio') } }
/** Instants où l'image passe du noir au blanc. */
const flashes = f => { const b = run('ffmpeg', ['-i', f, '-an', '-vf', 'fps=30,scale=8:8,format=gray', '-f', 'rawvideo', '-']), out = []; let on = true; for (let i = 0; i < b.length / 64; i++) { const v = b.subarray(i * 64, i * 64 + 64).reduce((s, x) => s + x, 0) / 64, hi = v > 110; if (hi && !on) out.push(i / 30); on = hi } return out }
/** Instants où un bip commence après un silence. */
const beeps = (f, loud = 900) => { const b = run('ffmpeg', ['-i', f, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']), d = new Int16Array(b.buffer, b.byteOffset, b.length >> 1), out = []; let quiet = 0; for (let i = 0; i < d.length; i++) { if (Math.abs(d[i]) > loud) { if (quiet > 1600) out.push(i / 8000); quiet = 0 } else quiet++ } return out }
const v = await createServer({ configFile: 'vite.config.ts', logLevel: 'error', cacheDir: `node_modules/.vite-${PORT}`, server: { port: PORT, strictPort: true, hmr: false, watch: null } })
await v.listen()
const b = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs: ['--mute-audio'], args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', `--auto-select-tab-capture-source-by-title=${SOURCE}`] })
try {
  const ctx = await b.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 960, height: 540 } }), out = [], errors = []
  ctx.on('request', r => { if (!/^(blob:|data:|http:\/\/localhost)/.test(r.url())) out.push(r.url()) })
  await ctx.route('**/essai', r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${SOURCE}</title><body style="margin:0;background:#000"><script>
    const c = new AudioContext(), o = new OscillatorNode(c, { frequency: 880 }), g = new GainNode(c, { gain: 0 }); o.connect(g).connect(c.destination); o.start(); let on = false, heard = false; new BroadcastChannel('son').onmessage = e => { heard = e.data }
    const tick = () => { const now = Date.now() % 1000 < 120; if (now !== on) { on = now; document.body.style.background = on ? '#fff' : '#000'; g.gain.value = on && heard ? .02 : 0 } requestAnimationFrame(tick) }; tick()</script>` }))
  // Page vide : l'essai ne dépend que de l'enregistreur et de la lecture des fichiers.
  await ctx.route('**/banc', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>banc</title>' }))
  const open = async () => { const s = await ctx.newPage(); await s.goto(`http://localhost:${PORT}/essai`); return s }
  let source = await open()
  const p = await ctx.newPage(); p.setDefaultTimeout(25000); p.on('pageerror', e => errors.push(e.message))
  await p.goto(`http://localhost:${PORT}/banc`)
  const surface = await p.evaluate(async () => { const s = await navigator.mediaDevices.getDisplayMedia({ video: true }), t = s.getVideoTracks()[0], r = t.getSettings().displaySurface; t.stop(); return r })
  if (surface !== 'browser') throw new Error(`Source inattendue (${surface}) : essai arrêté pour ne pas filmer l'écran.`)
  await p.evaluate(async () => {
    // Le son de l'onglet d'essai est capté sans sortir des haut-parleurs : il ne joue que pendant la capture, qui le détourne.
    const son = new BroadcastChannel('son')
    const show = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getDisplayMedia = async o => { const s = await show({ ...o, audio: o.audio ? { ...o.audio, suppressLocalAudioPlayback: true } : false }); son.postMessage(!!o.audio && !!s.getAudioTracks()[0]?.getSettings().suppressLocalAudioPlayback); return s }
    const R = await import('/src/engine/recorder.ts'), media = await import('/src/engine/media.ts'), b64 = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(b) }), nap = ms => new Promise(r => setTimeout(r, ms))
    const pack = async files => Promise.all(files.map(async f => { const a = await media.openMedia(f); return { name: f.name, type: f.type, size: f.size, asset: { kind: a.kind, duration: a.duration, width: a.width, height: a.height, fps: a.fps, hasAudio: a.hasAudio }, data: await b64(f) } }))
    const temps = async () => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('prises'), l = []; for await (const k of d.keys()) l.push(k); return l.length } catch { return 0 } }
    Object.assign(window, { son, Rec: R, nap, pack, temps })
  })
  const save = l => l.map((f, i) => { const path = join(dir, `${Date.now()}-${i}-${f.name.replace(/[^\w.]+/g, '_')}`); writeFileSync(path, Buffer.from(f.data, 'base64')); delete f.data; return { ...f, path, ff: probe(path) } })

  // 1. Appareils factices : écran avec son, caméra, micro, une pause.
  const one = await p.evaluate(async () => {
    const s = await Rec.startRecording({ screen: true, camera: true, mic: true, systemAudio: true, countdown: 0.3 }), before = s.phase
    await s.started; const t0 = performance.now(), levels = []
    for (let i = 0; i < 12; i++) { await nap(100); levels.push(s.level()) }
    s.pause(); const paused = s.seconds(); await nap(700); const still = s.seconds(); s.resume(); await nap(1100)
    const said = s.seconds(), tracks = Object.values(s.streams).flatMap(x => x.getTracks()), files = (son.postMessage(false), await s.stop())
    return { before, paused, still, said, wall: (performance.now() - t0) / 1000, levels, ended: tracks.every(t => t.readyState === 'ended'), n: tracks.length, files: await pack(files) }
  })
  const [ecran, camera] = save(one.files)
  check('compte à rebours puis départ', one.before === 'countdown', one.before)
  check('deux fichiers : écran et caméra', one.files.length === 2 && /^(Écran|Screen)/.test(ecran.name) && /^(Caméra|Camera)/.test(camera.name), one.files.map(f => f.name))
  check('la pause arrête le temps', near(one.paused, one.still, .001), one)
  check('durée annoncée = durée écrite', near(ecran.ff.dur, one.said, .08), [ecran.ff.dur, one.said])
  check('les deux fichiers durent pareil', near(+ecran.ff.v.duration, +camera.ff.v.duration, .001) && ecran.ff.v.nb_frames === camera.ff.v.nb_frames, [ecran.ff, camera.ff])
  check('30 images par seconde', near(ecran.asset.fps, 30, .1) && near(+ecran.ff.v.nb_frames, one.said * 30, 3), ecran)
  check('son des deux côtés, de la longueur de l’image', [ecran, camera].every(f => f.ff.a && near(+f.ff.a.duration, +f.ff.v.duration, .06)), [ecran.ff.a, camera.ff.a])
  check('relus par Raccord avec la bonne durée', [ecran, camera].every(f => f.asset.kind === 'video' && f.asset.hasAudio && near(f.asset.duration, one.said, .08)), [ecran.asset, camera.asset])
  check('vumètre vivant', Math.max(...one.levels) > .3 && Math.max(...one.levels) <= 1, one.levels)
  check('appareils libérés', one.ended && one.n === 4, one)
  const eb = beeps(ecran.path, 200), ef = flashes(ecran.path)
  check('son de l’onglet calé sur l’image', eb.length > 0 && eb.every(t => ef.some(x => near(x, t, .09))), { image: ef, son: eb })

  // 2. Synchronisation entre fichiers : caméra et micro de synthèse réglés sur la même horloge que l'onglet.
  const two = await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'), a = new AudioContext(), o = new OscillatorNode(a, { frequency: 660 }), k = new GainNode(a, { gain: 0 }), d = a.createMediaStreamDestination()
    o.connect(k).connect(d); o.start(); let on = null, live = true
    const tick = () => { const now = Date.now() % 1000 < 120; if (now !== on) { on = now; k.gain.value = on ? .5 : 0 } g.fillStyle = on ? '#fff' : '#000'; g.fillRect(0, 0, 640, 360); if (live) requestAnimationFrame(tick) }; tick()
    const real = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async () => new MediaStream([...c.captureStream(30).getVideoTracks(), ...d.stream.getAudioTracks()])
    try { const s = await Rec.startRecording({ screen: true, camera: true, mic: true }); await s.started; await nap(1500); s.pause(); await nap(450); s.resume(); await nap(2300); return await pack(await s.stop()) } finally { navigator.mediaDevices.getUserMedia = real; live = false; a.close() }
  })
  const [e2, c2] = save(two), fe = flashes(e2.path), fc = flashes(c2.path), bc = beeps(c2.path)
  const gap = (l, m) => l.map(t => m.reduce((x, y) => (Math.abs(y - t) < Math.abs(x) ? y - t : x), 9)).filter(x => Math.abs(x) < .4)
  check('écran et caméra synchrones (3 images au plus)', fe.length > 1 && gap(fe, fc).length > 1 && gap(fe, fc).every(x => Math.abs(x) <= .1), { ecran: fe, camera: fc })
  check('voix calée sur la caméra', gap(fc, bc).length > 1 && gap(fc, bc).every(x => Math.abs(x) <= .1), { camera: fc, voix: bc })
  console.log('    écarts en ms, caméra − écran :', gap(fe, fc).map(x => Math.round(x * 1000)).join(' '), '| voix − caméra :', gap(fc, bc).map(x => Math.round(x * 1000)).join(' '))

  // 3. Partage coupé pendant l'enregistrement : onglet fermé.
  const wait = p.evaluate(async () => {
    const s = await Rec.startRecording({ screen: true, mic: true }); await s.started; let said = ''; const cut = new Promise(r => { s.onended = m => { said = m; r() } })
    window.recording = true; await cut; const at = s.seconds(); await nap(300); const later = s.seconds(), files = await s.stop(), again = await s.stop()
    return { said, at, later, same: files === again, files: await pack(files), level: s.level() }
  })
  await p.waitForFunction('window.recording'); await p.waitForTimeout(900); await source.close()
  const three = await wait, [e3] = save(three.files)
  check('partage coupé : prévenu, figé, fichier gardé', three.said.length > 20 && three.at === three.later && three.same && near(e3.ff.dur, three.at, .1) && !!e3.ff.a, { ...three, ff: e3.ff })

  // 4. Micro seul (voix off), puis annulation, puis refus.
  source = await open()
  const four = await p.evaluate(async () => {
    const s = await Rec.startRecording({ mic: true }); await s.started; await nap(1300); const files = await pack(await s.stop())
    const n = await temps(), t = await Rec.startRecording({ camera: true }); await nap(300); const tr = t.streams.camera.getTracks(); await t.cancel()
    const none = await Rec.startRecording({}).catch(e => [e.code, e.message]), dev = await Rec.devices()
    return { files, before: n, after: await temps(), ended: tr.every(x => x.readyState === 'ended'), empty: (await t.stop()).length, none, dev, can: [Rec.canScreen(), Rec.canCamera(), Rec.canSystemAudio()] }
  })
  const [m4] = save(four.files)
  check('voix seule : fichier audio', four.files.length === 1 && m4.asset.kind === 'audio' && !m4.ff.v && near(m4.ff.dur, 1.3, .2), m4)
  check('annulation : rien ne reste', four.after === four.before && four.ended && four.empty === 0, four)
  check('liste des appareils', four.dev.cameras.length > 0 && four.dev.mics.length > 0 && four.dev.cameras[0].label.length > 0 && four.can.every(Boolean), four)
  check('demande vide expliquée', four.none[0] === 'missing' && four.none[1].length > 20, four.none)
  const deny = await b.newContext({ permissions: [] }), q = await deny.newPage(); await q.route('**/banc', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>banc</title>' })); await q.goto(`http://localhost:${PORT}/banc`)
  const no = await q.evaluate(async () => { const R = await import('/src/engine/recorder.ts'); return Promise.race([R.startRecording({ mic: true }).then(s => (s.cancel(), 'ouvert'), e => [e.code, e.message]), new Promise(r => setTimeout(() => r('attente'), 4000))]) })
  check('refus d’accès expliqué', Array.isArray(no) && no[0] === 'denied' && no[1].length > 40, no)
  check('rien ne sort de l’appareil', out.length === 0, out)
  check('aucune erreur dans la page', errors.length === 0, errors)
} finally { await b.close(); await v.close(); rmSync(dir, { recursive: true, force: true }) }
