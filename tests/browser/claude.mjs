// Montage piloté comme par Claude : vrai serveur MCP, vraie page, vrai export.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { check, near, withPage } from './lib.mjs'

const PORT = 5247, dir = mkdtempSync(join(tmpdir(), 'raccord-')), media = f => resolve('tests/browser/media', f)
const srv = spawn(process.execPath, ['claude/server/raccord.mjs'], { env: { ...process.env, RACCORD_URL: `http://localhost:${PORT}/`, RACCORD_EXPORT_DIR: dir }, stdio: ['pipe', 'pipe', 'pipe'] })
let rest = '', n = 0, port = 0; const wait = new Map()
srv.stderr.on('data', d => { const m = /127\.0\.0\.1:(\d+)/.exec(d); if (m) port = +m[1]; else console.log(String(d).trim()) })
srv.stdout.on('data', d => { rest += d; for (let i; (i = rest.indexOf('\n')) >= 0;) { const m = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1); wait.get(m.id)?.(m) } })
const rpc = (method, params) => new Promise(ok => { const id = ++n; wait.set(id, ok); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n') })
const tool = async (name, args = {}) => { const m = await rpc('tools/call', { name, arguments: args }), c = m.result?.content ?? [], t = c.find(x => x.type === 'text')?.text ?? JSON.stringify(m.error); return { bad: !!m.result?.isError || !!m.error, text: t, image: c.find(x => x.type === 'image')?.data } }
const must = async (name, args) => { const r = await tool(name, args); if (r.bad) check(`${name} répond`, false, r.text); return r }
const shot = process.argv.includes('--vues')
try {
  const i = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Claude', version: '1' } })
  check('initialisation', i.result?.protocolVersion === '2025-06-18' && /talking-head/.test(i.result.instructions), i)
  const l = (await rpc('tools/list')).result.tools
  check('outils', l.length === 15 && l.every(t => t.inputSchema.type === 'object'), l.map(t => t.name))
  check('skill lu sans la page', /main track/.test((await tool('skill', { name: 'raccord' })).text))
  const none = await tool('state'); check('page absente : message clair', none.bad && /Connect/.test(none.text), none.text)
  const evil = await fetch(`http://127.0.0.1:${port}/events`, { headers: { Origin: 'https://example.com' } }); check('autre site refusé', evil.status === 403)
  const bare = await fetch(`http://127.0.0.1:${port}/raccord`); check('sans origine refusé', bare.status === 403)
  await withPage(PORT, async (p, errors) => {
    await p.goto(`http://localhost:${PORT}/?test=1#claude`)
    await p.getByRole('button', { name: 'Connecter', exact: true }).click()
    await p.getByText('Relié à').waitFor(); if (shot) await p.screenshot({ path: '../vues/claude-relie.png' })
    const im = await must('import', { paths: [media('compte.mp4'), media('plans.mp4'), media('la440.mp3')] }), ids = Object.fromEntries(im.text.split('\n').map(x => x.split(' | ')).map(([id, , f]) => [f, id]))
    check('import', Object.keys(ids).length === 3, im.text)
    const no = await tool('import', { paths: [resolve('package.json')] }); check('fichier non média refusé', no.bad, no.text)
    const s0 = await must('look', { asset: ids['plans.mp4'], count: 6 }); check('planche d’images', (s0.image?.length ?? 0) > 5000)
    if (shot) writeFileSync('../vues/claude-source.jpg', Buffer.from(s0.image, 'base64'))
    const T = async k => (await must('catalog', { kind: k })).text.split('\n')[0].split(' | ')[0]
    const title = await T('titles'), tr = await T('transitions'), fi = (await must('catalog', { kind: 'filters' })).text.split('\n')[2].split(' | ')[0], snd = (await must('catalog', { kind: 'sounds' })).text.split('\n')[0].split(' | ')[0]
    for (const k of ['effects', 'clip_animations', 'text_animations', 'caption_styles', 'shapes', 'fonts']) check(`catalogue ${k}`, (await must('catalog', { kind: k })).text.split('\n').length > 8)
    const e1 = await must('edit', { label: 'Montage de base', ops: [
      { op: 'project', ratio: '16:9', fps: 30 },
      { op: 'add_media', asset: ids['compte.mp4'], in: 0, out: 3, ref: 'a' },
      { op: 'add_media', asset: ids['plans.mp4'], in: 0, out: 3, ref: 'b' },
      { op: 'transition', clip: 'b', id: tr, dur: 0.4 },
      { op: 'cut_ranges', clip: 'a', ranges: [{ a: 1, b: 1.5 }, { a: 2, b: 2.2 }] },
      { op: 'add_title', title, at: 0.2, dur: 2, texts: ['Essai Claude'] },
      { op: 'add_text', at: 3, dur: 1.5, y: 0.3, style: { text: 'Écrit par Claude', size: 6, color: '#ffffff', box: { color: '#141414', opacity: 0.8 } } },
      { op: 'add_media', asset: ids['la440.mp3'], at: 0, out: 3, ref: 'm' },
      { op: 'set', clips: ['m'], props: { volume: 0.2, duck: true, fadeOut: 0.5 } },
      { op: 'set', clips: ['b'], props: { filter: { id: fi, amount: 0.5 }, adjust: { exposure: 10 }, scale: [{ t: 0, v: 1 }, { t: 3, v: 1.1 }] } },
      { op: 'add_sound', sound: snd, at: 1, volume: 0.4 },
      { op: 'marker', at: 2, name: 'Bascule' },
    ] })
    const st = JSON.parse((await must('state')).text), main = st.tracks.find(t => t.type === 'main').clips
    check('durée après coupes', near(st.project.duration, 5.3, 0.05), st.project); check('morceaux de la piste principale', main.length === 4, main.map(c => [c.start, c.end]))
    check('transition posée', main.some(c => c.transition === tr), e1.text)
    const past = await p.evaluate('RT.get().past.length'), bad = await tool('edit', { label: 'x', ops: [{ op: 'remove', clips: [main[0].id] }, { op: 'set', clips: ['inconnu'], props: { x: 0 } }] })
    check('échec : rien ne change', bad.bad && /Nothing was changed. Op 2/.test(bad.text) && past === await p.evaluate('RT.get().past.length') && (await p.evaluate('RT.get().project.clips.length')) === st.tracks.flatMap(t => t.clips).length, bad.text)
    for (const [k, ops] of Object.entries({ couleur: [{ op: 'add_text', at: 0, style: { text: 'a', color: 'red' } }], nombre: [{ op: 'split', at: 'x' }], inconnu: [{ op: 'transition', id: 'zzz' }], op: [{ op: 'format_disk' }] })) check(`valeur fausse refusée (${k})`, (await tool('edit', { label: 'x', ops })).bad)
    await must('edit', { label: 'Ordre', ops: [{ op: 'order', clips: [main[3].id, main[0].id] }] })
    check('ordre changé', JSON.parse((await must('state')).text).tracks.find(t => t.type === 'main').clips[0].id === main[3].id)
    check('annuler', /Ordre/.test((await must('undo')).text) && JSON.parse((await must('state')).text).tracks.find(t => t.type === 'main').clips[0].id === main[0].id)
    await must('edit', { label: 'Sous-titres', ops: [{ op: 'captions', cues: [{ t: 0.5, d: 1.5, text: 'Bonjour à tous' }, { t: 2.2, d: 1.5, text: '[musique douce]' }] }] })
    check('sous-titres', JSON.parse((await must('state')).text).captions?.count === 2)
    const son = await must('analyze', { what: 'loudness' }); check('niveau du mixage', /Whole mix: -\d+/.test(son.text), son.text)
    const plan = await must('analyze', { what: 'silences', clip: main[0].id }); check('silences', !plan.bad, plan.text)
    const sp = await tool('transcript'); check('parole : demande l’accord avant de télécharger', sp.bad && /allow_download/.test(sp.text), sp.text)
    const v = await must('look', { count: 9 }); check('planche du montage', (v.image?.length ?? 0) > 5000)
    if (shot) { writeFileSync('../vues/claude-montage.jpg', Buffer.from(v.image, 'base64')); await p.screenshot({ path: '../vues/claude-editeur.png' }) }
    const ex = await must('export', { name: 'Essai: Claude', height: 360, quality: 'low' }), path = ex.text.replace('Saved: ', '')
    const b = readFileSync(path); check('film enregistré', statSync(path).size > 20000 && b.toString('latin1', 4, 8) === 'ftyp' && b.includes('moov'), ex.text); check('nom nettoyé', /Essai Claude\.mp4$/.test(path), path)
    const ex2 = await must('export', { name: 'Essai: Claude', format: 'gif', height: 144, to: 1 }); check('gif enregistré', readFileSync(ex2.text.replace('Saved: ', '')).toString('latin1', 0, 3) === 'GIF', ex2.text)
    await p.getByRole('button', { name: 'Déconnecter' }).click(); await p.waitForTimeout(300)
    check('déconnexion', (await tool('state')).bad)
    if (errors.length) errors.splice(0, errors.length, ...errors.filter(e => !/ERR_CONNECTION_REFUSED|Failed to load resource/.test(e)))
  }, '/?test=1')
} finally { srv.stdin.end(); rmSync(dir, { recursive: true, force: true }) }
