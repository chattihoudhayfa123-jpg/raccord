/** Texte, polices, animations, formes, titres et sous-titres : rendu réel, sans erreur ni rognage. */
import { withPage, check } from './lib.mjs'
await withPage(5231, async p => {
  p.setDefaultTimeout(55000)
  await p.evaluate(async () => {
    const imp = f => import(/* @vite-ignore */ '/src/' + f)
    const [M, T, S, F, A, C, TT, CC] = await Promise.all(['model.ts', 'engine/text.ts', 'engine/shapes.ts', 'engine/fonts.ts', 'engine/text-anims.ts', 'engine/captions.ts', 'presets/titles.ts', 'presets/captions.ts'].map(imp))
    const cv = new OffscreenCanvas(2, 2)
    const text = (o, c = {}) => M.makeClip('text', { dur: 4, ...c, text: { ...M.TEXT_DEFAULT, ...o } })
    const read = () => ({ w: cv.width, h: cv.height, d: cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data })
    const shot = (c, t = 1, W = 640, H = 360, k = 1) => { const size = c.kind === 'text' ? T.paintText(cv, c, W, H, t, k) : S.paintShape(cv, c, W, H, k); return { ...read(), size } }
    /** Encre totale, et encre touchant le bord de l'image (donc rognée). */
    const ink = r => { let sum = 0, edge = 0; for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const a = r.d[(y * r.w + x) * 4 + 3]; if (a > 8) { sum++; if ((!x || !y || x === r.w - 1 || y === r.h - 1) && a > 24) edge++ } } return { sum, edge } }
    /** Écart entre deux images centrées de tailles différentes. */
    const diff = (a, b) => { const w = Math.min(a.w, b.w), h = Math.min(a.h, b.h), o = (r, x, y) => ((y + (r.h - h) / 2) * r.w + x + (r.w - w) / 2) * 4; let max = 0, sum = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = o(a, x, y), j = o(b, x, y); for (let c = 0; c < 4; c++) { const v = Math.abs(a.d[i + c] * (c < 3 ? a.d[i + 3] / 255 : 1) - b.d[j + c] * (c < 3 ? b.d[j + 3] / 255 : 1)); if (v > max) max = v; sum += v } } return { max: Math.round(max), mean: sum / (w * h * 4) } }
    window.K = { M, T, S, F, A, C, TT, CC, cv, text, shot, ink, diff }
  })

  const fonts = await p.evaluate(async () => {
    const { F, T, M, text, shot, ink } = window.K, out = []
    await F.loadFont('Instrument Sans Variable')
    const g = new OffscreenCanvas(4, 4).getContext('2d'), size = f => { g.font = `400 80px ${f}`; return ['Hamburgefonstiv Éçœ 128', 'WMw&@', 'illicite'].map(s => g.measureText(s).width).join() }, ref = size('"Instrument Sans Variable"')
    for (const f of F.FONTS) { try { await F.loadFont(f.id, { weight: f.weights.at(-1), italic: f.italic }); await F.loadFont(f.id) } catch (e) { out.push([f.id, String(e)]); continue } const w = size(`"${f.id}", "Instrument Sans Variable"`), r = ink(shot(text({ text: 'Çà gÿ Œuf 12', font: f.id, weight: 400 }))); if (f.id !== 'Instrument Sans Variable' && w === ref) out.push([f.id, 'police de secours']); if (r.sum < 300 || r.edge) out.push([f.id, r]) }
    let bad = ''
    try { await F.addCustomFont('x.ttf', new ArrayBuffer(40)) } catch (e) { bad = e.message }
    const css = [...document.styleSheets].flatMap(x => { try { return [...x.cssRules] } catch { return [] } }).find(r => r.style?.fontFamily?.includes('Lobster') && /U\+0?0?20-7E|U\+0000-00FF/i.test(r.style.unicodeRange ?? r.cssText)), url = /url\("?([^")]+)/.exec(css?.cssText ?? '')?.[1]
    let mine = null
    if (url) mine = await F.addCustomFont('Ma police.woff2', await (await fetch(new URL(url, css.parentStyleSheet.href ?? location.href))).arrayBuffer())
    return { out, bad, n: F.FONTS.length, mine, first: F.allFonts()[0].id, same: mine && size('"Ma police"') === size('"Lobster"'), v: F.fontVersion, none: await F.loadFont('Police inconnue').then(() => 'ok'), px: T.lines({ ...M.TEXT_DEFAULT, text: 'a' }, 1920, 1080).px }
  })
  check(`${fonts.n} polices chargées, visibles et entières`, !fonts.out.length, fonts.out)
  check('police perso : ajout, et refus d’un fichier qui n’en est pas une', !!fonts.bad && fonts.mine?.id === 'Ma police' && fonts.first === 'Ma police' && fonts.same && fonts.none === 'ok', fonts)

  const lay = await p.evaluate(() => {
    const { T, M, C, text, shot, ink, diff } = window.K, st = o => ({ ...M.TEXT_DEFAULT, ...o }), L = (o, W = 1920, H = 1080) => T.lines(st(o), W, H).list.map(l => l.text), o = {}
    const long = 'Vraiment ? « Oui » : la coupe à 12 000 € est prête ; peut-être demain !'
    o.nb = L({ text: long, width: 0.26, size: 7 }); o.same = [[1920, 1080], [1280, 720], [854, 480], [320, 180], [3840, 2160]].map(([w, h]) => L({ text: long.repeat(3), width: 0.43, size: 6.3 }, w, h).join('|'))
    o.cut = L({ text: 'anticonstitutionnellement', width: 0.1, size: 9 }); o.cjk = L({ text: '今日はとても良い天気ですね。散歩に行きましょう！', width: 0.2, size: 8 }); o.para = L({ text: 'a\n\nb' }); o.bal = L({ text: 'Bienvenue dans mon petit atelier', width: 0.5, size: 10 })
    o.none = ['', '   ', '\n', '\u200b'].map(t => { const r = shot(text({ text: t, box: { color: '#ffffff', opacity: 1, pad: .3, radius: .2, perLine: true } }, { animIn: { id: 't-type', dur: 1 } }), .5); return [r.w > 0, ink(r).sum] })
    // Net : à l'échelle 1, dimensions paires et texte centré ; marges symétriques quand on ajoute une ombre.
    const a = shot(text({ text: 'Centre' })), b = shot(text({ text: 'Centre' }, { animIn: { id: 't-scatter', dur: 1 } }), 3); o.still = [a.w % 2, a.h % 2, diff(a, b).max]
    const box = r => { let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0; for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.d[(y * r.w + x) * 4 + 3] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) } return [(x0 + x1 + 1 - r.w) / 2, (y0 + y1 + 1 - r.h) / 2] }
    o.caps = box(shot(text({ text: 'HHH', size: 30, upper: true }))); o.curve = [30, 100, -45].map(c => ink(shot(text({ text: 'Le texte tourne en rond', size: 9, curve: c, stroke: { color: '#000000', width: .05 } }))))
    o.rtl = ['مرحبا بكم في 2026 مع Raccord', 'שלום, עולם 12'].map(t => { const r = shot(text({ text: t }, { animIn: { id: 't-words-up', dur: 1 } }), .9999), q = shot(text({ text: t }), 1); return diff(r, q).mean })
    o.big = shot(text({ text: 'Grand', size: 60 }), 1, 1920, 1080, 4); o.big = [o.big.w, o.big.h, o.big.size.w / o.big.w - o.big.size.h / o.big.h]
    const words = 'un deux trois quatre'.split(' ').map((w, i) => ({ t: i * .5, d: .4, w }))
    o.kara = ['color', 'box', 'pop', 'reveal'].map(mode => { const c = text({ text: 'un deux\ntrois quatre', words, karaoke: { mode, color: '#ff0000' } }), n = [0.25, .75, 1.25].map(t => { const r = shot(c, t); let q = 0, sx = 0, e = ink(r).edge; for (let i = 0; i < r.d.length; i += 4) if (r.d[i + 3] > 200 && r.d[i] > 200 && r.d[i + 1] < 60) { q++; sx += (i / 4) % r.w } return [q, Math.round(sx / q - r.w / 2), e] }); return { mode, n } })
    o.phase = [T.textPhase(text({ text: 'a' }, { animIn: { id: 't-rise', dur: 1 } }), 2), T.textPhase(text({ text: 'a' }, { animIn: { id: 't-rise', dur: 1 } }), .5) !== '', T.textMoves(text({ text: 'a' }))]
    o.edit = C.toClips([{ t: 0, d: 1, text: 'x' }])[0].caption
    return o
  })
  check('espaces insécables du français', lay.nb.every(l => !/^[?!:;»€]|«$|^000/.test(l)) && lay.nb.length > 3, lay.nb)
  check('mêmes coupes à toutes les tailles d’image', new Set(lay.same).size === 1, lay.same)
  check('mot trop long, japonais, ligne vide, lignes équilibrées', lay.cut.length > 1 && lay.cut.join('') === 'anticonstitutionnellement' && lay.cjk.length > 1 && !lay.cjk.some(l => /^[。！、]/.test(l)) && lay.para.length === 3 && lay.bal.length === 2 && lay.bal[1].length > 10, lay)
  check('texte vide : rien, sans erreur', lay.none.every(([ok, n]) => ok && n === 0), lay.none)
  check('marge ajoutée sans déplacer le texte ; capitales centrées', lay.still.every(v => v === 0) && lay.caps.every(v => Math.abs(v) <= 1.5), [lay.still, lay.caps])
  check('texte en arc entier', lay.curve.every(r => r.sum > 1000 && !r.edge), lay.curve)
  check('arabe et hébreu : les mots séparés retombent sur la ligne', lay.rtl.every(v => v < 0.6), lay.rtl)
  check('grand texte : proportions gardées', Math.max(...lay.big.slice(0, 2)) <= 8192 && Math.abs(lay.big[2]) < 1e-9, lay.big)
  check('karaoké : le mot suit la voix', lay.kara.every(k => k.n.every(([q, , e]) => q > 40 && !e) && k.n[0][1] < 0 && k.n[1][1] > 0 && k.n[2][1] < 0), lay.kara)
  check('au repos, rien à redessiner', lay.phase[0] === '' && lay.phase[1] && !lay.phase[2], lay.phase)

  const anims = await p.evaluate(async () => {
    const { A, F, text, ink, diff } = window.K, bad = [], shot = (c, t) => window.K.shot(c, t, 400, 225)
    await F.loadFont('Montserrat Variable', { weight: 800 })
    const LOOK = [{}, { stroke: { color: '#101010', width: .06 }, shadow: { color: '#000000', blur: .25, x: .03, y: .05, opacity: .6 }, underline: true }, { box: { color: '#141414', opacity: .9, pad: .3, radius: .2, perLine: true }, gradient: { from: '#ffd23f', to: '#e2482d', angle: 90 } }]
    const base = LOOK.map(o => ({ text: 'Coupe fine\nà 12 480 images', font: 'Montserrat Variable', weight: 800, size: 13, ...o })), rest = base.map(o => shot(text(o))), names = new Set()
    let worst = 0
    for (const [kind, list] of [['in', A.TEXT_IN], ['out', A.TEXT_OUT]]) for (const a of list) {
      if (names.has(a.id) || !a.id.startsWith('t-') || !a.fr || !a.en) bad.push([a.id, 'identité']); names.add(a.id)
      base.forEach((o, i) => {
        const c = text(o, kind === 'in' ? { animIn: { id: a.id, dur: 1 } } : { animOut: { id: a.id, dur: 1 } }), at = q => shot(c, kind === 'in' ? q : 4 - q)
        const e = diff(at(1), rest[i]); if (e.max > 2) bad.push([a.id, i, 'fin', e])
        const n = diff(at(0.9995), rest[i]); worst = Math.max(worst, n.mean); if (n.mean > 1.2 && !/decode|count/.test(a.id)) bad.push([a.id, i, 'saut final', n])
        const z = ink(at(0)); if (z.sum > 0) bad.push([a.id, i, 'visible au départ', z])
        let moves = false
        for (const q of [0.12, 0.3, 0.5, 0.7, 0.88]) { const r = at(q), k = ink(r); if (k.edge) bad.push([a.id, i, q, 'rogné', k.edge]); if (diff(r, rest[i]).mean > 0.5) moves = true }
        if (!moves) bad.push([a.id, i, 'immobile'])
        // Déterministe : deux rendus du même instant sont identiques.
        const u = at(0.4); if (diff(u, at(0.4)).max) bad.push([a.id, i, 'hasard'])
      })
    }
    for (const a of A.TEXT_LOOPS) { const c = text(base[1], { animLoop: { id: a.id, speed: 1 } }), r = [0, .3, .7, 1.1, 2.3].map(t => shot(c, t)); if (r.some(x => ink(x).edge)) bad.push([a.id, 'rogné']); if (!r.some(x => diff(x, r[0]).mean > .05)) bad.push([a.id, 'immobile']) }
    const mix = text({ ...base[1], curve: 30 }, { animIn: { id: 't-rise', dur: 1 }, animOut: { id: 't-o-blur', dur: 1 }, animLoop: { id: 't-l-wave', speed: 1 } }); for (const t of [0, .5, 2, 3.5, 4]) if (ink(shot(mix, t)).edge) bad.push(['mélange', t])
    return { bad, worst, n: [A.TEXT_IN.length, A.TEXT_OUT.length, A.TEXT_LOOPS.length] }
  })
  check(`${anims.n.join(' + ')} animations : entières, fin identique au texte fixe`, !anims.bad.length, anims.bad.slice(0, 14)); console.log('    saut maximal avant la fin :', anims.worst.toFixed(3), '/ 255')

  const shapes = await p.evaluate(() => {
    const { S, M, shot, ink } = window.K, bad = [], cats = new Set(S.SHAPE_CATS.map(c => c.id))
    for (const d of S.SHAPES) { if (!cats.has(d.cat)) bad.push([d.id, 'famille']); for (const [f, k] of [[1, 1], [0.45, 1], [1, 2]]) for (const wide of [1, 1.6]) { const c = S.shapeClip(d.id); c.shape = { ...c.shape, w: c.shape.w * f * wide, h: c.shape.h * f }; const r = shot(c, 0, 640, 360, k), i = ink(r); if (i.sum < 40) bad.push([d.id, f, 'vide', i.sum]); if (i.edge) bad.push([d.id, f, k, wide, 'rogné', i.edge]) } }
    for (const r of [0, .5, 1]) for (const d of S.SHAPES) if (d.knob) { const c = S.shapeClip(d.id); c.shape = { ...c.shape, radius: r }; if (ink(shot(c)).sum < 40 && d.id !== 'progress') bad.push([d.id, 'réglage', r]) }
    shot(M.makeClip('shape', { shape: { type: 'inconnu', fill: '', stroke: '', strokeWidth: 0, radius: 0, w: 0, h: 0 } }))
    return { bad, n: S.SHAPES.length, uniq: new Set(S.SHAPES.map(s => s.id)).size }
  })
  check(`${shapes.n} formes, à plusieurs tailles`, !shapes.bad.length && shapes.uniq === shapes.n, shapes.bad.slice(0, 12))

  const titles = await p.evaluate(async () => {
    const { TT, M, F, ink, shot } = window.K, { Scene } = window.R, bad = [], fonts = new Set()
    for (const [w, h] of [[640, 360], [360, 640], [480, 480]]) {
      const cv = new OffscreenCanvas(w, h), sc = new Scene(cv), rd = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
      sc.onError = e => bad.push(['rendu', String(e)]); sc.resize(w, h)
      for (const d of TT.TITLES) {
        const P = M.newProject({ w, h, bg: { type: 'color', color: '#808080', blur: 0 } }), cs = d.make(P, 2)
        cs.forEach((c, i) => { c.track = 'v' + i; P.tracks.unshift({ id: c.track, type: 'visual' }); if (c.text) fonts.add(c.text.font) }); P.clips = cs
        await F.loadFontsOf(P)
        if (!cs.length || cs.some(c => c.start < 2 - 1e-6 || c.dur <= 0 || !c.name) || (cs.length > 1 && new Set(cs.map(c => c.group)).size !== 1)) bad.push([d.id, 'clips'])
        const stop = M.duration(P), px = async t => { sc.p = P; await sc.prepare(t); sc.draw(t); rd.drawImage(cv, 0, 0); return rd.getImageData(0, 0, w, h).data }
        // Textes entiers dans le cadre une fois posés (le défilant et le plein cadre sortent exprès).
        for (const c of cs) if (c.text) { const t = Math.min(c.dur - (c.animOut?.dur ?? 0), Math.max((c.animIn?.dur ?? 0) + .1, c.dur * .55)), r = shot(c, t, w, h), i = ink(r); if (!i.sum) bad.push([d.id, w, 'texte vide', c.text.text]); if (i.edge) bad.push([d.id, w, 'rogné', c.text.text]); if (d.id === 'credits-roll') continue
          let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let y = 0; y < r.h; y += 2) for (let x = 0; x < r.w; x += 2) if (r.d[(y * r.w + x) * 4 + 3] > 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
          const cx = w * (.5 + M.val(c.x, t)) - r.w / 2, cy = h * (.5 + M.val(c.y, t)) - r.h / 2, m = Math.min(w, h) * .012; if (cx + x0 < m || cx + x1 > w - m || cy + y0 < m || cy + y1 > h - m) bad.push([d.id, `${w}x${h}`, 'hors cadre', c.text.text, Math.round(cx + x0), Math.round(cx + x1), Math.round(cy + y0), Math.round(cy + y1)]) }
        const mid = await px(2 + (stop - 2) * .55); let n = 0; for (let i = 0; i < mid.length; i += 4) if (Math.abs(mid[i] - 128) + Math.abs(mid[i + 1] - 128) + Math.abs(mid[i + 2] - 128) > 60) n++
        if (n < w * h * .004) bad.push([d.id, w, 'presque rien', n]); await px(2.05); await px(stop - .05)
        sc.forget()
      }
      if (sc.gl.gl.getError()) bad.push(['erreur graphique'])
      sc.destroy()
    }
    const cats = new Set(TT.TITLE_CATS.map(c => c.id))
    return { bad, n: TT.TITLES.length, fonts: [...fonts].filter(f => !F.fontById(f)), ids: new Set(TT.TITLES.map(t => t.id)).size, cats: TT.TITLES.filter(t => !cats.has(t.cat)).length }
  })
  check(`${titles.n} modèles de titres en 16:9, 9:16 et 1:1`, !titles.bad.length && !titles.fonts.length && titles.ids === titles.n && !titles.cats, titles.bad.length ? titles.bad.slice(0, 16) : titles)

  const caps = await p.evaluate(async () => {
    const { CC, C, F, M, shot, ink } = window.K, bad = [], words = 'On coupe toujours sur le geste, jamais après.'.split(' ').map((w, i) => ({ t: i * .4, d: .35, w }))
    const lum = (d, i, bg) => { const a = d[i + 3] / 255; return (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) * a + bg * (1 - a) }
    for (const s of CC.CAPTION_STYLES) for (const [w, h] of [[1280, 720], [540, 960]]) {
      const cue = C.toCaptions(words, s.short ? C.SHORT : C.LINES)[0], c = CC.applyCaptionStyle(C.toClips([cue])[0], s, { w, h }); c.animIn = undefined
      await F.loadFontsOf({ clips: [c] })
      const r = shot(c, .9, w, h), i = ink(r); if (!i.sum || i.edge) bad.push([s.id, w, i]); if (r.size.w > w * 1.25) bad.push([s.id, w, 'trop large', r.size.w])
      // Lisible sur blanc, gris et noir : l'encre et son contour créent toujours un écart franc avec l'autre.
      for (const bg of [255, 128, 0]) { let lo = 255, hi = 0, n = 0; const hist = new Uint32Array(256); for (let q = 0; q < r.d.length; q += 4) if (r.d[q + 3] > 40) { hist[Math.round(lum(r.d, q, bg))]++; n++ } let k = 0; for (let v = 0; v < 256; v++) { k += hist[v]; if (k > n * .05) { lo = v; break } } k = 0; for (let v = 255; v >= 0; v--) { k += hist[v]; if (k > n * .05) { hi = v; break } } if (hi - lo < 95) bad.push([s.id, bg, 'peu lisible', lo, hi]) }
    }
    const from = CC.applyCaptionStyle(CC.applyCaptionStyle(C.toClips([{ t: 0, d: 1, text: 'a' }])[0], CC.CAPTION_STYLES.find(s => s.id === 'comic')), CC.CAPTION_STYLES[0])
    return { bad, n: CC.CAPTION_STYLES.length, live: CC.CAPTION_STYLES.filter(s => s.live).length, clean: from.rot === 0 && !from.text.box && from.text.karaoke.mode === 'none' }
  })
  check(`${caps.n} styles de sous-titres (${caps.live} suivent la voix), lisibles sur blanc, gris et noir`, !caps.bad.length && caps.clean, caps)
})
