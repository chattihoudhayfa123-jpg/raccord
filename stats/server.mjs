/**
 * Compteur de visites de Raccord. Aucun cookie, aucune adresse IP gardée, aucun outil tiers.
 * Un visiteur unique = une empreinte (IP + navigateur + sel tiré au sort chaque jour), oubliée le lendemain.
 */
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { connect as tls } from 'node:tls'
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const PAGES = new Set(['/', '/en/', '/claude.html', '/en/claude.html', '/confidentialite.html', '/en/privacy.html', '/404.html'])
const FILES = new Set(['Raccord-Windows.exe', 'Raccord-Mac-AppleSilicon.dmg', 'Raccord-Mac-Intel.dmg', 'Raccord-Linux.AppImage', 'Raccord-Linux.deb', 'Raccord-Android.apk', 'Raccord-Claude.mcpb'])
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|axios|node|facebookexternalhit|whatsapp|scan/i
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10)
const fresh = () => ({ v: 1, since: day(), days: {}, today: { d: '', salt: '', seen: [] } })

/** Client Redis réduit à GET et SET, pour ne dépendre de rien. */
export function redis(address) {
  const u = new URL(address), ask = (...cmds) => new Promise((ok, no) => {
    const s = u.protocol === 'rediss:' ? tls({ host: u.hostname, port: +(u.port || 6379), servername: u.hostname }) : connect(+(u.port || 6379), u.hostname)
    let b = Buffer.alloc(0)
    const out = [], end = (f, x) => { s.destroy(); f(x) }
    s.setTimeout(8000, () => end(no, new Error('redis : délai dépassé'))); s.on('error', e => end(no, e))
    s.on('data', d => {
      b = Buffer.concat([b, d])
      for (let i; (i = b.indexOf('\r\n')) >= 0;) {
        const h = b.toString('utf8', 0, i)
        if (h[0] === '-') return end(no, new Error(h.slice(1)))
        if (h[0] === '$' && h !== '$-1') { const n = +h.slice(1); if (b.length < i + 4 + n) return; out.push(b.toString('utf8', i + 2, i + 2 + n)); b = b.subarray(i + 4 + n) } else { out.push(h === '$-1' ? null : h.slice(1)); b = b.subarray(i + 2) }
        if (out.length === cmds.length) return end(ok, out.at(-1))
      }
    })
    s.write(cmds.map(c => `*${c.length}\r\n${c.map(x => `$${Buffer.byteLength(x)}\r\n${x}\r\n`).join('')}`).join(''))
  })
  const auth = u.password ? [['AUTH', ...(u.username ? [decodeURIComponent(u.username)] : []), decodeURIComponent(u.password)]] : []
  return { get: k => ask(...auth, ['GET', k]), set: (k, v) => ask(...auth, ['SET', k, v]) }
}
export function seal(o, key) { const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', scryptSync(key, salt, 32), iv), d = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return Buffer.concat([salt, iv, c.getAuthTag(), d]).toString('base64') }
export function unseal(s, key) { const b = Buffer.from(s, 'base64'), c = createDecipheriv('aes-256-gcm', scryptSync(key, b.subarray(0, 16), 32), b.subarray(16, 28)); c.setAuthTag(b.subarray(28, 44)); return JSON.parse(Buffer.concat([c.update(b.subarray(44)), c.final()]).toString()) }
const valid = o => o?.v === 1 && o.days && Object.entries(o.days).every(([d, x]) => /^\d{4}-\d\d-\d\d$/.test(d) && x && Object.values(x).every(n => Number.isSafeInteger(n) && n >= 0))
/** Réunit deux relevés : pour chaque compteur, la plus grande valeur connue. */
export function merge(a, b) { for (const [d, x] of Object.entries(b.days)) { const y = (a.days[d] ??= {}); for (const [k, n] of Object.entries(x)) y[k] = Math.max(y[k] ?? 0, n) } if (b.since < a.since) a.since = b.since; return a }

export async function start({ port = 0, key = '', origins = [], store = null, backup = '', now = Date.now } = {}) {
  let db = fresh(), dirty = false, timer = null, state = store ? 'connecting' : 'memory'
  const hits = new Map(), digest = createHash('sha256').update(key).digest()
  async function load() {
    if (store) { try { const s = await store.get('raccord'); state = 'ok'; if (s) { const o = JSON.parse(s); if (valid(o)) { const mine = db; db = merge(o, mine); if (mine.today.d) db.today = mine.today; return } } } catch (e) { state = 'error'; console.error('stockage :', e.message) } }
    // Stockage vide : on repart de la dernière sauvegarde publiée, illisible sans la clé.
    if (backup && key) try { const r = await fetch(backup, { signal: AbortSignal.timeout(10000) }); if (r.ok) { const o = unseal((await r.text()).trim(), key); if (valid(o)) { merge(db, o); dirty = true; console.log('sauvegarde reprise') } } } catch (e) { console.error('sauvegarde :', e.message) }
  }
  async function flush() { clearTimeout(timer); timer = null; if (!dirty || !store) return; dirty = false; try { await store.set('raccord', JSON.stringify(db)); state = 'ok' } catch (e) { dirty = true; state = 'error'; console.error('stockage :', e.message); later(30000) } }
  const later = (ms = 3000) => { dirty = true; timer ??= setTimeout(flush, ms); timer.unref?.() }
  const add = k => { const x = (db.days[day(now())] ??= {}); if (k in x || Object.keys(x).length < 400) x[k] = (x[k] ?? 0) + 1 }
  function visit(req, m) {
    const ua = String(req.headers['user-agent'] ?? ''), ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',')[0].trim(), t = day(now())
    if (!ua || BOT.test(ua) || req.headers.dnt === '1' || req.headers['sec-gpc'] === '1') return
    if (db.today.d !== t) db.today = { d: t, salt: randomBytes(16).toString('hex'), seen: [] }
    const id = createHash('sha256').update(`${db.today.salt}|${ip}|${ua}`).digest('base64url').slice(0, 12)
    // Personne ne télécharge ou ne visite 200 fois par jour : au-delà, on n'ajoute plus rien.
    const n = (hits.get(id) ?? 0) + 1; if (hits.size > 50000) hits.clear(); hits.set(id, n); if (n > 200) return
    if (m.k === 'dl') { if (!FILES.has(m.f)) return; add('dl'); add('f:' + m.f) } else if (m.k === 'app') add('app')
    else if (m.k === 'view') {
      if (!PAGES.has(m.p)) return
      add('v'); add('p:' + m.p)
      if (!db.today.seen.includes(id) && db.today.seen.length < 20000) {
        db.today.seen.push(id); add('u')
        const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Autre'
        add('o:' + os); add('l:' + (/^[a-z]{2}/.exec(String(req.headers['accept-language'] ?? '').toLowerCase())?.[0] ?? '?'))
        if (typeof m.r === 'string' && /^[a-z0-9.-]{3,80}$/.test(m.r)) add('r:' + m.r.replace(/^www\./, ''))
      }
    } else return
    later()
  }
  const allowed = h => { const s = /^Bearer (.+)$/.exec(h ?? '')?.[1]; return !!key && !!s && timingSafeEqual(createHash('sha256').update(s).digest(), digest) }
  let sealed = { at: -1e9, text: '' }
  const calm = setInterval(() => hits.clear(), 864e5); calm.unref()
  const server = createServer((req, res) => {
    const o = req.headers.origin, ok = origins.includes(o), head = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin', Vary: 'Origin', ...(ok ? { 'Access-Control-Allow-Origin': o } : {}) }
    const send = (c, b) => res.writeHead(c, { ...head, 'Content-Type': 'application/json' }).end(b === undefined ? '' : JSON.stringify(b)), path = req.url.split('?')[0]
    if (req.method === 'OPTIONS') return res.writeHead(204, { ...head, 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '86400' }).end()
    if (req.method === 'GET' && path === '/health') return send(200, { ok: true, store: state })
    // Chiffrée : la publier ne révèle rien.
    if (req.method === 'GET' && path === '/backup') {
      if (!key) return send(404)
      // Le chiffrement est volontairement lent : une copie par minute au plus.
      if (now() - sealed.at > 60000) sealed = { at: now(), text: seal({ ...db, today: { d: '', salt: '', seen: [] } }, key) }
      return res.writeHead(200, { ...head, 'Content-Type': 'text/plain' }).end(sealed.text)
    }
    if (req.method === 'POST' && path === '/v') {
      if (!ok) return send(403)
      let b = ''
      req.on('data', d => { b += d; if (b.length > 1024) { send(413); req.destroy() } })
      return req.on('end', () => { try { const m = JSON.parse(b); if (m && typeof m === 'object') visit(req, m) } catch { /* message illisible : ignoré */ } if (!res.headersSent) send(204) })
    }
    if (req.method === 'GET' && path === '/api/stats') {
      if (!allowed(req.headers.authorization)) return send(401)
      return send(200, { since: db.since, today: day(now()), days: db.days, store: state })
    }
    send(404)
  })
  server.requestTimeout = 15000; server.headersTimeout = 10000
  await new Promise(r => server.listen(port, r))
  const ready = load()
  return { port: server.address().port, ready, flush, close: async () => { clearInterval(calm); await flush(); server.closeAllConnections(); await new Promise(r => server.close(r)) } }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const e = process.env, s = await start({ port: +(e.PORT || 3000), key: e.STATS_KEY ?? '', origins: (e.SITE_ORIGIN ?? 'https://raccord.onrender.com').split(','), store: e.REDIS_URL ? redis(e.REDIS_URL) : null, backup: e.BACKUP_URL ?? '' })
  console.log('statistiques sur le port', s.port)
  process.on('SIGTERM', () => void s.close().then(() => process.exit(0)))
}
