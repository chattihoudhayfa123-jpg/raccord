import { describe, expect, it } from 'vitest'
import { makeClip, sourceTime, val } from '../src/model.ts'
import { GAP, blendRoi, box, focus, refine, resize, smooth, unturn, type Trail } from '../src/engine/cutout.worker.ts'
import { Clock, Lane, explain } from '../src/engine/recorder.ts'
import { Cuts, Follower, bell, calm, chain, corners, followKeys, globalMove, localOf, look, pyramid, reframeKeys, shift, steady, thin, undo, type Gray, type Move } from '../src/engine/vision.ts'

/** Texture lisse et reproductible, connue en tout point : on peut la déplacer d'une fraction de pixel. */
const tex = (x: number, y: number) => 128 + 40 * Math.sin(x * 0.31 + 1.3 * Math.sin(y * 0.17)) + 35 * Math.sin(y * 0.27 + 0.8 * Math.sin(x * 0.13)) + 20 * Math.sin((x + y) * 0.6)
const image = (w: number, h: number, f: (x: number, y: number) => number): Gray => { const d = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = f(x, y); return { d, w, h } }
const noise = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }

describe('détourage', () => {
  it('moyenne glissante identique au calcul direct', () => {
    const w = 23, h = 17, r = 4, rnd = noise(1), s = Float32Array.from({ length: w * h }, rnd), out = new Float32Array(w * h)
    box(s, out, new Float32Array(w * h), w, h, r)
    for (const [x, y] of [[0, 0], [22, 16], [11, 8], [3, 15]]) {
      let m = 0, n = 0
      for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) { m += s[j * w + i]; n++ }
      expect(out[y * w + x]).toBeCloseTo(m / n, 5)
    }
  })
  it('recale un bord approximatif sur le contour réel', () => {
    // Sujet clair à partir de x = 150 ; le masque du modèle est flou et décalé de 2 points de la petite grille.
    const w = 100, h = 60, small = Float32Array.from({ length: w * h }, (_, i) => (i % w >= 50 ? 0.8 : 0.2)), luma = Float32Array.from({ length: w * h * 9 }, (_, i) => (i % (w * 3) >= 150 ? 0.8 : 0.2))
    const mask = Float32Array.from({ length: w * h }, (_, i) => 1 / (1 + Math.exp(-((i % w) - 52) / 1.5)))
    const m = refine(mask, small, w, h, luma, w * 3, h * 3), row = 90 * 300
    expect(m[row + 146]).toBeLessThan(40)
    expect(m[row + 153]).toBeGreaterThan(200)
    expect(m[row + 60]).toBe(0)
    expect(m[row + 260]).toBe(255)
  })
  it('lissage reproductible, remis à zéro en arrière ou après un saut', () => {
    const w = 8, h = 4, n = w * h, luma = new Float32Array(n).fill(0.5), masks = Array.from({ length: 12 }, (_, k) => { const r = noise(k + 3); return Float32Array.from({ length: n }, () => 0.5 + (r() - 0.5) * 0.4) })
    const run = () => { let t: Trail | undefined; return masks.map((m, i) => (t = smooth(t, m, luma, w, h, i / 30)).mask) }
    const a = run(), b = run()
    a.forEach((m, i) => expect(m).toEqual(b[i]))
    const spread = (l: Float32Array[]) => { let s = 0; for (let i = 5; i < 12; i++) for (let k = 0; k < n; k++) s += Math.abs(l[i][k] - l[i - 1][k]); return s }
    expect(spread(a)).toBeLessThan(spread(masks) * 0.75)
    let t = smooth(undefined, masks[0], luma, w, h, 1)
    t = smooth(t, masks[1], luma, w, h, 1 + 1 / 30)
    // Redemander la même image donne le même masque.
    expect(smooth(t, masks[1], luma, w, h, 1 + 1 / 30).mask).toEqual(t.mask)
    expect(smooth(t, masks[2], luma, w, h, 0.9).mask).toBe(masks[2])
    expect(smooth(t, masks[2], luma, w, h, 1 + GAP + 0.1).mask).toBe(masks[2])
  })
  it('pas de traînée là où l’image change', () => {
    const w = 4, h = 4, on = new Float32Array(16).fill(1), off = new Float32Array(16), a = new Float32Array(16).fill(0.8), b = new Float32Array(16).fill(0.2)
    const t = smooth(smooth(undefined, on, a, w, h, 0), off, b, w, h, 1 / 30)
    expect(Math.max(...t.mask)).toBe(0)
  })
  it('zone d’intérêt et fusion', () => {
    const w = 160, h = 90, m = new Float32Array(w * h)
    for (let y = 30; y < 80; y++) for (let x = 100; x < 125; x++) m[y * w + x] = 1
    const z = focus(m, w, h)!
    expect(z.x * w).toBeLessThan(100); expect((z.x + z.w) * w).toBeGreaterThan(125); expect(z.w).toBeLessThan(0.4)
    expect(focus(new Float32Array(w * h), w, h)).toBeNull()
    expect(focus(new Float32Array(w * h).fill(1), w, h)).toBeNull()
    expect(blendRoi(m, w, h, new Float32Array(40 * 60), 40, 60, 92, 25)).toBe(false)
  })
  it('redresse et remet dans le sens d’origine', () => {
    const W = 5, H = 3, raw = Uint8Array.from({ length: 15 }, (_, i) => i)
    for (const rot of [90, 180, 270]) {
      const w = rot === 180 ? W : H, h = rot === 180 ? H : W, up = new Uint8Array(15)
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [u, v] = rot === 90 ? [H - 1 - y, x] : rot === 180 ? [W - 1 - x, H - 1 - y] : [y, W - 1 - x]; up[v * w + u] = raw[y * W + x] }
      const back = unturn(up, w, h, rot)
      expect([back.w, back.h]).toEqual([W, H]); expect([...back.data]).toEqual([...raw])
    }
  })
  it('agrandissement sans décalage', () => { const s = Float32Array.from({ length: 10 }, (_, i) => i), d = resize(s, 10, 1, 40, 1); expect(d[20]).toBeCloseTo(4.625, 3); expect(d[0]).toBe(0); expect(d[39]).toBe(9) })
})

describe('enregistreur', () => {
  it('horloge avec pauses', () => {
    const c = new Clock()
    c.start(1000); expect(c.at(3500)).toBe(2.5); c.stop(4000); expect(c.at(9000)).toBe(3); c.start(10000); expect(c.at(10500)).toBe(3.5); c.stop(11000); expect(c.at(20000)).toBe(4)
  })
  it('son aligné malgré les livraisons irrégulières et les pauses', () => {
    const c = new Clock(), got: number[] = [], lane = new Lane(48000, 1, ([p], at) => { expect(at).toBe(got.length); for (const v of p) got.push(v) }), rnd = noise(5)
    // Chaque échantillon porte son instant réel : on vérifie qu'il est écrit au bon endroit.
    const block = (from: number) => [Float32Array.from({ length: 480 }, (_, i) => from / 1000 + i / 48000)]
    c.start(1004)
    for (let t = 990; t < 5000; t += 10) { if (t === 2500) c.stop(2503); if (t === 3300) c.start(3307); lane.push(block(t), t + 10 + rnd() * 6, c) }
    c.stop(5000)
    expect(got.length / 48000).toBeGreaterThan(c.at(5000) - 0.02)
    for (const s of [0.5, 1.2, 1.7, 2.9]) { const real = s < 1.499 ? 1.004 + s : 3.307 + (s - 1.499); expect(Math.abs(got[Math.round(s * 48000)] - real)).toBeLessThan(0.012) }
  })
  it('un trou est comblé par du silence, la suite reste à sa place', () => {
    const c = new Clock(), got: number[] = [], lane = new Lane(48000, 2, ([p]) => { for (const v of p) got.push(v) })
    c.start(0)
    for (let t = 0; t < 2000; t += 10) if (t < 500 || t >= 900) lane.push([new Float32Array(480).fill(t >= 900 ? 1 : 0.5)], t + 10, c)
    expect(got[Math.round(0.7 * 48000)]).toBe(0)
    expect(got.findIndex(v => v === 1) / 48000).toBeCloseTo(0.9, 1)
    expect(got.length).toBe(96000)
  })
  it('explique chaque refus', () => {
    const e = (name: string) => Object.assign(new Error('x'), { name })
    const all = (['screen', 'camera', 'mic'] as const).flatMap(n => ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'OverconstrainedError', 'Autre'].map(x => explain(e(x), n).message))
    for (const m of all) { expect(m.length).toBeGreaterThan(15); expect(m).not.toMatch(/undefined|Error|!/) }
    expect(explain(e('NotAllowedError'), 'mic').code).toBe('denied')
  })
})

describe('changements de plan', () => {
  const frame = (f: (x: number, y: number) => [number, number, number]) => { const w = 64, h = 36, p = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set([...f(x, y).map(v => Math.max(0, Math.min(255, v))), 255], (y * w + x) * 4); return p }
  const A = (d = 0) => frame((x, y) => { const v = tex(x * 3 + d, y * 3); return [v, v * 0.8, v * 0.6] }), B = (d = 0) => frame((x, y) => { const v = tex(x * 5 + 700 + d, y * 2 + 90); return [v * 0.4, v * 0.6, v] })
  const run = (l: Uint8Array[]) => { const c = new Cuts(); l.forEach((p, i) => c.push(look(p, 64, 36, i / 30))); return c.end().map(t => Math.round(t * 30)) }
  it('coupes franches trouvées à l’image près', () => expect(run(Array.from({ length: 90 }, (_, i) => (i < 31 ? A(i) : i < 62 ? B(i) : A(i))))).toEqual([31, 62]))
  it('un éclair n’est pas une coupe', () => expect(run(Array.from({ length: 60 }, (_, i) => (i >= 30 && i < 33 ? frame(() => [250, 250, 250]) : A(i * 0.5))))).toEqual([]))
  it('un panoramique, même vif, n’est pas une coupe', () => expect(run(Array.from({ length: 60 }, (_, i) => A(i * 9)))).toEqual([]))
  it('un fondu lent de lumière n’est pas une coupe', () => expect(run(Array.from({ length: 60 }, (_, i) => frame((x, y) => { const v = tex(x * 3, y * 3) * (0.3 + i / 80); return [v, v, v] })))).toEqual([]))
})

describe('temps et courbes', () => {
  it('retrouve l’instant du clip', () => {
    for (const c of [makeClip('video', { in: 2, dur: 4, speed: 1.5 }), makeClip('video', { in: 1, dur: 5, speed: 1, reverse: true }), makeClip('video', { in: 0, dur: 6, ramp: [{ u: 0, s: 0.5 }, { u: 0.5, s: 3 }, { u: 1, s: 1 }] })]) for (const t of [0.4, 1.7, 3.3]) expect(localOf(c, sourceTime(c, t, 30), 30)).toBeCloseTo(t, 4)
  })
  it('allège sans déformer', () => {
    const k = Array.from({ length: 101 }, (_, i) => ({ t: i / 10, v: i < 50 ? i * 0.01 : 0.5, e: 'linear' as const })), s = thin(k, 0.001)
    expect(s.length).toBeLessThan(5)
    for (const q of k) expect(Math.abs(val(s, q.t) - q.v)).toBeLessThan(0.0011)
  })
  it('cloche sans retard', () => { const ts = Array.from({ length: 60 }, (_, i) => i / 10); expect(bell(ts, ts.map(t => 2 * t), 0.4)[30]).toBeCloseTo(6, 1) })
  it('un sujet presque fixe donne un cadre fixe', () => { const r = noise(9), ts = Array.from({ length: 40 }, (_, i) => i / 6), v = calm(ts, ts.map(() => 0.6 + (r() - 0.5) * 0.05), ts.map(() => 1), 0.3); expect(new Set(v).size).toBe(1); expect(v[0]).toBeCloseTo(0.6, 1) })
})

describe('recadrage', () => {
  const a = { width: 1920, height: 1080 }, c = makeClip('video', { dur: 6 }), seen = (f: (t: number) => number) => Array.from({ length: 37 }, (_, i) => ({ t: i / 6, x: f(i / 6), y: 0.4, h: 0.2, sure: 1, face: true }))
  it('centre le sujet sans jamais découvrir un bord', () => {
    const r = reframeKeys(seen(() => 0.7), [], a, c, 9 / 16, 30, 1), w = (16 / 9) / (9 / 16)
    expect(r.x).toBeCloseTo(-0.2 * w, 3)
    expect(reframeKeys(seen(() => 0.99), [], a, c, 9 / 16, 30, 1).x).toBeCloseTo(-(w - 1) / 2, 4)
    expect(reframeKeys(seen(() => 0.7), [], a, { ...c, flipH: true }, 9 / 16, 30, 1).x).toBeCloseTo(0.2 * w, 3)
  })
  it('saute à la coupe, exactement', () => {
    const r = reframeKeys(seen(t => (t < 3 ? 0.3 : 0.7)), [3], a, c, 9 / 16, 30, 1), w = (16 / 9) / (9 / 16)
    expect(val(r.x, 2.99)).toBeCloseTo(0.2 * w, 3); expect(val(r.x, 3.001)).toBeCloseTo(-0.2 * w, 3)
  })
  it('suit un sujet qui traverse, sans à-coup', () => {
    const r = reframeKeys(seen(t => 0.2 + t * 0.1), [], a, c, 9 / 16, 30, 1), w = (16 / 9) / (9 / 16)
    let jump = 0
    for (let t = 0; t < 6; t += 1 / 30) { const seenAt = 0.2 + t * 0.1, centre = 0.5 - val(r.x, t) / w; expect(Math.abs(centre - seenAt)).toBeLessThan(0.5 / w); jump = Math.max(jump, Math.abs(val(r.x, t + 1 / 30) - val(r.x, t))) }
    expect(jump).toBeLessThan(0.02)
  })
})

describe('suivi', () => {
  const obj = (x: number, y: number) => 130 + 60 * Math.sin(x * 0.9) * Math.cos(y * 0.8) + 40 * Math.sin(x * 0.35 + y * 0.5)
  const scene = (cx: number, cy: number, s = 1, light = 1) => image(320, 180, (x, y) => { const u = (x - cx) / s, v = (y - cy) / s; return Math.abs(u) < 14 && Math.abs(v) < 14 ? obj(u, v) * light : tex(x, y) * 0.7 })
  it('suit un objet au dixième de pixel, lumière et taille changeantes', () => {
    const f = new Follower(80, 60, 24)
    let worst = 0
    for (let i = 0; i < 60; i++) { const x = 80 + i * 1.7 + 6 * Math.sin(i / 7), y = 60 + 25 * Math.sin(i / 15), s = 1 + i * 0.004, r = f.next(scene(x, y, s, 1 - i * 0.004))!; expect(r).not.toBeNull(); worst = Math.max(worst, Math.hypot(r.x - x, r.y - y)); if (i === 59) expect(r.scale).toBeCloseTo(s, 1) }
    expect(worst).toBeLessThan(0.6)
  })
  it('signale la perte', () => { const f = new Follower(80, 60, 24); let out = 0; for (let i = 0; i < 30; i++) if (!f.next(i < 12 ? scene(80 + i, 60) : image(320, 180, (x, y) => tex(y * 2 + 300, x * 0.7)))) out++; expect(f.lost).toBe(true); expect(out).toBeGreaterThan(5) })
  it('accroche un clip en gardant son écart', () => {
    const host = makeClip('video', { dur: 4 }), text = makeClip('text', { start: 1, dur: 2, x: 0.1, y: -0.2 }), points = Array.from({ length: 120 }, (_, i) => ({ t: i / 30, x: 0.3 + i * 0.002, y: 0.5, scale: 1, score: 1 }))
    const k = followKeys({ points, lostAt: null }, host, { width: 1920, height: 1080 }, { w: 1920, h: 1080, fps: 30 }, text)
    expect(val(k.x, 0)).toBeCloseTo(0.1, 3); expect(val(k.x, 1.9) - val(k.x, 0)).toBeCloseTo(1.9 * 30 * 0.002, 2); expect(val(k.y, 1)).toBeCloseTo(-0.2, 3)
  })
})

describe('stabilisation', () => {
  it('compose et inverse', () => { const m: Move = { x: 5, y: -3, rot: 0.1, s: 1.05 }, i = chain(undo(m), m); expect(i.x).toBeCloseTo(0, 9); expect(i.rot).toBeCloseTo(0, 9); expect(i.s).toBeCloseTo(1, 9) })
  it('mesure un mouvement connu malgré un objet qui bouge à part', () => {
    const w = 320, h = 180, m: Move = { x: 3.4, y: -2.2, rot: 0.012, s: 1.008 }, inv = undo(m), c = Math.cos(inv.rot) * inv.s, s = Math.sin(inv.rot) * inv.s
    const over = (x: number, y: number, ox: number) => x > 60 + ox && x < 130 + ox && y > 50 && y < 120
    const A = image(w, h, (x, y) => (over(x, y, 0) ? tex(x * 1.4 + 90, y * 1.3) : tex(x, y))), B = image(w, h, (x, y) => { if (over(x, y, 7)) return tex((x - 7) * 1.4 + 90, y * 1.3); const u = x + 0.5 - w / 2, v = y + 0.5 - h / 2; return tex(c * u - s * v + inv.x + w / 2 - 0.5, s * u + c * v + inv.y + h / 2 - 0.5) })
    const pa = pyramid(A, 4), pb = pyramid(B, 4), pts = corners(A), g = globalMove(pts, pts.map(p => shift(pa, pb, p.x, p.y)), w, h)!
    expect(g.x).toBeCloseTo(m.x, 0); expect(Math.abs(g.x - m.x)).toBeLessThan(0.12); expect(Math.abs(g.y - m.y)).toBeLessThan(0.12); expect(Math.abs(g.rot - m.rot)).toBeLessThan(0.001); expect(Math.abs(g.s - m.s)).toBeLessThan(0.002)
  })
  it('retire le tremblement, garde le panoramique, ne montre pas les bords', () => {
    const r = noise(4), n = 150, ts = Array.from({ length: n }, (_, i) => i / 30), pos = ts.map((t, i) => ({ x: t * 20 + (i ? (r() - 0.5) * 8 : 0), y: i ? (r() - 0.5) * 8 : 0, rot: i ? (r() - 0.5) * 0.02 : 0, s: 1 }))
    const moves = pos.map((p, i) => (i ? chain(p, undo(pos[i - 1])) : null)), { fix, zoom } = steady(ts, moves, 480, 270, 0.6, 1.3)
    const seen = pos.map((p, i) => chain(fix[i], p)), jerk = (l: Move[]) => { let s = 0; for (let i = 20; i < n - 20; i++) s += Math.hypot(l[i + 1].x - 2 * l[i].x + l[i - 1].x, l[i + 1].y - 2 * l[i].y + l[i - 1].y); return s }
    expect(jerk(seen)).toBeLessThan(jerk(pos) * 0.05)
    expect(seen[120].x - seen[30].x).toBeCloseTo(60, -1)
    expect(zoom).toBeGreaterThan(1.01); expect(zoom).toBeLessThan(1.12)
  })
})
