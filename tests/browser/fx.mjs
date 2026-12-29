/**
 * Banc des transitions, effets et filtres, dans le vrai moteur.
 * `node tests/browser/fx.mjs` vérifie ; `node tests/browser/fx.mjs --planches <dossier> [transitions|effets|filtres] [ids]` produit des planches à regarder.
 */
import { writeFileSync } from 'node:fs'
import { withPage, check } from './lib.mjs'

/** Deux images détaillées (paysage et portrait au couchant, ville la nuit) et un sujet détouré, dessinés dans la page. */
function setup() {
  const { model: M, edit: E, media, fx, Scene } = window.R
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const lin = (g, x0, y0, x1, y1, stops) => { const l = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l }
  const rad = (g, x, y, r, stops) => { const l = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l }
  const person = (g, x, y, s) => {
    g.save(); g.translate(x, y); g.scale(s, s)
    g.fillStyle = '#23344d'; g.beginPath(); g.moveTo(-170, 330); g.bezierCurveTo(-160, 170, -90, 150, -40, 130); g.lineTo(40, 130); g.bezierCurveTo(90, 150, 160, 170, 170, 330); g.fill()
    g.save(); g.clip(); for (let i = -9; i < 9; i++) for (let j = 0; j < 12; j++) if ((i + j) & 1) { g.fillStyle = '#c9a24a55'; g.fillRect(i * 20, 130 + j * 20, 20, 20) } g.restore()
    g.fillStyle = lin(g, -40, 0, 40, 0, [[0, '#a8684a'], [1, '#d89b78']]); g.fillRect(-32, 70, 64, 80)
    g.fillStyle = '#2a1a14'; g.beginPath(); g.ellipse(0, -28, 98, 116, 0, 0, 7); g.fill()
    g.fillStyle = rad(g, 22, -22, 130, [[0, '#f3c7a6'], [0.6, '#dc9f7c'], [1, '#a5674a']]); g.beginPath(); g.ellipse(0, 0, 74, 96, 0, 0, 7); g.fill()
    g.fillStyle = '#2a1a14'; g.beginPath(); g.ellipse(-8, -80, 80, 38, -0.12, 0, 7); g.fill()
    for (const e of [-28, 28]) { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(e, -8, 14, 8, 0, 0, 7); g.fill(); g.fillStyle = '#3f6b4f'; g.beginPath(); g.arc(e, -8, 6.5, 0, 7); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(e, -8, 3, 0, 7); g.fill(); g.strokeStyle = '#3a241b'; g.lineWidth = 5; g.beginPath(); g.moveTo(e - 17, -26); g.quadraticCurveTo(e, -34, e + 17, -26); g.stroke() }
    g.strokeStyle = '#b57355'; g.lineWidth = 4; g.beginPath(); g.moveTo(2, -4); g.lineTo(-8, 28); g.lineTo(6, 30); g.stroke()
    g.fillStyle = '#b4483f'; g.beginPath(); g.ellipse(0, 52, 26, 8, 0, 0, 7); g.fill(); g.restore()
  }
  const ridge = (g, W, H, y, a, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, H); let v = 0; for (let x = 0; x <= W; x += 6) { v += (rnd() - 0.5) * a * 0.5; v *= 0.985; g.lineTo(x, y + v * 3 + Math.sin(x / 170 + y) * a) } g.lineTo(W, H); g.fill() }
  const paint = (kind, W, H) => {
    seed = 7; const c = new OffscreenCanvas(W, H), g = c.getContext('2d'), k = Math.min(W, H) / 720
    if (kind === 'sujet') { person(g, W * 0.5, H * 0.52, k * 1.05); return c }
    if (kind === 'jour') {
      g.fillStyle = lin(g, 0, 0, 0, H, [[0, '#3f7fb8'], [0.35, '#9cc3d6'], [0.6, '#f4d3a0'], [0.75, '#e9a56a']]); g.fillRect(0, 0, W, H)
      g.fillStyle = rad(g, W * 0.76, H * 0.4, H * 0.45, [[0, '#fffbe8'], [0.13, '#fff3c8'], [0.18, '#ffe2a066'], [1, '#ffd08000']]); g.fillRect(0, 0, W, H)
      for (let i = 0; i < 60; i++) { g.fillStyle = '#ffffff16'; g.beginPath(); g.ellipse(W * (0.1 + 0.5 * rnd()), H * (0.12 + 0.14 * rnd()), 90 * k * rnd() + 20, 14 * k, 0, 0, 7); g.fill() }
      ridge(g, W, H, H * 0.6, 22 * k, '#7d8fa3'); ridge(g, W, H, H * 0.68, 18 * k, '#4f6f63'); ridge(g, W, H, H * 0.78, 12 * k, '#3d6a38')
      for (let i = 0; i < 9000; i++) { const y = H * (0.8 + 0.2 * Math.sqrt(rnd())), h = (y / H - 0.72) * 60 * k; g.strokeStyle = `hsl(${70 + rnd() * 45} ${35 + rnd() * 30}% ${18 + rnd() * 30}%)`; g.lineWidth = 1.4 * k; const x = rnd() * W; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 8 * k, y - h); g.stroke() }
      for (let i = 0; i < 40; i++) { g.fillStyle = ['#e2473a', '#f3c13c', '#f2f0ea', '#8a4fb0'][i % 4]; g.beginPath(); g.arc(rnd() * W, H * (0.86 + 0.13 * rnd()), 5 * k, 0, 7); g.fill() }
      person(g, W * 0.34, H * 0.56, k * 1.12)
      g.fillStyle = '#fff'; g.font = `600 ${76 * k}px sans-serif`; g.fillText('RACCORD', W * 0.56, H * 0.16); g.font = `400 ${24 * k}px sans-serif`; g.fillText('Prise 12, plan large, 24 i/s', W * 0.562, H * 0.21)
    } else {
      g.fillStyle = lin(g, 0, 0, 0, H, [[0, '#0b1430'], [0.5, '#2a3f6e'], [0.66, '#8a5f7c'], [0.67, '#141c30'], [1, '#0a0f1e']]); g.fillRect(0, 0, W, H)
      g.fillStyle = rad(g, W * 0.2, H * 0.22, H * 0.3, [[0, '#fdf8e8'], [0.17, '#f4ecd2'], [0.19, '#c9d2ff44'], [1, '#c9d2ff00']]); g.fillRect(0, 0, W, H)
      let x = 0
      while (x < W) { const w = (50 + rnd() * 90) * k, h = (120 + rnd() * 260) * k, b = H * 0.68; g.fillStyle = `hsl(${220 + rnd() * 25} 28% ${9 + rnd() * 9}%)`; g.fillRect(x, b - h, w, h); for (let i = 8 * k; i < w - 10 * k; i += 15 * k) for (let j = 10 * k; j < h - 10 * k; j += 19 * k) if (rnd() < 0.42) { g.fillStyle = ['#ffd77a', '#ffe9b8', '#9fd8ff', '#ff9d5c'][Math.floor(rnd() * 4)]; g.fillRect(x + i, b - h + j, 7 * k, 10 * k) } x += w + 6 * k }
      for (let i = 0; i < 900; i++) { const y = H * (0.69 + 0.31 * rnd()); g.fillStyle = `hsl(${[45, 30, 205, 335][i % 4]} 80% 65% / ${0.1 + 0.3 * rnd()})`; g.fillRect(rnd() * W, y, (20 + rnd() * 70) * k, 2 * k) }
      for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) { g.fillStyle = (i + j) & 1 ? '#e8e4da' : '#20242c'; g.fillRect(W * 0.72 + i * 34 * k, H * 0.74 + j * 34 * k, 34 * k, 34 * k) }
      g.fillStyle = '#ffcf6b'; g.font = `700 ${88 * k}px serif`; g.fillText('Deux', W * 0.42, H * 0.2)
    }
    return c
  }
  /** Même image source quelle que soit la taille du rendu, pour comparer aperçu et export. */
  const plate = (kind, W, H) => { const k = 720 / Math.min(W, H), big = paint(kind, W * k, H * k); if (k === 1) return big; const c = new OffscreenCanvas(W, H), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, W, H); if (kind !== 'sujet') g.drawImage(big, 0, 0, W, H); return c }
  const file = async (c, n) => media.openMedia(new File([await c.convertToBlob()], n + '.png', { type: 'image/png' }))
  const frame = async (W, H) => {
    const canvas = new OffscreenCanvas(W, H), sc = new Scene(canvas), g = sc.gl, P = M.newProject({ w: W, h: H })
    sc.p = P; sc.resize(W, H)
    const mk = async (kind) => { const a = await file(plate(kind, W, H), kind); P.assets.push(a); return E.addClip(P, E.clipFromAsset(P, a, { dur: 4 }), P.clips.length * 4, { insert: true }) }
    const a = await mk('jour'), b = await mk('nuit'), s = await mk('sujet')
    for (const c of P.clips) await sc.prepare(c.start + 1)
    // Le vrai habillage du moteur est utilisé tel quel ; seule la valeur de p est imposée, pour atteindre exactement 0 et 1.
    const force = {}, pass = g.pass.bind(g); let last
    g.pass = (f, d, u, ...r) => { if ('p' in u) last = [f, u = { ...u, p: force.p, time: force.time ?? 3.21 }, ...r]; pass(f, d, u, ...r) }
    const read = t => { const d = new Uint8Array(t.w * t.h * 4); g.bind(t); g.gl.readPixels(0, 0, t.w, t.h, g.gl.RGBA, g.gl.UNSIGNED_BYTE, d); return d }
    const transition = (id, p, params, time) => { b.trans = { id, dur: 1, params }; force.p = p; force.time = time; const t = g.take(); sc.transparent = true; sc.draw(b.start, t); sc.transparent = false; return t }
    const layer = c => sc.layer({ ...c, fx: undefined }, 1)
    const effect = (id, amount, { clip = a, params, time = 1.37, dur = 4 } = {}) => sc.effect(layer(clip), id, amount, time, dur, params)
    /** Durée du traitement seul, carte graphique comprise : meilleure de cinq séries de quatre, chacune terminée par la lecture d'un point. */
    const best = fn => { const px = new Uint8Array(4), one = () => { let t; const t0 = performance.now(); for (let i = 0; i < 4; i++) { t = fn(); g.give(t) } g.bind(t); g.gl.readPixels(0, 0, 1, 1, g.gl.RGBA, g.gl.UNSIGNED_BYTE, px); return (performance.now() - t0) / 4 }; one(); return Math.min(one(), one(), one(), one(), one()) }
    const cost = {
      transition: id => { g.give(transition(id, 0.5)); const A = layer(a), B = layer(b), [frag, u] = last, ms = best(() => { const t = g.take(); pass(frag, t, u, { tA: A.tex, tB: B.tex }); return t }); g.give(A, B); return ms },
      effect: (id, clip = a) => { const L = layer(clip); const ms = best(() => { const t = g.take(); g.copy(L.tex, t); return sc.effect(t, id, 1, 1.37, 4) }); g.give(L); return ms },
    }
    const bitmap = t => { const d = read(t), i = new ImageData(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, q = ((H - 1 - y) * W + x) * 4, al = d[q + 3] / 255; for (let k = 0; k < 3; k++) i.data[o + k] = al ? d[q + k] / al : 0; i.data[o + 3] = d[q + 3] } const c = new OffscreenCanvas(W, H); c.getContext('2d').putImageData(i, 0, 0); return c }
    return { sc, g, P, a, b, s, W, H, read, transition, effect, layer, cost, bitmap }
  }
  const diff = (x, y) => { let max = 0, sum = 0; for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); if (d > max) max = d; sum += d } return { max, mean: sum / x.length } }
  const jpeg = async c => window.R.b64(await c.convertToBlob({ type: 'image/png' }))
  /** Planche légendée : `cells` = [légende, image]. */
  const board = async (cells, cols, tw, th) => {
    const rows = Math.ceil(cells.length / cols), c = new OffscreenCanvas(cols * (tw + 8) + 8, rows * (th + 26) + 8), g = c.getContext('2d')
    g.fillStyle = '#2b2b2b'; g.fillRect(0, 0, c.width, c.height); g.font = '14px sans-serif'; g.imageSmoothingQuality = 'high'
    cells.forEach(([n, im], i) => { const x = 8 + (i % cols) * (tw + 8), y = 8 + Math.floor(i / cols) * (th + 26); g.fillStyle = '#555'; g.fillRect(x, y, tw, th); g.drawImage(im, x, y, tw, th); g.fillStyle = '#fff'; g.fillText(n, x + 2, y + th + 16) })
    return jpeg(c)
  }
  Object.assign(window, { K: { frame, diff, board, paint, fx } })
}

const [, , flag, dir, only, ids] = process.argv
if (flag === '--planches') await withPage(5217, async p => {
  await p.evaluate(setup)
  const pick = ids?.split(',')
  const save = async (name, data) => { writeFileSync(`${dir}/${name}.png`, Buffer.from(data, 'base64')); console.log(`${name}.png`) }
  const run = (name, arg) => p.evaluate(async ({ name, pick, from, count, ps, tall, big }) => {
    const { K } = window, F = window.F ??= {}, f = F[tall] ??= await (tall ? K.frame(540, 960) : K.frame(1280, 720)), cells = [], [tw, th, cols] = tall ? [180, 320, 9] : big ? [640, 360, 3] : [380, 214, 5]
    if (name === 'transitions') for (const t of K.fx.TRANSITIONS.filter(t => !pick || pick.includes(t.id)).slice(from, from + count)) for (const q of ps) { const r = f.transition(t.id, q); cells.push([`${t.id} ${t.fr} ${q}`, f.bitmap(r)]); f.g.give(r) }
    if (name === 'effets') for (const t of K.fx.EFFECTS.filter(t => !pick || pick.includes(t.id)).slice(from, from + count)) for (const q of ps) { const r = f.effect(t.id, q, { clip: ['outline', 'sticker'].includes(t.id) ? f.s : t.night ? f.b : (window.night ? f.b : f.a) }); cells.push([`${t.id} ${t.fr} ${q}`, f.bitmap(r)]); f.g.give(r) }
    if (name === 'filtres') { const src = [f.a, f.b]; for (const t of K.fx.FILTERS.filter(t => !pick || pick.includes(t.id)).slice(from, from + count)) for (const c of src) { c.filter = { id: t.id, amount: 1 }; const r = f.layer(c); delete c.filter; cells.push([`${t.id} ${t.fr} (${t.cat})`, f.bitmap(r)]); f.g.give(r) } }
    return cells.length ? K.board(cells, name === 'filtres' ? 6 : name === 'transitions' && ps.length > 1 && !tall ? ps.length : cols, name === 'filtres' ? 320 : tw, name === 'filtres' ? 180 : th) : ''
  }, { name, pick, ...arg })
  const kinds = only ? only.split(',') : ['transitions', 'effets', 'filtres']
  const ps = process.env.PS?.split(',').map(Number), tall = !!process.env.TALL, big = !!process.env.BIG
  if (process.env.NUIT) await p.evaluate(() => { window.night = true })
  for (const k of kinds) for (let i = 0, n = +(process.env.N ?? 25); ; i += n) { const d = await run(k, { from: i, count: n, ps: ps ?? (k === 'transitions' ? [0.5] : [1]), tall, big }); if (!d) break; await save(`${k}-${i / n}`, d) }
})
else await withPage(5217, async p => {
  await p.evaluate(setup)
  // Seuls les effets de cadre remplissent volontairement les zones transparentes, et les volets en relief laissent voir le fond.
  const PLEIN = ['bars', 'frame'], RELIEF = ['cube', 'flip']
  const r = await p.evaluate(async () => {
    const { K } = window, big = await K.frame(1280, 720), f = await K.frame(640, 360), { g, a, b, s } = f, o = { tr: [], fx: [], fi: [] }, take = t => { const d = f.read(t); g.give(t); return d }
    const ref = c => take(f.layer(c)), A = ref(a), B = ref(b), T = ref(s), r1 = x => Math.round(x * 10) / 10
    const premul = d => { let m = 0; for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i] - d[i + 3], d[i + 1] - d[i + 3], d[i + 2] - d[i + 3]); return m }
    const holes = d => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 200) n++; return n / (d.length / 4) }
    for (const t of K.fx.TRANSITIONS) {
      const t0 = performance.now(), z = take(f.transition(t.id, 0)), first = performance.now() - t0, z2 = take(f.transition(t.id, 0.004)), y2 = take(f.transition(t.id, 0.996)), u = take(f.transition(t.id, 1)), m = take(f.transition(t.id, 0.5)), m2 = take(f.transition(t.id, 0.5)), d0 = K.diff(z, A), d1 = K.diff(u, B)
      const extremes = (t.params ?? []).flatMap(q => (q.type === 'select' ? q.options.map(x => x.v) : q.type === 'range' ? [q.min, q.max] : []).map(v => Math.max(K.diff(take(f.transition(t.id, 0, { [q.id]: v })), A).max, K.diff(take(f.transition(t.id, 1, { [q.id]: v })), B).max)))
      o.tr.push({ id: t.id, a: d0.max, b: d1.max, params: Math.max(0, ...extremes), saut: r1(Math.max(K.diff(z2, A).mean, K.diff(y2, B).mean)), change: r1(Math.min(K.diff(m, A).mean, K.diff(m, B).mean)), det: K.diff(m, m2).max, pre: premul(m), trous: r1((holes(m) - Math.max(holes(A), holes(B))) * 100), compil: Math.round(first), ms: r1(big.cost.transition(t.id)) })
    }
    for (const e of K.fx.EFFECTS) {
      const alpha = ['outline', 'sticker'].includes(e.id), clip = alpha ? s : a, R = alpha ? T : A, time = 1.37
      const t0 = performance.now(), n0 = take(f.effect(e.id, 1e-4, { clip, time })), first = performance.now() - t0, h = take(f.effect(e.id, 0.5, { clip, time })), v = take(f.effect(e.id, 1, { clip, time })); take(f.effect(e.id, 1, { clip, time: 2.9 })); const v2 = take(f.effect(e.id, 1, { clip, time })), c = take(f.effect(e.id, 1, { clip: s, time }))
      const neg = take(f.effect(e.id, 1, { clip, time: -0.3 })), px = (d, x, y) => d[(y * 640 + x) * 4 + 3]
      let best = K.diff(v, R).mean; for (const tt of [0.02, 0.6, 1.9, 2.05, 3.2]) best = Math.max(best, K.diff(take(f.effect(e.id, 1, { clip, time: tt })), R).mean)
      o.fx.push({ id: e.id, zero: r1(K.diff(n0, R).mean * 10) / 10, demi: r1(K.diff(h, R).mean), plein: r1(best), det: K.diff(v, v2).max, pre: Math.max(premul(v), premul(c), premul(neg)), coin: Math.max(px(c, 3, 356), px(c, 636, 356), px(c, 30, 180)), compil: Math.round(first), ms: r1(big.cost.effect(e.id, alpha ? big.s : big.a)) })
    }
    // Aperçu réduit et export : même image à la mise à l'échelle près (moyennes sur des pavés de 1/40 de largeur).
    const blk = (d, W) => { const H = (W * 9) / 16, z = W / 40, w = new Float32Array(40 * 23 * 4), n = new Float32Array(40 * 23); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = Math.floor(y / z) * 40 + Math.floor(x / z); n[q]++; for (let k = 0; k < 4; k++) w[q * 4 + k] += d[(y * W + x) * 4 + k] } return w.map((v, i) => v / n[i >> 2]) }
    for (const e of K.fx.EFFECTS) {
      const alpha = ['outline', 'sticker'].includes(e.id), x = big.effect(e.id, 1, { clip: alpha ? big.s : big.a }), y = f.effect(e.id, 1, { clip: alpha ? s : a })
      o.fx.find(x => x.id === e.id).echelle = r1(K.diff(blk(big.read(x), 1280), blk(f.read(y), 640)).mean); big.g.give(x); f.g.give(y)
    }
    for (const t of K.fx.FILTERS) { a.filter = { id: t.id, amount: 1 }; const d = ref(a); delete a.filter; o.fi.push({ id: t.id, change: r1(K.diff(d, A).mean) }) }
    o.gl = g.gl.getError() || big.g.gl.getError(); o.gpu = (() => { const x = g.gl.getExtension('WEBGL_debug_renderer_info'); return x ? g.gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '' })()
    return o
  })
  const test = (name, list, ok, keys) => { const l = list.filter(x => !ok(x)).map(x => [x.id, ...keys.map(k => x[k])]); check(name, !l.length, l) }
  test('transitions : A exact à p = 0 et B exact à p = 1', r.tr, x => x.a <= 3 && x.b <= 3, ['a', 'b'])
  test('transitions : exactes aussi aux réglages extrêmes', r.tr, x => x.params <= 3, ['params'])
  test('transitions : départ et arrivée sans saut', r.tr, x => x.saut < 4, ['saut'])
  test('transitions : visibles au milieu', r.tr, x => x.change > 3, ['change'])
  test('transitions : aucun trou au milieu', r.tr, x => RELIEF.includes(x.id) || x.trous < 0.1, ['trous'])
  test('effets : image intacte vers 0', r.fx, x => x.zero < 0.6, ['zero'])
  test('effets : visibles et progressifs', r.fx, x => x.plein > (['dust', 'scratches'].includes(x.id) ? 0.05 : 0.5) && x.demi < x.plein * 1.3 + 0.5, ['demi', 'plein'])
  test('effets : le transparent reste transparent', r.fx, x => PLEIN.includes(x.id) || x.coin <= 2, ['coin'])
  test('effets : même image à taille réduite', r.fx, x => x.echelle < 3, ['echelle'])
  test('filtres : tous visibles', r.fi, x => x.change > 1.5, ['change'])
  test('rendu identique à temps égal', [...r.tr, ...r.fx], x => x.det === 0, ['det'])
  test('alpha prémultiplié respecté', [...r.tr, ...r.fx], x => x.pre <= 2, ['pre'])
  check('aucune erreur WebGL', r.gl === 0, r.gl)
  const slow = [...r.tr, ...r.fx].sort((x, y) => y.ms - x.ms); test('moins de 8 ms en 1280×720', slow, x => x.ms < 8, ['ms'])
  console.log(`${r.tr.length} transitions, ${r.fx.length} effets, ${r.fi.length} filtres ; ${r.gpu}`)
  console.log('les plus lents (ms)', slow.slice(0, 10).map(x => `${x.id} ${x.ms}`).join(', ')); console.log('compilation (ms)', [...r.tr, ...r.fx].sort((x, y) => y.compil - x.compil).slice(0, 6).map(x => `${x.id} ${x.compil}`).join(', '))
})
