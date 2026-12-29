/** Traitements du son dans un vrai navigateur : durée, place des bips, hauteur, débruitage. */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { withPage, check } from './lib.mjs'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raccord-'))
/** Une vraie voix de synthèse (Windows) ; ailleurs, la partie débruitage est sautée. */
function voix() {
  if (process.platform !== 'win32') return null
  const f = path.join(dir, 'voix.wav')
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${f}',$f); $s.Speak('Bonjour et bienvenue. Aujourd''hui, nous allons monter une petite vidéo de vacances au bord de la mer.'); $s.Dispose()`])
  return execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-af', 'silenceremove=1:0:-50dB,adelay=1000,apad=pad_dur=1', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }).toString('base64')
}
try {
  const parole = voix()
  await withPage(5251, async p => {
    await p.evaluate(async parole => {
      const R = 48000, { processAudio } = await import('/src/engine/dsp.ts'), T = window.T = { R }
      const base = { speed: 1, keepPitch: false, pitch: 0, reverse: false, denoise: 0 }
      T.go = (src, o) => processAudio([src, src.slice()], { ...base, dur: src.length / R / (o.speed ?? 1), ...o })
      T.sin = (dur, f, a = .4) => Float32Array.from({ length: Math.round(dur * R) }, (_, i) => a * Math.sin(2 * Math.PI * f * i / R))
      T.bips = (dur, first = .5) => { const d = new Float32Array(dur * R); for (let t = first; t < dur - .1; t++) for (let i = 0; i < 2400; i++) d[Math.round(t * R) + i] = .5 * Math.sin(2 * Math.PI * 1000 * i / R) * Math.min(1, i / 48, (2400 - i) / 48); return d }
      // Place d'un bip : centre de son énergie, puis début au quart du maximum.
      T.place = (d, at, w) => { let m = 0; const a = Math.max(0, Math.round((at - w) * R)), b = Math.min(d.length, Math.round((at + w) * R)); for (let i = a; i < b; i++) m = Math.max(m, Math.abs(d[i])); for (let i = a; i < b; i++) if (Math.abs(d[i]) > m / 4) return i / R }
      // Fréquence dominante, cherchée autour d'une valeur attendue.
      T.freq = (d, guess) => { const a = Math.round(d.length * .3), N = Math.min(d.length - a, 48000), w = i => .5 - .5 * Math.cos(2 * Math.PI * i / N), pow = f => { let x = 0, y = 0; for (let i = 0; i < N; i++) { const p = 2 * Math.PI * f * i / R, v = d[a + i] * w(i); x += v * Math.cos(p); y += v * Math.sin(p) } return x * x + y * y }
        let best = [0, 0]; for (let c = -300; c <= 300; c += 5) { const f = guess * 2 ** (c / 1200), v = pow(f); if (v > best[1]) best = [f, v] }
        return best[0] }
      T.rms = (d, a, b) => { let s = 0; for (let i = Math.round(a * R); i < b * R; i++) s += d[i] ** 2; return Math.sqrt(s / ((b - a) * R)) }
      T.voix = parole && new Float32Array(Uint8Array.from(atob(parole), c => c.charCodeAt(0)).buffer)
    }, parole)

    // 1. Étirement : durée exacte, hauteur conservée, bips à leur place.
    for (const sp of [.5, .8, 1.25, 1.5, 2, 3]) {
      const r = await p.evaluate(async sp => {
        const { go, sin, bips, place, freq } = window.T, dur = 12, t0 = performance.now(), b = await go(bips(dur), { speed: sp, keepPitch: true }), ms = performance.now() - t0, s = await go(sin(6, 440), { speed: sp, keepPitch: true })
        const ec = []; for (let k = .5; k < dur - .1; k++) ec.push((place(b[0], k / sp, .4 / sp) - k / sp) * 1000)
        return { n: b[0].length - Math.round(dur / sp * 48000), ec, f: freq(s[0], 440), ok: b.every(c => c.every(Number.isFinite)), ms }
      }, sp)
      check(`étirement ×${sp} : durée exacte, 440 Hz (${r.f.toFixed(1)}), bips à ±${Math.max(...r.ec.map(Math.abs)).toFixed(1)} ms`, r.n === 0 && r.ok && Math.abs(r.f / 440 - 1) < .01 && r.ec.every(e => Math.abs(e) <= 10), r)
    }
    // 2. Bande : la hauteur suit la vitesse, sans repliement.
    let r = await p.evaluate(async () => { const { go, sin, freq, bips, place, rms } = window.T, a = await go(sin(6, 440), { speed: 1.5 }), b = await go(bips(12), { speed: 1.5 }), al = await go(sin(4, 15000), { speed: 2 }), ec = []; for (let k = .5; k < 11; k++) ec.push((place(b[0], k / 1.5, .2) - k / 1.5) * 1000); return { f: freq(a[0], 660), n: a[0].length, ec, al: rms(al[0], .5, 1.5) } })
    check('vitesse ×1,5 sans correction : 660 Hz, bips à leur place, aigus repliés supprimés', Math.abs(r.f / 660 - 1) < .003 && r.n === 192000 && r.ec.every(e => Math.abs(e) < 1) && r.al < .002, r)
    // 3. Transposition.
    for (const st of [-12, -5, 4, 12]) {
      r = await p.evaluate(async st => { const { go, sin, freq, bips, place } = window.T, a = await go(sin(5, 440), { pitch: st }), b = await go(bips(8), { pitch: st }), ec = []; for (let k = .5; k < 7; k++) ec.push((place(b[0], k, .2) - k) * 1000); return { f: freq(a[0], 440 * 2 ** (st / 12)), n: a[0].length, ec } }, st)
      const f = 440 * 2 ** (st / 12)
      check(`transposition ${st} demi-tons : ${r.f.toFixed(1)} Hz pour ${f.toFixed(1)}, durée exacte, bips en place`, Math.abs(r.f / f - 1) < .01 && r.n === 240000 && r.ec.every(e => Math.abs(e) <= 10), r)
    }
    r = await p.evaluate(async () => { const { go, sin, freq } = window.T, a = await go(sin(6, 440), { speed: 1.5, pitch: 2 }); return { f: freq(a[0], 740), n: a[0].length } })
    check('vitesse ×1,5 et +2 demi-tons ensemble', Math.abs(r.f / (660 * 2 ** (2 / 12)) - 1) < .01 && r.n === 192000, r)
    // 4. À l'envers.
    r = await p.evaluate(async () => { const { go, bips, place } = window.T, src = bips(5, .25), b = await go(src, { reverse: true }), c = await go(src, { reverse: true, speed: 2, keepPitch: true }); return { a: [.7, 1.7, 2.7, 3.7, 4.7].map(k => (place(b[0], k, .2) - k) * 1000), c: [.35, .85, 1.35, 1.85].map(k => (place(c[0], k, .15) - k) * 1000), n: [b[0].length, c[0].length], src: src[Math.round(.25 * 48000) + 100] !== 0 } })
    check('inversion, seule puis avec étirement ; source intacte', r.a.every(e => Math.abs(e) < 1) && r.c.every(e => Math.abs(e) <= 10) && r.n[0] === 240000 && r.n[1] === 120000 && r.src, r)
    // 5. Vitesse variable : la position suit la rampe.
    r = await p.evaluate(async () => {
      const { processAudio } = await import('/src/engine/dsp.ts'), M = await import('/src/model.ts'), { bips, place } = window.T, ramp = [{ u: 0, s: 1 }, { u: .5, s: 3 }, { u: 1, s: 1 }], c = { dur: 6, speed: 1, ramp }, span = M.sourceSpan(c), src = bips(Math.ceil(span)).slice(0, Math.round(span * 48000)), res = {}
      for (const keepPitch of [false, true]) { const o = await processAudio([src, src.slice()], { speed: 1, keepPitch, pitch: 0, reverse: false, denoise: 0, dur: 6, ramp }), ec = []; for (let t = .5; t < span - .2; t++) { let lo = 0, hi = 6; for (let j = 0; j < 40; j++) { const m = (lo + hi) / 2; if (M.sourceAdvance(c, m) < t) lo = m; else hi = m } ec.push((place(o[0], lo, .12) - lo) * 1000) } res[keepPitch] = ec; res.n = o[0].length }
      return res
    })
    check('rampe ×1 → ×3 → ×1 : bips au moment calculé, avec et sans correction de hauteur', r.n === 288000 && r.false.every(e => Math.abs(e) < 2) && r.true.every(e => Math.abs(e) <= 10), r)
    // Mesures dans le worker : mêmes réponses que sur place.
    r = await p.evaluate(async () => { const { measure } = await import('/src/engine/dsp.ts'), A = await import('/src/engine/analysis.ts'), { bips } = window.T, x = [bips(20), bips(20)], [b, s, l] = await Promise.all([measure.beats(x), measure.silences(x, { pad: 0 }), measure.loudness(x)]); return { bpm: b.bpm, n: s.length, ok: JSON.stringify([b, s, l.lufs]) === JSON.stringify([A.detectBeats(x), A.detectSilences(x, { pad: 0 }), A.loudness(x)]) } })
    check('mesures dans le worker identiques au calcul direct', r.ok && r.n > 15, r)
    // 6. Débruitage.
    if (!parole) console.log('     débruitage : pas de voix de synthèse ici, partie sautée')
    else {
      r = await p.evaluate(async () => {
        const { go, voix, rms, R } = window.T, N = voix.length, bruit = new Float32Array(N); let z = 0, seed = 7
        for (let i = 0; i < N; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; z = .7 * z + (seed / 0x40000000 - 1) * .02; bruit[i] = z }
        const sale = voix.map((v, i) => v + bruit[i]), t0 = performance.now(), un = await go(sale, { denoise: 1 }), ms = performance.now() - t0, demi = await go(sale, { denoise: .5 })
        // Alignement : corrélation avec la voix propre autour de zéro, puis ressemblance.
        let best = [-1, 0]; for (let d = -480; d <= 480; d++) { let c = 0, x = 0, y = 0; for (let i = R; i < N - R; i += 7) { c += voix[i] * un[0][i + d]; x += voix[i] ** 2; y += un[0][i + d] ** 2 } const k = c / Math.sqrt(x * y); if (k > best[0]) best = [k, d] }
        const db = (a, b) => 20 * Math.log10(a / b)
        return { n: un[0].length - N, silence: db(rms(un[0], .3, .9), rms(sale, .3, .9)), demi: db(rms(demi[0], .3, .9), rms(sale, .3, .9)), voix: db(rms(un[0], 1, N / R - 1), rms(voix, 1, N / R - 1)), best, vite: N / R / (ms / 1000) }
      })
      check(`débruitage : ${r.silence.toFixed(0)} dB sur le bruit seul (${r.demi.toFixed(0)} dB à mi-dose), voix gardée à ${r.voix.toFixed(1)} dB, ressemblance ${r.best[0].toFixed(3)}, décalage ${r.best[1]} éch.`, r.n === 0 && r.silence < -12 && r.demi < -9 && r.demi > -14 && Math.abs(r.voix) < 2 && r.best[0] > .93 && Math.abs(r.best[1]) <= 2, r)
      r = await p.evaluate(async () => {
        const { processAudio } = await import('/src/engine/dsp.ts'), { voix, R } = window.T, L = 45 * R, a = new Float32Array(L), b = new Float32Array(L)
        for (let i = 0; i < L; i++) { a[i] = voix[i % voix.length] * .8; b[i] = voix[(i + 30000) % voix.length] * .5 }
        let tic = 0, trou = 0, last = performance.now(); const timer = setInterval(() => { const t = performance.now(); trou = Math.max(trou, t - last); last = t; tic++ }, 10)
        const t0 = performance.now(), o = await processAudio([a, b], { speed: 1, keepPitch: false, pitch: 0, reverse: false, denoise: 1, dur: 45 }), ms = performance.now() - t0
        clearInterval(timer)
        const k = (x, y, s, e) => { let c = 0, p = 0, q = 0; for (let i = s; i < e; i++) { c += x[i] * y[i]; p += x[i] ** 2; q += y[i] ** 2 } return c / Math.sqrt(p * q || 1) }
        return { ms, trou, l: k(a, o[0], 19.5 * R, 20.5 * R), r: k(b, o[1], 39.5 * R, 40.5 * R), g: k(a, o[0], 5 * R, 15 * R) }
      })
      check(`45 s en stéréo : ${(r.ms / 1000).toFixed(1)} s de calcul partagé, interface libre (blocage max ${r.trou.toFixed(0)} ms), raccords de tranches fidèles`, r.l > .9 && r.r > .9 && r.trou < 200, r)
    }
  }, '/tests/browser/media/bleu.png')
} finally { fs.rmSync(dir, { recursive: true, force: true }) }
