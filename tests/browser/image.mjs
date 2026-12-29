import { withPage, check, near } from './lib.mjs'
await withPage(5201, async p => {
  const r = await p.evaluate(async () => {
    const { model: M, edit: E, load, pixels, barcode, at, Scene } = window.R, o = {}
    const mk = () => M.newProject({ w: 640, h: 360 })
    const A = await load('compte.mp4'); o.asset = A
    const P = mk(); P.assets.push(A); const c = E.addClip(P, E.clipFromAsset(P, A), 0, { insert: true })
    const sc = new Scene(new OffscreenCanvas(640, 360)), num = async (p, t) => barcode(await pixels(p, t, 640, 360, sc), 640, 360)
    o.seq = []; for (const i of [0, 1, 2, 3, 47, 48, 49, 100, 99, 30, 200, 5]) o.seq.push([i, await num(P, i / 30)])
    c.in = 1; c.dur = 4; o.entree = await num(P, 0.5)
    E.split(P, 2, [c.id]); o.coupe = [await num(P, 2 - 1 / 30), await num(P, 2), await num(P, 2 + 1 / 30)]
    const Q = mk(); Q.assets.push(A); const q = E.addClip(Q, E.clipFromAsset(Q, A, { dur: 6 }), 0, { insert: true }); E.setSpeed(Q, q.id, 2); sc.forget(); o.x2 = [q.dur, await num(Q, 1), await num(Q, 2)]
    E.setSpeed(Q, q.id, 1); q.reverse = true; sc.forget(); o.inverse = []; for (const i of [0, 1, 2, 30, 31, 90, 179]) o.inverse.push([i, await num(Q, i / 30)])
    q.reverse = false; const f = E.freeze(Q, q.id, 1, 2); sc.forget(); o.fige = [await num(Q, 1), await num(Q, 2.5), await num(Q, 3 + 1 / 30), f]
    // rotation du téléphone, transition, fond vert, texte, masques, réglages
    const R1 = await load('coin_rot.mp4'); const T = M.newProject({ w: 360, h: 640 }); T.assets.push(R1); E.addClip(T, E.clipFromAsset(T, R1), 0, { insert: true })
    const d = await pixels(T, 0.2); o.rot = { taille: [R1.width, R1.height], coins: [[.25, .25], [.75, .25], [.25, .75], [.75, .75]].map(([x, y]) => at(d, 360, 640, x, y)[0]) }
    const G = await load('fondvert.mp4'), I = await load('bleu.png'), K = mk(); K.assets.push(G, I)
    E.addClip(K, E.clipFromAsset(K, I, { fit: 'cover' }), 0, { insert: true }); const g = E.addClip(K, E.clipFromAsset(K, G, { dur: 2 }), 0)
    g.chroma = { color: '#00c040', similarity: 0.3, smooth: 0.1, spill: 0.5 }; let k = await pixels(K, 0.5); o.chroma = [at(k, 640, 360, .1, .5), at(k, 640, 360, .5, .5)]
    delete g.chroma; g.mask = { type: 'ellipse', x: 0, y: 0, w: .5, h: .5, rot: 0, feather: 0, radius: 0, invert: false }; k = await pixels(K, 0.5); o.masque = [at(k, 640, 360, .02, .5), at(k, 640, 360, .5, .5)]
    delete g.mask; g.opacity = 0.5; k = await pixels(K, 0.5); o.opacite = at(k, 640, 360, .1, .5); g.opacity = 1; g.x = 0.5; k = await pixels(K, .5); o.deplace = [at(k, 640, 360, .3, .5), at(k, 640, 360, .7, .1)]
    g.x = 0; g.scale = 0.5; g.blend = 'screen'; k = await pixels(K, .5); o.ecran = at(k, 640, 360, .3, .3); g.blend = 'normal'; g.filter = { id: 'nb', amount: 1 }; k = await pixels(K, .5); o.nb = at(k, 640, 360, .3, .3)
    delete g.filter; g.adjust = { exposure: -100 }; k = await pixels(K, .5); o.sombre = at(k, 640, 360, .3, .3)
    delete g.adjust; g.rot = 90; k = await pixels(K, .5); o.pivote = [at(k, 640, 360, .3, .5), at(k, 640, 360, .5, .1)]; g.rot = 0
    const t = E.addClip(K, M.makeClip('text', { dur: 2 }), 0); t.text = { ...t.text, text: 'MMMM', size: 30 }; k = await pixels(K, .5); let blanc = 0; for (let i = 0; i < k.length; i += 4) if (k[i] > 240 && k[i + 1] > 240 && k[i + 2] > 240) blanc++; o.texte = blanc / (640 * 360)
    const X = mk(); X.assets.push(A, I); const x1 = E.addClip(X, E.clipFromAsset(X, I, { fit: 'cover', dur: 2 }), 0, { insert: true }), x2 = E.addClip(X, E.clipFromAsset(X, A, { in: 0, dur: 2 }), 5, { insert: true }); x2.trans = { id: 'fade', dur: 1 }
    o.trans = []; for (const tt of [1.4, 1.5, 2, 2.45]) { const z = await pixels(X, tt); o.trans.push([tt, at(z, 640, 360, .95, .5)]) } ; void x1
    o.gl = sc.gl.gl.getError(); return o
  })
  check('durée, taille et cadence lues', near(r.asset.duration, 8, .1) && r.asset.width === 640 && near(r.asset.fps, 30, .01) && r.asset.hasAudio, r.asset)
  check('image exacte, y compris en arrière', r.seq.every(([a, b]) => a === b), r.seq)
  check('point d’entrée', r.entree === 45, r.entree)
  check('coupe sans image perdue ni doublée', String(r.coupe) === '89,90,91', r.coupe)
  check('vitesse ×2', near(r.x2[0], 3, .001) && r.x2[1] === 60 && r.x2[2] === 120, r.x2)
  check('lecture inversée exacte', r.inverse.every(([i, n]) => n === 179 - i), r.inverse)
  check('arrêt sur image', r.fige[0] === 30 && r.fige[1] === 30 && r.fige[2] === 31, r.fige)
  check('vidéo de téléphone tournée remise droite', r.rot.taille[0] === 360 && r.rot.coins.filter(v => v > 180).length === 1, r.rot)
  check('fond vert retiré, sujet gardé', r.chroma[0][2] > 150 && r.chroma[0][1] < 130 && r.chroma[1][0] > 200, r.chroma)
  check('masque', r.masque[0][2] > 150 && r.masque[1][0] > 200, r.masque)
  check('opacité 50 %', near(r.opacite[2], (192 + 64) / 2, 12), r.opacite)
  check('déplacement', r.deplace[0][2] > 150 && r.deplace[1][1] > 150, r.deplace)
  check('mode écran', r.ecran[1] > 180 && r.ecran[2] > 180, r.ecran)
  check('noir et blanc', near(r.nb[0], r.nb[1], 3) && near(r.nb[1], r.nb[2], 3), r.nb)
  check('exposition', r.sombre[1] < 130, r.sombre)
  check('rotation 90°', r.pivote[0][2] > 150 && r.pivote[1][1] > 150, r.pivote)
  check('texte visible', r.texte > .02, r.texte)
  check('fondu progressif', r.trans[0][1][2] > 180 && r.trans[2][1][2] > 70 && r.trans[2][1][2] < 130, r.trans)
  check('aucune erreur graphique', r.gl === 0, r.gl)
})
