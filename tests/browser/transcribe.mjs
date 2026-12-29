/**
 * Sous-titres automatiques de bout en bout : vraie voix, vrai modèle (tiny), vrai navigateur.
 * Télécharge environ 46 Mo (ou 67 Mo avec une carte graphique) ; RACCORD_WHISPER=dossier sert des fichiers déjà là.
 *   node tests/browser/transcribe.mjs [wasm|webgpu]   (wasm par défaut, comme dans l'appli pour ce modèle)
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { withPage, check } from './lib.mjs'
if (process.platform !== 'win32') { console.log('Voix de synthèse absente hors de Windows : essai sauté.'); process.exit(0) }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raccord-')), local = process.env.RACCORD_WHISPER, want = process.argv[2] ?? 'wasm'
const FR = 'Bonjour et bienvenue. Aujourd\'hui, nous allons monter une petite vidéo de vacances au bord de la mer.', EN = 'Hello and welcome. Today we are going to edit a short holiday video by the sea.'
/** Page neutre : seul le module essayé est chargé. */
const VIDE = '/tests/browser/media/bleu.png'
/** Voix Windows, avec l'instant réel de chaque mot. */
function voix(nom, langue, texte) {
  const f = path.join(dir, nom + '.wav'), s = path.join(dir, nom + '.ps1')
  fs.writeFileSync(s, '\ufeff' + `Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like '${langue}*' } | Select-Object -First 1
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) } else { exit 3 }
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile('${f}', $f)
$s.add_SpeakProgress({ param($o, $e) [Console]::Out.WriteLine($e.AudioPosition.TotalSeconds.ToString([Globalization.CultureInfo]::InvariantCulture)) })
$s.Speak('${texte.replace(/'/g, "''")}')
$s.Dispose()`)
  // Windows compte ces positions en 16 kHz, quel que soit le format demandé.
  const t = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', s], { encoding: 'utf8' }).trim().split(/\s+/).map(Number)
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 })
  return { t: t.map(x => x / 3), pcm: b.toString('base64'), dur: b.length / 4 / 48000 }
}
const mots = s => s.toLowerCase().replace(/[’']/g, "'").replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean)
/** Distance d'édition entre deux suites de mots, rapportée à la longueur attendue. */
function wer(a, b) { const d = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const q = d[j]; d[j] = Math.min(q + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q } } return d[b.length] / a.length }
try {
  const fr = voix('fr', 'fr', FR), en = voix('en', 'en', EN)
  await withPage(5252, async p => {
    p.setDefaultTimeout(0)
    let distant = 0, coupe = false, autres = []
    await p.context().route(/^https?:\/\/(?!localhost)/, async r => {
      const u = r.request().url(), m = /huggingface\.co\/onnx-community\/(whisper-tiny_timestamped|silero-vad)\/resolve\/main\/([^?]+)/.exec(u)
      if (!m) { if (!/huggingface\.co|hf\.co/.test(u)) autres.push(u); return local ? r.abort() : r.continue() }
      distant++
      if (coupe) { return r.abort('internetdisconnected') }
      if (!local) return r.continue()
      const f = path.join(local, m[1] === 'silero-vad' ? 'vad' : '.', m[2])
      return fs.existsSync(f) ? r.fulfill({ path: f, headers: { 'access-control-allow-origin': '*', 'content-length': String(fs.statSync(f).size) } }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })
    })
    await p.reload()
    await p.evaluate(async ([fr, en, device]) => {
      const T = window.T = await import('/src/engine/transcribe.ts'), { to16k } = await import('/src/engine/analysis.ts'), dec = s => new Float32Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer)
      window.S = { T, device, fr: to16k(dec(fr)), en: to16k(dec(en)), go: async (pcm, o) => { const steps = [], t0 = performance.now(); let last = -1, mono = true; const r = await T.transcribe(pcm, { model: 'tiny', device, ...o }, { onProgress: p => { if (!steps.includes(p.step)) { steps.push(p.step); last = -1 } if (p.x < last - 1e-9) mono = false; last = p.x } }); return { ...r, steps, mono, ms: performance.now() - t0 } } }
    }, [fr.pcm, en.pcm, want])
    // 1. Hors ligne avant tout téléchargement : message clair.
    await p.context().setOffline(true)
    let r = await p.evaluate(() => window.S.go(window.S.fr, {}).catch(e => ({ code: e.code, m: e.message })))
    check('hors ligne au premier usage : explication claire', r.code === 'offline' && /connexion|connection/.test(r.m), r)
    await p.context().setOffline(false)
    coupe = true
    r = await p.evaluate(() => window.S.go(window.S.fr, {}).catch(e => ({ code: e.code, m: e.message })))
    check('réseau présent mais site injoignable : même explication', r.code === 'offline', r)
    coupe = false; distant = 0
    const info = await p.evaluate(() => window.S.T.modelInfo('tiny'))
    console.log(`     calcul : ${want}, ${(info.bytes / 1e6).toFixed(0)} Mo à télécharger, ${local ? 'fichiers locaux' : 'réseau'}`)
    check('modèle annoncé comme absent', info.ready === false && info.device === 'wasm', info)
    // 2. Français, langue trouvée toute seule, un horodatage par mot.
    const juge = (nom, r, texte, ref, dur) => {
      const a = mots(texte), b = mots(r.words.map(w => w.w).join(' ')), e = wer(a, b)
      console.log(`     « ${r.words.map(w => w.w).join(' ')} » (${r.lang}, ${(r.ms / 1000).toFixed(1)} s)`)
      // Chaque mot retrouvé doit commencer près de son instant réel.
      const ec = []; let k = 0; a.forEach((w, i) => { const j = b.indexOf(w, k); if (j >= 0 && j < k + 3 && ref.length === a.length) { ec.push(Math.abs(r.words[j]?.t - ref[i])); k = j + 1 } }); ec.sort((x, y) => x - y)
      check(`${nom} : ${Math.round((1 - e) * 100)} % des mots exacts, écart médian ${(ec[ec.length >> 1] * 1000).toFixed(0)} ms, 90 % sous ${(ec[Math.floor(ec.length * .9)] * 1000).toFixed(0)} ms (${ec.length} mots)`, e <= .25 && ec.length > a.length * .6 && ec[ec.length >> 1] < .15 && ec[Math.floor(ec.length * .9)] < .4 && r.words.every((w, i) => w.d > 0 && w.t + w.d <= dur + .1 && (!i || w.t >= r.words[i - 1].t)), { b, ref, t: r.words.map(w => [w.w, w.t, w.d]) })
    }
    const t0 = Date.now()
    r = await p.evaluate(() => window.S.go(window.S.fr, {}))
    console.log(`     premier usage : ${((Date.now() - t0) / 1000).toFixed(0)} s, ${distant} fichiers distants, étapes ${r.steps.join(' > ')}`)
    check('langue détectée : français ; progression croissante', r.lang === 'fr' && r.mono && r.steps[0] === 'download' && r.steps.at(-1) === 'listen', [r.lang, r.steps, r.mono])
    juge('français', r, FR, fr.t, fr.dur)
    // 3. Ensuite, tout marche hors ligne, même après avoir fermé le worker.
    coupe = true
    if (want === 'wasm') check('modèle gardé sur l’appareil', (await p.evaluate(() => window.S.T.modelInfo('tiny'))).ready)
    r = await p.evaluate(async () => { const c = new AbortController(), q = window.S.T.transcribe(window.S.en, { model: 'tiny', device: window.S.device }, { signal: c.signal, onProgress: p => { if (p.step === 'listen') c.abort() } }); return q.then(() => 'fini', e => e.name) })
    check('annulation en plein calcul', r === 'AbortError', r)
    r = await p.evaluate(() => window.S.go(window.S.en, {}))
    check('site injoignable, modèle en cache : anglais détecté et transcrit', r.lang === 'en' && r.steps.at(-1) === 'listen', [r.lang, r.steps])
    juge('anglais', r, EN, en.t, en.dur)
    // 4. Long fichier avec des blancs, du bruit et deux phrases : rien d'inventé dans les vides.
    r = await p.evaluate(async () => {
      const { S } = window, n = 16000 * 75, x = new Float32Array(n); let z = 0
      for (let i = 0; i < n; i++) { z = .9 * z + (Math.random() - .5) * .004; x[i] = z }
      const at = [3, 24, 58]; for (const t of at) for (let i = 0; i < S.fr.length; i++) x[t * 16000 + i] += S.fr[i]
      return { ...(await S.go(x, { lang: 'fr' })), at, dur: S.fr.length / 16000 }
    })
    const hors = r.words.filter(w => !r.at.some(t => w.t >= t - .3 && w.t + w.d <= t + r.dur + .3))
    check(`75 s avec de longs blancs : ${r.words.length} mots en ${(r.ms / 1000).toFixed(1)} s, aucun dans les vides, trois reprises à leur place`, !hors.length && r.at.every(t => { const w = r.words.find(w => w.t > t - .4); return w && Math.abs(w.t - t) < .5 }) && r.words.filter(w => /^m[eè]r/i.test(w.w)).length === 3 && r.words.length > 40 && r.words.length < 62, { hors, w: r.words.map(w => [w.w, w.t]) })
    // 5. Bruit et musique sans voix : pas un mot.
    r = await p.evaluate(async () => { const x = new Float32Array(16000 * 20); for (let i = 0; i < x.length; i++) x[i] = .1 * Math.sin(i * 2 * Math.PI * 220 / 16000) * (1 + Math.sin(i / 4000)) + .05 * (Math.random() - .5); return window.S.go(x, { lang: 'fr' }) })
    check('aucune voix : aucun mot', r.words.length === 0, r.words)
    // 6. Traduction vers l'anglais.
    r = await p.evaluate(() => window.S.go(window.S.fr, { lang: 'fr', translate: true }))
    console.log(`     traduction : « ${r.words.map(w => w.w).join(' ')} »`)
    check('traduction en anglais, mots datés', r.lang === 'en' && r.words.length > 8 && /\b(the|we|video|holiday|vacation|sea)\b/i.test(r.words.map(w => w.w).join(' ')) && r.words.at(-1).t < fr.dur, r.words)
    check('moteur servi par l’appli, aucun autre site contacté', autres.length === 0, autres)
  }, VIDE)
} finally { fs.rmSync(dir, { recursive: true, force: true }) }
