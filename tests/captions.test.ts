import { describe, expect, it } from 'vitest'
import { type Cue, LINES, SHORT, cleanWords, decodeText, fromClips, parseAss, parseCaptions, parseSrt, parseTime, parseVtt, refitWords, replaceInClips, replaceInCues, shiftClips, shiftCues, timeWords, toAss, toCaptions, toClips, toSrt, toVtt, wrapCaption } from '../src/engine/captions.ts'

const CUES: Cue[] = [
  { t: 0.5, d: 2.25, text: 'Bonjour à tous.' },
  { t: 3, d: 1.999, text: 'Deux lignes :\n« la seconde », voilà.' },
  { t: 3725.04, d: 2, text: '- Ça va ?\n- Oui, & toi <3 ?' },
]
/** Un mot toutes les 0,3 s ; « | » marque un silence d'une seconde. */
const say = (s: string, d = 0.3) => { let t = 0; return s.split(' ').flatMap(w => { if (w === '|') { t += 1; return [] } const o = { t: Math.round(t * 1000) / 1000, d: d - 0.02, w }; t += d; return [o] }) }

describe('formats', () => {
  it('aller-retour SRT, VTT et ASS', () => {
    expect(parseSrt(toSrt(CUES))).toEqual(CUES)
    expect(parseVtt(toVtt(CUES))).toEqual(CUES)
    const back = parseAss(toAss(CUES))
    expect(back.map(c => c.text)).toEqual(CUES.map(c => c.text))
    back.forEach((c, i) => { expect(c.t).toBeCloseTo(CUES[i].t, 1); expect(c.d).toBeCloseTo(CUES[i].d, 1) })
  })
  it('lit toutes les écritures du temps', () => {
    expect(parseTime('01:02:03,456')).toBeCloseTo(3723.456); expect(parseTime('02:03.4')).toBeCloseTo(123.4)
    expect(parseTime('3,5')).toBe(3.5); expect(parseTime('0:00:01:500')).toBeCloseTo(1.5); expect(parseTime('abc')).toBeNaN()
  })
  it('SRT sale : BOM, CRLF, points, heures absentes, balises, numéros absents, lignes vides', () => {
    const src = '\ufeff1\r\n00:00:01.000 --> 00:00:02.500 X1:10 Y1:20\r\n<i>Salut</i> <font color="#fff">toi</font>\r\n\r\n00:03,2 -> 00:04,1\r\n{\\an8}Sans numéro &amp; sans heure\r\n\r\nsuite après un blanc\r\n\r\n7\r\n00:00:05,000-->00:00:06,000\r\n2024\r\n\r\n8\r\n00:00:07,000 --> 00:00:08,000\r\n\r\n9\r\n00:00:09,000 --> 00:00:10,000\r\n3 < 5 et 6 > 2\r\n'
    expect(parseSrt(src)).toEqual([
      { t: 1, d: 1.5, text: 'Salut toi' }, { t: 3.2, d: 0.9, text: 'Sans numéro & sans heure\nsuite après un blanc' }, { t: 5, d: 1, text: '2024' }, { t: 9, d: 1, text: '3 < 5 et 6 > 2' },
    ])
  })
  it('remet dans l’ordre et supprime les chevauchements', () => {
    const c = parseSrt('2\n00:00:03,000 --> 00:00:06,000\nB\n\n1\n00:00:01,000 --> 00:00:04,000\nA\n\n3\n00:00:05,000 --> 00:00:05,000\nC\n\n4\n00:00:03,000 --> 00:00:04,000\nB bis\n')
    expect(c.map(x => x.text)).toEqual(['A', 'B\nB bis', 'C'])
    for (let i = 1; i < c.length; i++) expect(c[i - 1].t + c[i - 1].d).toBeLessThanOrEqual(c[i].t + 1e-6)
    expect(c.every(x => x.d > 0)).toBe(true)
  })
  it('VTT : en-tête, notes, réglages, voix et mots horodatés', () => {
    const c = parseVtt('WEBVTT - titre\nKind: captions\n\nNOTE rien\nà lire\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:03.000 align:start position:0%\n<v Lea>Bonjour<00:00:01.500><c> tout</c><00:00:02.000><c> le monde</c>\n')
    expect(c).toHaveLength(1)
    expect(c[0].text).toBe('Bonjour tout le monde')
    expect(c[0].words).toEqual([{ t: 1, d: 0.5, w: 'Bonjour' }, { t: 1.5, d: 0.5, w: 'tout' }, { t: 2, d: 1, w: 'le monde' }])
  })
  it('ASS : virgules, retours, karaoké, dessins ignorés', () => {
    const c = parseAss('[Script Info]\r\n[Events]\r\nFormat: Layer, Start, End, Style, Text\r\nDialogue: 0,0:00:01.00,0:00:03.00,Default,{\\i1}Un, deux{\\i0}\\Ntrois\r\nComment: 0,0:00:01.00,0:00:03.00,Default,non\r\nDialogue: 0,0:00:04.00,0:00:06.00,Default,{\\k50}Ka{\\k50}ra {\\k100}oké\r\nDialogue: 0,0:00:07.00,0:00:08.00,Default,{\\p1}m 0 0 l 10 10{\\p0}\r\n')
    expect(c.map(x => x.text)).toEqual(['Un, deux\ntrois', 'Kara oké'])
    expect(c[1].words).toEqual([{ t: 4, d: 1, w: 'Kara' }, { t: 5, d: 1, w: 'oké' }])
  })
  it('reconnaît le format et l’encodage', () => {
    expect(parseCaptions(toVtt(CUES))).toEqual(CUES); expect(parseCaptions('n’importe quoi')).toEqual([])
    const latin = Uint8Array.from('1\n00:00:01,000 --> 00:00:02,000\n\xc9t\xe9\n', c => c.charCodeAt(0))
    expect(parseCaptions(latin)[0].text).toBe('Été')
    const u16 = new Uint8Array([0xff, 0xfe, 0x41, 0, 0xe9, 0]); expect(decodeText(u16).replace('\ufeff', '')).toBe('Aé')
  })
  it('n’écrit jamais de ligne vide ni d’accolade dans le texte', () => {
    expect(toSrt([{ t: 0, d: 1, text: 'a\n\nb\n' }])).toBe('1\n00:00:00,000 --> 00:00:01,000\na\nb\n')
    expect(toAss([{ t: 0, d: 1, text: '{\\b1}x' }])).toContain('(\\b1)x')
    expect(toSrt([{ t: 59.9996, d: 1, text: 'x' }])).toContain('00:01:00,000 -->')
  })
})

describe('découpe', () => {
  const text = 'Bonjour à tous, aujourd’hui on va parler du montage à la table. | Le ruban de collage tient les deux morceaux ensemble, et la coupe se fait en biais pour que le son passe mieux. Voilà. | Merci !'
  const cues = toCaptions(say(text))
  it('respecte 42 caractères, 2 lignes et les durées', () => {
    for (const c of cues) {
      const l = c.text.split('\n')
      expect(l.length).toBeLessThanOrEqual(2)
      for (const x of l) expect(x.length).toBeLessThanOrEqual(42)
      expect(c.d).toBeLessThanOrEqual(LINES.maxDur + 1); expect(c.d).toBeGreaterThanOrEqual(LINES.minDur)
    }
    for (let i = 1; i < cues.length; i++) expect(cues[i - 1].t + cues[i - 1].d).toBeLessThanOrEqual(cues[i].t + 1e-3)
  })
  it('garde tous les mots, dans l’ordre', () => { expect(cues.map(c => c.text).join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/ \|/g, '')) })
  it('coupe aux silences et aux fins de phrase, pas après un article', () => {
    expect(cues[0].text.replace(/\n/g, ' ')).toBe('Bonjour à tous, aujourd’hui on va parler du montage à la table.')
    for (const c of cues) expect(c.text).not.toMatch(/(^|\s)(le|la|les|de|du|à|et)$/m)
  })
  it('mode court pour les vidéos verticales', () => {
    const s = toCaptions(say(text), SHORT)
    for (const c of s) { expect(c.text.split(' ').length).toBeLessThanOrEqual(4); expect(c.text).not.toContain('\n') }
    expect(s.length).toBeGreaterThan(cues.length * 3)
  })
  it('un mot plus long que la ligne, un seul mot, aucun mot', () => {
    expect(toCaptions([])).toEqual([])
    const one = toCaptions([{ t: 2, d: 0.2, w: 'anticonstitutionnellementanticonstitutionnellement' }])
    expect(one).toHaveLength(1); expect(one[0].d).toBeGreaterThanOrEqual(1)
  })
  it('recolle les morceaux d’une reconnaissance vocale', () => {
    const w = cleanWords([{ t: 0, d: 0.2, w: ' L\'' }, { t: 0.2, d: 0.3, w: 'école' }, { t: 0.5, d: 0, w: ',' }, { t: 0.6, d: 0.3, w: ' quoi' }, { t: 0.9, d: 0, w: ' ?' }])
    expect(w.map(x => x.w)).toEqual(['L\'école,', 'quoi\u00a0?'])
  })
  it('écritures sans espaces', () => {
    const c = toCaptions([{ t: 0, d: 0.5, w: '今日' }, { t: 0.5, d: 0.2, w: 'は' }, { t: 0.7, d: 0.5, w: '良い' }, { t: 1.2, d: 0.6, w: '天気' }])
    expect(c[0].text).toBe('今日は良い天気')
  })
  it('reste rapide sur une heure de parole', () => {
    const long = Array.from({ length: 9000 }, (_, i) => ({ t: i * 0.4, d: 0.35, w: i % 11 === 10 ? 'fin.' : 'mot' + (i % 7) })), t0 = performance.now()
    expect(toCaptions(long).length).toBeGreaterThan(500); expect(performance.now() - t0).toBeLessThan(4000)
  })
  it('recompose un texte trop large', () => { const w = wrapCaption('Une phrase bien trop longue pour tenir sur une seule ligne de sous-titre'); expect(w.split('\n')).toHaveLength(2); expect(wrapCaption('Court\net bon')).toBe('Court\net bon') })
})

describe('mots horodatés et texte corrigé', () => {
  const words = say('le chat dort sur la table')
  it('texte intact : correspondance exacte, même avec un retour à la ligne', () => {
    const r = timeWords('le chat dort\nsur la table', words)
    expect(r.map(x => 'le chat dort\nsur la table'.slice(x.a, x.b))).toEqual(['le', 'chat', 'dort', 'sur', 'la', 'table']); expect(r[3].t).toBeCloseTo(0.9)
  })
  it('mot ajouté, retiré ou corrigé : les autres gardent leur temps', () => {
    const a = refitWords('Le gros chat dort sur la chaise', words)
    expect(a.map(x => x.w)).toEqual(['Le', 'gros', 'chat', 'dort', 'sur', 'la', 'chaise'])
    expect(a[2].t).toBeCloseTo(0.3); expect(a[6].t).toBeCloseTo(1.5)
    for (let i = 1; i < a.length; i++) expect(a[i].t).toBeGreaterThanOrEqual(a[i - 1].t)
    expect(refitWords('chat table', words).map(x => x.t)).toEqual([0.3, 1.5]); expect(refitWords('tout autre chose', words)).toHaveLength(3); expect(refitWords('', words)).toEqual([])
  })
})

describe('retouches et clips', () => {
  it('aller-retour avec la timeline', () => {
    const cues = toCaptions(say('un deux trois. | quatre cinq six.')), clips = toClips(cues, { style: { size: 6 } })
    expect(clips.every(c => c.kind === 'text' && c.caption && c.text!.size === 6)).toBe(true)
    expect(clips[1].text!.words![0].t).toBe(0)
    expect(fromClips(clips)).toEqual(cues); expect(fromClips(toClips(CUES))).toEqual(CUES)
  })
  it('décalage global, sans temps négatif', () => {
    const s = shiftCues(CUES, -1); expect(s[0]).toMatchObject({ t: 0, d: 1.75 }); expect(s[1].t).toBe(2)
    expect(shiftCues(CUES, -5)).toHaveLength(1); expect(shiftCues(shiftCues(CUES, 2), -2)).toEqual(CUES)
    const c = shiftClips(toClips(toCaptions(say('un deux trois quatre'))), -0.5)[0]; expect(c.start).toBe(0); expect(c.text!.words![0].w).toBe('deux')
  })
  it('rechercher et remplacer', () => {
    const cues = toCaptions(say('Le Chat voit le chateau du chat.')), r = replaceInCues(cues, 'chat', 'chien', { word: true })
    expect(r.count).toBe(2); expect(r.cues[0].text).toBe('Le chien voit le chateau du chien.'); expect(r.cues[0].words!.map(w => w.w)).toContain('chien.')
    expect(replaceInCues(cues, 'chat', 'x', { case: true }).count).toBe(2); expect(replaceInCues(cues, '.*', 'x').count).toBe(0); expect(replaceInCues(cues, ' ', 'x').count).toBe(0)
    expect(replaceInCues([{ t: 0, d: 1, text: 'deux\nlignes' }], 'deux lignes', '$& ok').cues[0].text).toBe('$& ok')
    expect(replaceInClips(toClips(cues), 'voit', 'regarde').clips[0].text!.text).toContain('regarde')
  })
})
