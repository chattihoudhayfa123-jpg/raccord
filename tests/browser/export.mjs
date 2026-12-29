import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { withPage, check, near } from './lib.mjs'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raccord-')), ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 })
const info = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-count_frames', '-of', 'json', f]))
/** Son décodé en mono 48 kHz. */
const son = f => { const b = ff('-i', f, '-af', 'aresample=48000,aformat=channel_layouts=stereo,pan=mono|c0=0.5*c0+0.5*c1', '-f', 'f32le', '-'); return new Float32Array(b.buffer, b.byteOffset, b.length >> 2) }
const bips = s => { const o = []; let last = -1e9; for (let i = 0; i < s.length; i++) if (Math.abs(s[i]) > .25) { if (i - last > 9600) o.push(+(i / 48000).toFixed(3)); last = i } return o }
const images = (f, w, h) => { const b = ff('-i', f, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'), n = b.length / (w * h), o = []; for (let i = 0; i < n; i++) { let v = 0; for (let k = 0; k < 10; k++) if (b[i * w * h + (h >> 1) * w + Math.floor((k + .5) * w / 10)] > 125) v |= 1 << k; o.push(v) } return o }
await withPage(5202, async p => {
  const run = (name, fn) => p.evaluate(fn).then(r => { const f = path.join(dir, name); fs.writeFileSync(f, Buffer.from(r.b64, 'base64')); return { f, ...r, b64: undefined } })
  await p.evaluate(async () => { const { load, model: M, edit: E } = window.R; window.A = await load('compte.mp4'); window.La = await load('la440.mp3'); window.mk = () => { const p = M.newProject({ w: 640, h: 360, name: 'Essai' }); p.assets.push(window.A, window.La); return p } ; void E })
  // 1. MP4 : coupe au milieu, le son doit suivre l'image.
  let r = await run('a.mp4', async () => { const { edit: E, exp, ctl, b64 } = window.R, P = window.mk(); const c = E.addClip(P, E.clipFromAsset(P, window.A, { in: 0, dur: 6 }), 0, { insert: true }); const [k] = E.split(P, 2, [c.id]); E.trim(P, k, 'l', 3, true); const t = performance.now(); const b = await exp.exportProject(P, { format: 'mp4', height: 360, fps: 30, quality: 'high' }, ctl()); return { b64: await b64(b), ms: performance.now() - t } })
  let i = info(r.f), v = i.streams.find(s => s.codec_type === 'video'), a = i.streams.find(s => s.codec_type === 'audio'), n = images(r.f, 640, 360), b = bips(son(r.f))
  check('MP4 H.264 + AAC, 640×360, 150 images', v?.codec_name === 'h264' && a?.codec_name === 'aac' && v.width === 640 && +v.nb_read_frames === 150, [v?.codec_name, a?.codec_name, v?.nb_read_frames])
  check('chaque image exportée est la bonne', n.every((x, k) => x === (k < 60 ? k : k + 30)), n.filter((x, k) => x !== (k < 60 ? k : k + 30)).slice(0, 8))
  check('bips à leur place après la coupe (±5 ms ; l’encodeur AAC adoucit les 10 premières ms)', b.length === 5 && b.every((x, k) => near(x, k, k ? .005 : .012)), b)
  check('durée du fichier', near(+i.format.duration, 5, .06), i.format.duration); check('titre enregistré', i.format.tags?.title === 'Essai', i.format.tags)
  console.log(`     (150 images en ${(r.ms / 1000).toFixed(1)} s)`)
  // 2. Long mixage : aucune coupure entre les tranches de son.
  r = await run('b.wav', async () => { const { edit: E, exp, ctl, b64 } = window.R, P = window.mk(); for (let k = 0; k < 4; k++) E.addClip(P, E.clipFromAsset(P, window.La, { in: 0, dur: 5.9 }), k * 5.9); return { b64: await b64(await exp.exportProject(P, { format: 'wav', height: 360, fps: 30, quality: 'high' }, ctl())) } })
  let s = son(r.f), saut = 0; for (let k = 4800; k < 5.8 * 48000; k++) saut = Math.max(saut, Math.abs(s[k] - 2 * Math.cos(2 * Math.PI * 440 / 48000) * s[k - 1] + s[k - 2]))
  check('son continu aux raccords de tranches', saut < .004 && near(s.length / 48000, 23.6, .01), [saut, s.length / 48000])
  // 3. Volume, fondus, panoramique, vitesse.
  r = await run('c.wav', async () => { const { edit: E, exp, ctl, b64 } = window.R, P = window.mk(); E.addClip(P, E.clipFromAsset(P, window.La, { in: 0, dur: 4, volume: .5, fadeIn: 1, fadeOut: 1 }), 0); return { b64: await b64(await exp.exportProject(P, { format: 'wav', height: 360, fps: 30, quality: 'high' }, ctl())) } })
  s = son(r.f); const pk = (x, y) => { let m = 0; for (let k = Math.round(x * 48000); k < y * 48000; k++) m = Math.max(m, Math.abs(s[k])); return m }
  check('volume et fondus', near(pk(1.5, 2.5), .2, .02) && near(pk(.49, .51), .1, .02) && pk(0, .02) < .01 && near(pk(3.49, 3.51), .1, .02), [pk(1.5, 2.5), pk(.49, .51), pk(0, .02), +execFileSync('ffmpeg', ['-v','info','-i','tests/browser/media/la440.mp3','-af','volumedetect','-f','null','-'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).length])
  r = await run('d.mp4', async () => { const { edit: E, exp, ctl, b64 } = window.R, P = window.mk(); const c = E.addClip(P, E.clipFromAsset(P, window.A, { in: 0, dur: 6 }), 0, { insert: true }); E.setSpeed(P, c.id, 2); return { b64: await b64(await exp.exportProject(P, { format: 'mp4', height: 360, fps: 30, quality: 'high' }, ctl())) } })
  b = bips(son(r.f)); check('vitesse ×2 : son et image ensemble', b.length === 6 && b.every((x, k) => near(x, k / 2, k ? .006 : .012)) && images(r.f, 640, 360)[45] === 90, b)
  r = await run('e.mp4', async () => { const { edit: E, exp, ctl, b64, model: M } = window.R, P = window.mk(); const c = E.addClip(P, E.clipFromAsset(P, window.A, { in: 0, dur: 6 }), 0, { insert: true }); E.setRamp(P, c.id, [{ u: 0, s: 1 }, { u: .5, s: 3 }, { u: 1, s: 1 }]); const at = []; for (let k = 0; k < 6; k++) { let lo = 0, hi = c.dur; for (let j = 0; j < 40; j++) { const m = (lo + hi) / 2; if (M.sourceAdvance(c, m) < k) lo = m; else hi = m } at.push(lo) } return { at, b64: await b64(await exp.exportProject(P, { format: 'mp4', height: 360, fps: 30, quality: 'high' }, ctl())) } })
  b = bips(son(r.f)); check('rampe de vitesse : bips au moment calculé (±15 ms)', b.length === 6 && b.every((x, k) => near(x, r.at[k], .015)), [b, r.at])
  // 4. Autres formats.
  const court = f => run('f.' + f, new Function(`return (async()=>{const { edit: E, exp, ctl, b64 } = window.R, P = window.mk(); E.addClip(P, E.clipFromAsset(P, window.A, { in: 0, dur: 1 }), 0, { insert: true }); return { b64: await b64(await exp.exportProject(P, { format: '${f}', height: ${f === 'gif' ? 180 : 360}, fps: 30, quality: 'medium' }, ctl())) }})()`))
  r = await court('webm'); i = info(r.f); check('WebM VP9 + Opus', i.streams.map(x => x.codec_name).join() === 'vp9,opus', i.streams.map(x => x.codec_name))
  r = await court('gif'); i = info(r.f); check('GIF animé', i.streams[0].codec_name === 'gif' && +i.streams[0].nb_read_frames === 25 && i.streams[0].width === 320, i.streams[0])
  r = await court('mp3'); i = info(r.f); check('MP3', i.streams[0].codec_name === 'mp3' && near(+i.format.duration, 1, .08), [i.streams[0].codec_name, i.format.duration])
  // 5. Annulation propre.
  const an = await p.evaluate(async () => { const { edit: E, exp } = window.R, P = window.mk(); E.addClip(P, E.clipFromAsset(P, window.A), 0, { insert: true }); const c = new AbortController(); setTimeout(() => c.abort(), 250); try { await exp.exportProject(P, { format: 'mp4', height: 360, fps: 30, quality: 'high' }, { signal: c.signal, onProgress() {} }); return 'fini' } catch (e) { return e.name } })
  check('annulation', an === 'AbortError', an)
})
fs.rmSync(dir, { recursive: true, force: true })
