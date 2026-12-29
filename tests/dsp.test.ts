/** Mesures, synthèse et découpage du son : signaux connus, réponses connues. */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Pcm, detectBeats, detectSilences, gainFor, loudness, peak, to16k } from '../src/engine/analysis.ts'
import { processAudio } from '../src/engine/dsp.ts'
import { SFX, SFX_CATS, toWav } from '../src/engine/sfx.ts'
import { TranscribeError, human } from '../src/engine/transcribe.ts'
import { assemble, clean, looping, pack, spread, toSource } from '../src/engine/transcribe.worker.ts'

const R = 48000
const sine = (dur: number, f: number, a: number) => Float32Array.from({ length: Math.round(dur * R) }, (_, i) => a * Math.sin(2 * Math.PI * f * i / R))
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1
const rms = (d: Float32Array, a = 0, b = d.length) => { let s = 0; for (let i = a; i < b; i++) s += d[i] ** 2; return Math.sqrt(s / (b - a)) }
/** Batterie : grosse caisse sur 1 (forte) et 3, claire sur 2 et 4, charley entre les temps. */
function groove(bpm: number, off: number, dur: number) {
  const d = new Float32Array(dur * R), T = 60 / bpm, r = dice(5), add = (t: number, f: (t: number) => number) => { const a = Math.round(t * R); for (let i = 0; i < 0.15 * R && a + i < d.length; i++) d[a + i] += f(i / R) }
  for (let i = 0; i < d.length; i++) d[i] = r() * 0.004
  const kick = (g: number) => (t: number) => g * Math.sin(2 * Math.PI * (50 * t + 4 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 18)
  for (let k = 0; off + k * T < dur; k++) { add(off + k * T, k % 4 === 0 ? kick(0.7) : k % 4 === 2 ? kick(0.35) : t => 0.3 * r() * Math.exp(-t * 25)); add(off + (k + 0.5) * T, t => 0.05 * r() * Math.exp(-t * 80)) }
  return d
}

describe('rythme', () => {
  it.each([[84, 0.3], [97.3, 0.31], [120, 0], [128, 0.2], [140, 0.1]])('%s BPM retrouvé à ±1, temps à ±15 ms, premier temps juste', (bpm, off) => {
    const b = detectBeats([groove(bpm, off, 24), groove(bpm, off, 24)]), T = 60 / bpm
    expect(Math.abs(b.bpm - bpm)).toBeLessThan(1)
    for (const t of b.beats) expect(Math.abs((t - off) / T - Math.round((t - off) / T)) * T).toBeLessThan(0.015)
    expect(new Set(b.strong.map(t => ((Math.round((t - off) / T) % 4) + 4) % 4))).toEqual(new Set([0]))
    expect(b.sure).toBeGreaterThan(0.6)
  }, 20000)
  it('un bruit n’a pas de rythme sûr ; un son trop court ne donne rien', () => {
    const r = dice(3)
    expect(detectBeats(Float32Array.from({ length: 10 * R }, () => r() * 0.2)).sure).toBeLessThan(0.3)
    expect(detectBeats(new Float32Array(R)).beats).toEqual([])
    expect(detectBeats(new Float32Array(10 * R)).beats).toEqual([])
  }, 20000)
})

describe('blancs', () => {
  /** « Parole » : son modulé, sur un bruit de fond réglable. */
  const talk = (parts: [number, number][], dur: number, floor: number) => { const r = dice(9), d = Float32Array.from({ length: dur * R }, () => r() * floor); for (const [a, b] of parts) for (let i = a * R; i < b * R; i++) d[Math.round(i)] += 0.2 * Math.sin(2 * Math.PI * 180 * i / R) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * i / R)) + 0.05 * Math.sin(2 * Math.PI * 1900 * i / R); return d }
  const parts: [number, number][] = [[0.5, 2.2], [3.4, 5], [5.3, 8.1], [10, 11.25]]
  it.each([[0.0005, 'pièce calme'], [0.01, 'pièce bruyante']])('trouvés à ±50 ms (bruit %s, %s)', floor => {
    const s = detectSilences(talk(parts, 12, floor), { min: 0.4, pad: 0 }), want = [[0, 0.5], [2.2, 3.4], [8.1, 10], [11.25, 12]]
    expect(s.length).toBe(want.length)
    s.forEach((x, i) => { expect(Math.abs(x.a - want[i][0])).toBeLessThan(0.05); expect(Math.abs(x.b - want[i][1])).toBeLessThan(0.05) })
  })
  it('marges, durée minimale, silence complet, clic isolé', () => {
    const d = talk(parts, 12, 0.0005), s = detectSilences([d, d], { min: 1.5, pad: 0.2 })
    expect(s.length).toBe(1)
    expect(s[0].a).toBeCloseTo(8.3, 1); expect(s[0].b).toBeCloseTo(9.8, 1)
    expect(detectSilences(new Float32Array(3 * R))).toEqual([{ a: 0, b: 3 }])
    for (let i = 0; i < 480; i++) d[9 * R + i] += 0.3 * Math.sin(i / 3)
    expect(detectSilences(d, { min: 1.5, pad: 0 }).length).toBe(1)
  })
})

describe('volume perçu', () => {
  // Signaux de contrôle de l'EBU (Tech 3341, cas 1 à 3).
  it('sinus de référence et passages faibles écartés', () => {
    const a = 10 ** (-23 / 20), s = sine(20, 1000, a), q = sine(10, 1000, 10 ** (-36 / 20)), mix = new Float32Array(40 * R)
    mix.set(q); mix.set(s, 10 * R); mix.set(q, 30 * R)
    expect(Math.abs(loudness([s, s]) + 23)).toBeLessThan(0.1)
    expect(Math.abs(loudness([sine(20, 1000, 10 ** (-33 / 20)), sine(20, 1000, 10 ** (-33 / 20))]) + 33)).toBeLessThan(0.1)
    expect(Math.abs(loudness([mix, mix]) + 23)).toBeLessThan(0.2)
    expect(loudness(new Float32Array(R))).toBe(-Infinity)
  })
  it.skipIf(spawnSync('ffmpeg', ['-version']).status !== 0)('à ±0,5 LU de FFmpeg (ebur128) sur batterie, nappe et bruit', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raccord-'))
    try {
      for (const id of ['loop-club', 'loop-piano', 'rain', 'thunder']) {
        const x = SFX.find(s => s.id === id)!.make(), f = path.join(dir, id + '.wav')
        fs.writeFileSync(f, Buffer.from(await toWav(x).arrayBuffer()))
        const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
        expect(Math.abs(loudness(x) - +/I:\s+(-?[\d.]+)/.exec(log.slice(log.lastIndexOf('Summary')))![1])).toBeLessThan(0.5)
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }, 30000)
  it('gain vers une cible, borné par la crête', () => {
    const s = sine(5, 1000, 0.05), g = gainFor(-16, loudness([s, s]))
    const y = s.map(v => v * g)
    expect(loudness([y, y])).toBeCloseTo(-16, 1)
    expect(gainFor(-6, -20, 0.8) * 0.8).toBeCloseTo(10 ** (-1 / 20), 3)
    expect(gainFor(-16, -Infinity)).toBe(1)
  })
  it('16 kHz : la voix passe, les aigus ne se replient pas', () => {
    const v = to16k([sine(1, 1000, 0.5), sine(1, 1000, 0.5)]), h = to16k(sine(1, 12000, 0.5) as Pcm)
    expect(v.length).toBe(16000); expect(rms(v, 1000, 15000)).toBeCloseTo(0.5 / Math.SQRT2, 2); expect(rms(h, 1000, 15000)).toBeLessThan(0.001)
  })
})

describe('traitement sans navigateur', () => {
  const base = { speed: 1, keepPitch: false, pitch: 0, reverse: false, denoise: 0 }
  it.each([[{ speed: 1.37, keepPitch: true }], [{ speed: 0.6 }], [{ pitch: 3 }], [{ denoise: 0.7 }], [{ reverse: true, speed: 2, keepPitch: true, pitch: -2, denoise: 1 }]])('durée exacte et valeurs finies : %o', async o => {
    const s = sine(2.5, 300, 0.4), dur = 2.5 / ((o as { speed?: number }).speed ?? 1), out = await processAudio([s, s.slice()], { ...base, ...o, dur })
    for (const d of out) { expect(d.length).toBe(Math.round(dur * R)); expect(d.every(Number.isFinite)).toBe(true) }
    expect(s[100]).toBeCloseTo(0.4 * Math.sin(2 * Math.PI * 300 * 100 / R), 5)
  }, 20000)
  it('extrêmes : ×0,05 et ×20, son d’un seul échantillon', async () => {
    const s = sine(1, 300, 0.4)
    for (const [speed, keepPitch] of [[0.05, true], [20, true], [20, false], [0.05, false]] as const) { const [l] = await processAudio([s, s], { ...base, speed, keepPitch, dur: 1 / speed }); expect(l.length).toBe(Math.round(R / speed)); expect(l.every(Number.isFinite)).toBe(true) }
    expect((await processAudio([new Float32Array(1), new Float32Array(1)], { ...base, reverse: true, dur: 0 }))[0].length).toBe(1)
  }, 30000)
})

describe('bruitages', () => {
  it('fiches complètes et uniques', () => {
    expect(new Set(SFX.map(s => s.id)).size).toBe(SFX.length)
    for (const s of SFX) { expect(SFX_CATS.some(c => c.id === s.cat)).toBe(true); expect(s.fr && s.en).toBeTruthy(); expect(!!s.bpm).toBe(s.cat === 'loop') }
  })
  it.each(SFX.map(s => [s.id, s] as const))('%s : durée, crête à -3 dB, bords sans clic', (_, s) => {
    const x = s.make()
    expect(x.length === 1 || x.length === 2).toBe(true)
    for (const d of x) { expect(d.length).toBe(Math.round(s.dur * R)); expect(d.every(Number.isFinite)).toBe(true); expect(Math.abs(d[0])).toBeLessThan(0.002); expect(Math.abs(d[d.length - 1])).toBeLessThan(0.002); expect(Math.abs(d.reduce((a, v) => a + v, 0) / d.length)).toBeLessThan(0.002) }
    expect(20 * Math.log10(peak(x))).toBeCloseTo(-3, 1)
    if (s.bpm) expect(s.dur * s.bpm / 60).toBeCloseTo(16, 6)
  }, 20000)
  it('les boucles rythmiques tiennent leur tempo, une fois mises bout à bout', () => {
    for (const id of ['loop-lofi', 'loop-club', 'loop-perc']) { const s = SFX.find(x => x.id === id)!, [d] = s.make(), two = new Float32Array(d.length * 2); two.set(d); two.set(d, d.length); const { bpm } = detectBeats(two), oct = [0.5, 1, 2].map(k => Math.abs(bpm / k - s.bpm!)); expect(Math.min(...oct)).toBeLessThan(1) }
  }, 30000)
  it('fichier WAV correct', async () => {
    const b = toWav([sine(0.1, 440, 0.5), sine(0.1, 440, 1.5)]), v = new DataView(await b.arrayBuffer())
    expect(b.type).toBe('audio/wav'); expect(v.byteLength).toBe(44 + 4800 * 4); expect(v.getUint32(24, true)).toBe(R); expect(v.getUint16(22, true)).toBe(2)
    let m = 0
    for (let i = 46; i < v.byteLength; i += 4) m = Math.max(m, Math.abs(v.getInt16(i, true)))
    expect(m).toBeGreaterThan(32000)
  })
})

describe('sous-titres', () => {
  const quiet = (_a: number, b: number) => b - 1
  it('fenêtres de 28 s au plus, silences raccourcis, temps retrouvés', () => {
    const w = pack([{ a: 1, b: 6 }, { a: 6.5, b: 12 }, { a: 40, b: 52 }, { a: 60, b: 130 }], quiet)
    for (const p of w) { const l = p[p.length - 1]; expect(l.at + l.b - l.a).toBeLessThanOrEqual(28) }
    expect(w[0]).toEqual([{ at: 0, a: 1, b: 12 }, { at: 11.6, a: 40, b: 52 }])
    expect(toSource(w[0], 5)).toBe(6); expect(toSource(w[0], 12.6)).toBe(41); expect(toSource(w[0], 11.3)).toBe(40)
    // Aucune parole perdue ni doublée.
    expect(w.flat().reduce((s, p) => s + p.b - p.a, 0)).toBeCloseTo(11 + 12 + 70, 6)
    expect(pack([], quiet)).toEqual([])
  })
  it('mots assemblés, ponctuation française comprise', () => {
    const c = [' Aujourd', '\'hui', ',', ' tu', ' viens', ' ?', ' «', ' Oui', ' »'].map((text, i) => ({ text, t: i, d: 0.5 }))
    expect(assemble(c, 'fr').map(w => w.w)).toEqual(['Aujourd\'hui,', 'tu', 'viens\u00a0?', '«\u00a0Oui\u00a0»'])
    expect(assemble([{ text: '今', t: 0, d: 1 }, { text: '日', t: 1, d: 1 }], 'ja').length).toBe(2)
  })
  it('répétitions en boucle et génériques fantômes retirés, sans toucher aux vraies phrases', () => {
    const mk = (s: string) => s.split(' ').map((w, i) => ({ w, t: i * 0.3, d: 0.25 })), v = [{ a: 0, b: 60 }], txt = (s: string) => clean(mk(s), v).map(w => w.w).join(' ')
    expect(txt('On part demain. ' + 'Je ne sais pas. '.repeat(9).trim())).toBe('On part demain. Je ne sais pas.')
    expect(txt('Non, non, non, je reste.')).toBe('Non, non, non, je reste.')
    expect(txt('À bientôt. Sous-titres réalisés par la communauté d\'Amara.org')).toBe('À bientôt.')
    expect(txt('Le sous-titre est trop long.')).toBe('Le sous-titre est trop long.')
    expect(looping(Array.from({ length: 60 }, (_, i) => i % 5))).toBe(true)
    expect(looping(Array.from({ length: 60 }, (_, i) => i))).toBe(false)
  })
  it('un mot ne déborde pas sur le silence ; les temps avancent toujours', () => {
    const w = clean([{ w: 'un', t: 0.2, d: 0.5 }, { w: 'deux', t: 0.7, d: 2.6 }, { w: 'trois', t: 3.3, d: 0 }], [{ a: 0.2, b: 1 }, { a: 3, b: 4 }])
    expect(w[1].t).toBe(3); expect(w[2].t).toBeGreaterThanOrEqual(w[1].t + w[1].d - 1e-6); expect(w.every(x => x.d > 0)).toBe(true)
  })
  it('traduction répartie sur les mots', () => { const s = spread(' We are here', 2, 5); expect(s[0].t).toBe(2); expect(s[2].t + s[2].d).toBeCloseTo(5, 6) })
  it('erreurs expliquées', () => {
    expect(human('RangeError: Array buffer allocation failed', 1e6, true).code).toBe('memory')
    const o = human('TypeError: Failed to fetch', 45.8e6, false)
    expect(o).toBeInstanceOf(TranscribeError); expect(o.code).toBe('offline'); expect(o.message).toContain('46')
    expect(human('boum', 1, true).code).toBe('failed')
  })
})
