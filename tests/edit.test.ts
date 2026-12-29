import { describe, expect, it } from 'vitest'
import { type Asset, type Clip, clipsOf, duration, end, makeClip, newProject, sourceAdvance, sourceSpan, sourceTime, val } from '../src/model.ts'
import { addClip, clipFromAsset, cutRanges, detachAudio, duplicate, find, freeze, move, remove, setRamp, setSpeed, snap, split, trim } from '../src/edit.ts'

const asset = (id: string, duration = 10, kind: Asset['kind'] = 'video'): Asset => ({ id, kind, name: id, mime: '', size: 1, duration, width: 1920, height: 1080, fps: 30, hasAudio: true, addedAt: 0 })
function setup() {
  const p = newProject()
  p.assets.push(asset('A'), asset('B', 6), asset('M', 20, 'audio'))
  const a = addClip(p, clipFromAsset(p, p.assets[0], { id: 'a', dur: 10 }), 0, { insert: true })
  const b = addClip(p, clipFromAsset(p, p.assets[1], { id: 'b', dur: 6 }), 99, { insert: true })
  return { p, a, b }
}
/** Invariants : jamais de recouvrement, jamais de temps négatif, jamais hors de la source. */
function sane(p: ReturnType<typeof newProject>) {
  for (const t of p.tracks) {
    const l = clipsOf(p, t.id)
    l.forEach((c, i) => {
      expect(c.start).toBeGreaterThanOrEqual(-1e-6); expect(c.dur).toBeGreaterThan(0)
      if (i) expect(c.start).toBeGreaterThanOrEqual(end(l[i - 1]) - 1e-3)
      const a = p.assets.find(x => x.id === c.asset)
      if (a && a.kind !== 'image') { expect(c.in).toBeGreaterThanOrEqual(-1e-6); expect(c.in + sourceSpan(c)).toBeLessThanOrEqual(a.duration + 0.05) }
    })
  }
  for (const c of p.clips) expect(p.tracks.some(t => t.id === c.track)).toBe(true)
}

describe('montage', () => {
  it('ajoute à la suite sur la piste principale', () => { const { p } = setup(); expect(clipsOf(p, 'main').map(c => [c.id, c.start])).toEqual([['a', 0], ['b', 10]]); sane(p) })
  it('coupe en gardant la continuité de la source', () => {
    const { p, a } = setup(); const [r] = split(p, 4, ['a']); const R = find(p, r)!
    expect(a.dur).toBeCloseTo(4); expect(R.in).toBeCloseTo(4); expect(R.dur).toBeCloseTo(6); expect(end(a)).toBeCloseTo(R.start); sane(p)
  })
  it('coupe un clip accéléré et un clip inversé au bon endroit', () => {
    const { p, a } = setup(); setSpeed(p, 'a', 2, { magnet: true }); const avant = sourceTime(a, 3); const [r] = split(p, 3, ['a'])
    expect(sourceTime(find(p, r)!, 0)).toBeCloseTo(avant, 5)
    const q = setup(); q.b.reverse = true; const v = sourceTime(q.b, 2); const [r2] = split(q.p, 12, ['b'])
    expect(sourceTime(find(q.p, r2)!, 0)).toBeCloseTo(v, 5); expect(sourceTime(q.b, 0)).toBeCloseTo(6 - 0.5 / 30, 3); sane(q.p)
  })
  it('coupe une animation sans changer la valeur affichée', () => {
    const { p, a } = setup(); a.scale = [{ t: 0, v: 1, e: 'linear' }, { t: 10, v: 2 }]; const [r] = split(p, 4, ['a'])
    expect(val(a.scale, 4)).toBeCloseTo(1.4); expect(val(find(p, r)!.scale, 0)).toBeCloseTo(1.4); expect(val(find(p, r)!.scale, 6)).toBeCloseTo(2)
  })
  it('refuse de couper plus court qu’une image', () => { const { p } = setup(); expect(split(p, 0.001, ['a'])).toEqual([]); expect(p.clips.length).toBe(2) })
  it('rogne à gauche avec l’aimant : la suite remonte', () => { const { p, a, b } = setup(); trim(p, 'a', 'l', 3, true); expect(a.in).toBeCloseTo(3); expect(a.start).toBe(0); expect(a.dur).toBeCloseTo(7); expect(b.start).toBeCloseTo(7); sane(p) })
  it('ré-allonge un bord jusqu’à la limite de la source', () => { const { p, a } = setup(); trim(p, 'a', 'l', 3, true); trim(p, 'a', 'l', -50, true); expect(a.in).toBeCloseTo(0); expect(a.dur).toBeCloseTo(10); trim(p, 'b', 'r', 99, true); expect(find(p, 'b')!.dur).toBeCloseTo(6); sane(p) })
  it('sans aimant, un rognage ne recouvre pas le voisin', () => { const { p, b } = setup(); trim(p, 'b', 'l', 12); expect(b.start).toBeCloseTo(12); trim(p, 'b', 'l', 2); expect(b.start).toBeCloseTo(10); sane(p) })
  it('supprime et referme le trou', () => { const { p, b } = setup(); remove(p, ['a'], { magnet: true }); expect(b.start).toBe(0); sane(p) })
  it('les clips du dessus suivent leur plan', () => {
    const { p } = setup(); const t = addClip(p, makeClip('text', { id: 't', dur: 2 }), 11); trim(p, 'a', 'r', 6, true)
    expect(t.start).toBeCloseTo(7); sane(p)
  })
  it('réordonne la piste principale', () => { const { p } = setup(); move(p, ['b'], 'b', 0, 'main', { magnet: true }); expect(clipsOf(p, 'main').map(c => c.id)).toEqual(['b', 'a']); expect(duration(p)).toBeCloseTo(16); sane(p) })
  it('un clip posé sur un autre monte d’une piste', () => {
    const { p } = setup(); addClip(p, makeClip('text', { id: 't1', dur: 3 }), 1); const t2 = addClip(p, makeClip('text', { id: 't2', dur: 3 }), 2)
    expect(t2.track).not.toBe(find(p, 't1')!.track); move(p, ['t2'], 't2', 6, find(p, 't1')!.track); expect(p.tracks.length).toBe(2); sane(p)
  })
  it('le son ne va jamais sur une piste image', () => { const { p } = setup(); const m = addClip(p, clipFromAsset(p, p.assets[2], { id: 'm' }), 0); move(p, ['m'], 'm', 1, 'main'); expect(p.tracks.find(t => t.id === m.track)!.type).toBe('audio'); sane(p) })
  it('vitesse : même passage, durée changée, suite poussée', () => { const { p, a, b } = setup(); setSpeed(p, 'a', 0.5); expect(a.dur).toBeCloseTo(20); expect(b.start).toBeCloseTo(20); setSpeed(p, 'a', 4, { magnet: true }); expect(a.dur).toBeCloseTo(2.5); expect(b.start).toBeCloseTo(2.5); sane(p) })
  it('rampe de vitesse : la source consommée reste la même', () => {
    const { p, a } = setup(); const s = sourceSpan(a); setRamp(p, 'a', [{ u: 0, s: 1 }, { u: 0.5, s: 4 }, { u: 1, s: 1 }], { magnet: true })
    expect(sourceSpan(a)).toBeCloseTo(s, 1); expect(sourceAdvance(a, a.dur / 2)).toBeCloseTo(s / 2, 1)
    const v = sourceTime(a, 1); const [r] = split(p, 1, ['a']); expect(sourceTime(find(p, r)!, 0)).toBeCloseTo(v, 2); sane(p)
  })
  it('arrêt sur image', () => { const { p, a } = setup(); const f = find(p, freeze(p, 'a', 4, 2, { magnet: true })!)!; expect(f.start).toBeCloseTo(4); expect(sourceTime(f, 1)).toBeCloseTo(4); expect(duration(p)).toBeCloseTo(18); expect(a.dur).toBeCloseTo(4); sane(p) })
  it('sépare le son', () => { const { p, a } = setup(); const s = find(p, detachAudio(p, 'a')!)!; expect(a.muted).toBe(true); expect([s.kind, s.start, s.dur]).toEqual(['audio', 0, a.dur]); sane(p) })
  it('retire les silences et recolle', () => {
    const { p } = setup(); cutRanges(p, 'a', [{ a: 2, b: 3 }, { a: 6, b: 8 }], { magnet: true })
    expect(duration(p)).toBeCloseTo(13); expect(clipsOf(p, 'main').map(c => +c.in.toFixed(2))).toEqual([0, 3, 8, 0]); sane(p)
  })
  it('duplique sans recouvrir', () => { const { p } = setup(); duplicate(p, ['a'], { magnet: true }); expect(clipsOf(p, 'main').length).toBe(3); expect(duration(p)).toBeCloseTo(26); sane(p) })
  it('accroche au point le plus proche', () => { expect(snap([0, 5, 9], [4.9, 7], 0.2)).toEqual({ d: expect.closeTo(0.1), at: 5 }); expect(snap([0], [3], 0.2)).toBeNull() })
  it('tient 1600 opérations au hasard sans casser le projet', () => {
    for (const depart of [7, 42, 1234, 99991]) { let seed = depart; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const { p } = setup()
    for (let i = 0; i < 400; i++) {
      const c: Clip | undefined = p.clips[Math.floor(r() * p.clips.length)], t = r() * 20, magnet = r() > 0.4
      const op = Math.floor(r() * 8); const etat = JSON.stringify(c && [c.id, c.kind, c.start, c.dur, c.in, c.speed, c.freeze, c.reverse])
      if (!c || p.clips.length < 3) addClip(p, clipFromAsset(p, p.assets[Math.floor(r() * 3)]), t, { insert: r() > 0.5, magnet })
      else if (op === 0) split(p, t, [c.id])
      else if (op === 1) trim(p, c.id, 'l', t, magnet)
      else if (op === 2) trim(p, c.id, 'r', t, magnet)
      else if (op === 3 && p.clips.length > 12) remove(p, [c.id], { magnet })
      else if (op === 4) move(p, [c.id], c.id, t, r() > 0.5 ? p.tracks[Math.floor(r() * p.tracks.length)].id : undefined, { magnet })
      else if (op === 5) setSpeed(p, c.id, 0.25 + r() * 3, { magnet })
      else if (op === 6 && p.clips.length < 40) duplicate(p, [c.id], { magnet })
      else if (op === 7 && p.clips.length < 40) freeze(p, c.id, c.start + r() * c.dur, 1, { magnet })
      try { sane(p) } catch (e) { throw new Error(`opération ${op} (i=${i}, aimant ${magnet}, t=${t.toFixed(3)}) sur ${etat} : ${(e as Error).message}`) }
    } }
  })
})
