import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { createServer as http } from 'node:http'
import test from 'node:test'
import { merge, redis, seal, start, unseal } from './server.mjs'
const SITE = 'https://raccord.onrender.com', UA = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', KEY = 'cle-d-essai'
const hit = (s, m, h = {}) => fetch(`http://127.0.0.1:${s.port}/v`, { method: 'POST', body: typeof m === 'string' ? m : JSON.stringify(m), headers: { origin: SITE, 'user-agent': UA, 'x-forwarded-for': '1.2.3.4', 'accept-language': 'fr-FR', ...h } })
const stats = (s, k = KEY) => fetch(`http://127.0.0.1:${s.port}/api/stats`, { headers: { authorization: 'Bearer ' + k } })
const with_ = (o, f) => async () => { const s = await start({ key: KEY, origins: [SITE], ...o }); try { await s.ready; await f(s) } finally { await s.close() } }
const today = async s => { const j = await (await stats(s)).json(); return j.days[j.today] ?? {} }

test('compte vues, visiteurs, téléchargements', with_({}, async s => {
  await hit(s, { k: 'view', p: '/', r: 'www.example.org' }); await hit(s, { k: 'view', p: '/en/' }); await hit(s, { k: 'view', p: '/' }, { 'x-forwarded-for': '5.6.7.8' }); await hit(s, { k: 'dl', f: 'Raccord-Windows.exe' }); await hit(s, { k: 'app' })
  assert.deepEqual(await today(s), { v: 3, 'p:/': 2, u: 2, 'o:Windows': 2, 'l:fr': 2, 'r:example.org': 1, 'p:/en/': 1, dl: 1, 'f:Raccord-Windows.exe': 1, app: 1 })
}))
test('ignore robots, refus de suivi, valeurs inconnues et messages cassés', with_({}, async s => {
  await hit(s, { k: 'view', p: '/' }, { 'user-agent': 'Googlebot/2.1' }); await hit(s, { k: 'view', p: '/' }, { dnt: '1' }); await hit(s, { k: 'view', p: '/' }, { 'sec-gpc': '1' }); await hit(s, { k: 'view', p: '/<script>' }); await hit(s, { k: 'dl', f: 'virus.exe' }); await hit(s, '{'); await hit(s, 'null'); await hit(s, { k: 'view', p: '/', r: '<b>' })
  assert.deepEqual(await today(s), { v: 1, 'p:/': 1, u: 1, 'o:Windows': 1, 'l:fr': 1 })
}))
test('refuse les autres sites, les gros messages et les mauvaises clés', with_({}, async s => {
  assert.equal((await hit(s, { k: 'view', p: '/' }, { origin: 'https://example.com' })).status, 403)
  const big = await hit(s, 'x'.repeat(5000)).then(r => r.status, () => 413); assert.equal(big, 413)
  assert.equal((await stats(s, 'non')).status, 401); assert.equal((await stats(s, '')).status, 401)
}))
test('sans clé configurée, rien n’est lisible', with_({ key: '' }, async s => { assert.equal((await stats(s, '')).status, 401); assert.equal((await fetch(`http://127.0.0.1:${s.port}/backup`)).status, 404) }))
test('un visiteur qui s’acharne est plafonné', with_({}, async s => { for (let i = 0; i < 6; i++) await Promise.all(Array.from({ length: 40 }, () => hit(s, { k: 'app' }))); assert.equal((await today(s)).app, 200) }))
test('ne garde ni adresse ni navigateur', async () => { let kept = ''; const s = await start({ key: KEY, origins: [SITE], store: { get: async () => null, set: async (k, v) => { kept = v } } }); await s.ready; await hit(s, { k: 'view', p: '/' }); await s.close(); assert.ok(kept.includes('"v":1') && !kept.includes('1.2.3.4') && !kept.includes('Chrome')) })
test('reprend le stockage au démarrage', async () => { let kept = null; const store = { get: async () => kept, set: async (k, v) => { kept = v } }; let s = await start({ key: KEY, origins: [SITE], store }); await s.ready; await hit(s, { k: 'view', p: '/' }); await s.close(); s = await start({ key: KEY, origins: [SITE], store }); await s.ready; await hit(s, { k: 'view', p: '/' }); const t = await today(s); await s.close(); assert.equal(t.v, 2); assert.equal(t.u, 1) })
test('stockage vide : repart de la sauvegarde chiffrée', async () => {
  let s = await start({ key: KEY, origins: [SITE] }); await hit(s, { k: 'view', p: '/' }); const b = await (await fetch(`http://127.0.0.1:${s.port}/backup`)).text(); await s.close(); assert.ok(!b.includes('days'))
  const h = http((q, r) => r.end(b)); await new Promise(r => h.listen(0, r)); s = await start({ key: KEY, origins: [SITE], backup: `http://127.0.0.1:${h.address().port}/` }); await s.ready; const t = await today(s); await s.close(); h.close(); assert.equal(t.v, 1)
  assert.throws(() => unseal(seal({ a: 1 }, 'x'), 'y'))
})
test('fusion : garde la plus grande valeur', () => assert.deepEqual(merge({ since: '2026-12-30', days: { a: { v: 2 } } }, { since: '2026-12-29', days: { a: { v: 1, u: 1 }, b: { v: 4 } } }), { since: '2026-12-29', days: { a: { v: 2, u: 1 }, b: { v: 4 } } }))
test('client Redis : mot de passe, accents, réponse en morceaux', async () => {
  const mem = {}, srv = createServer(c => c.on('data', d => { const p = d.toString().split('\r\n').filter(x => x && !/^[*$]\d+$/.test(x)); let out = ''; for (let i = 0; i < p.length; i++) { if (p[i] === 'AUTH') { out += '+OK\r\n'; i += 1 } else if (p[i] === 'SET') { mem[p[i + 1]] = p[i + 2]; out += '+OK\r\n'; i += 2 } else if (p[i] === 'GET') { const v = mem[p[i + 1]]; out += v === undefined ? '$-1\r\n' : `$${Buffer.byteLength(v)}\r\n${v}\r\n`; i++ } } const b = Buffer.from(out); c.write(b.subarray(0, 7)); setTimeout(() => c.write(b.subarray(7)), 20) }))
  await new Promise(r => srv.listen(0, r)); const r = redis(`redis://:secret@127.0.0.1:${srv.address().port}`)
  assert.equal(await r.get('k'), null); await r.set('k', '{"é":1}'); assert.equal(await r.get('k'), '{"é":1}'); srv.close()
})
