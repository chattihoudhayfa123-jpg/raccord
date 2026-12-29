// Tableau de bord. Les étiquettes viennent de visites : elles sont toujours écrites comme du texte, jamais comme du HTML.
const API = window.RACCORD_STATS ?? 'https://raccord-stats.onrender.com', DEMO = new URLSearchParams(location.search).has('demo'), $ = id => document.getElementById(id)
const METRICS = [['u', 'Visiteurs', 'Personnes différentes chaque jour, additionnées sur la période.'], ['v', 'Pages vues', 'Toutes les pages du site ouvertes.'], ['dl', 'Téléchargements', 'Clics sur un fichier à télécharger. Un clic ne garantit pas que le fichier a été installé.'], ['app', 'Ouvertures en ligne', 'Clics sur « Ouvrir dans le navigateur ».']]
const NAMES = { '/': 'Accueil', '/en/': 'Accueil (anglais)', '/claude.html': 'Guide Claude', '/en/claude.html': 'Guide Claude (anglais)', '/confidentialite.html': 'Confidentialité', '/en/privacy.html': 'Confidentialité (anglais)', '/404.html': 'Page introuvable' }
const nf = new Intl.NumberFormat('fr-FR'), df = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }), ds = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
let langs; try { langs = new Intl.DisplayNames('fr', { type: 'language' }) } catch { /* noms de langues absents */ }
let data = null, span = 30, metric = 'u'
const store = { get: () => { try { return localStorage.getItem('raccord.stats') } catch { return null } }, set: k => { try { k ? localStorage.setItem('raccord.stats', k) : localStorage.removeItem('raccord.stats') } catch { /* stockage refusé */ } } }
let key = store.get()
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const sv = (tag, at = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); e.append(...kids); return e }
const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10)

/** Les jours d'une période, y compris ceux sans visite. */
function days(n, back = 0) {
  const first = [data.since, ...Object.keys(data.days)].sort()[0], len = n || Math.round((Date.parse(data.today) - Date.parse(first)) / 864e5) + 1, end = plus(data.today, -back * len)
  return Array.from({ length: len }, (_, i) => { const d = plus(end, i - len + 1); return { d, x: data.days[d] ?? {} } })
}
const sum = (list, k) => list.reduce((s, o) => s + (o.x[k] ?? 0), 0)

function tiles(now) {
  const first = [data.since, ...Object.keys(data.days)].sort()[0], old = span && plus(data.today, -2 * span + 1) >= first ? days(span, 1) : null
  $('tiles').replaceChildren(...METRICS.map(([k, name]) => {
    const n = sum(now, k), o = old && sum(old, k), diff = o ? Math.round(((n - o) / o) * 100) : null
    const b = el('button', { type: 'button', onclick: () => { metric = k; draw(); $('tiles').querySelector('[aria-pressed=true]').focus() } }, el('span', { textContent: name }), el('b', { textContent: nf.format(n) }), el('small', { textContent: diff === null ? (span ? 'pas encore de comparaison' : `depuis le ${df.format(new Date(first))}`) : `${diff > 0 ? '+' : ''}${diff} % par rapport aux ${span} jours d’avant` }))
    b.setAttribute('aria-pressed', String(metric === k)); return b
  }))
}
function chart(now) {
  const box = $('chart'), W = box.clientWidth || 800, H = 280, L = 44, B = 28, [, name, text] = METRICS.find(m => m[0] === metric), max = Math.max(1, ...now.map(o => o.x[metric] ?? 0))
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = Math.max(1, [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw)), top = Math.ceil(max / step) * step
  const y = v => 8 + (H - B - 8) * (1 - v / top), cw = (W - L) / now.length, bw = Math.min(24, Math.max(1, cw - 2))
  $('title').textContent = `${name} par jour`; $('explain').textContent = text
  const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': `${name} par jour` })
  for (let v = 0; v <= top; v += step) s.append(sv('line', { class: 'grid', x1: L, x2: W, y1: y(v), y2: y(v) }), sv('text', { x: L - 10, y: y(v) + 4, 'text-anchor': 'end' }, nf.format(v)))
  const every = Math.max(1, Math.ceil(now.length / Math.max(2, Math.floor((W - L) / 90)))), tip = el('div', { className: 'tip', hidden: true })
  now.forEach((o, i) => {
    const v = o.x[metric] ?? 0, x = L + i * cw + (cw - bw) / 2, h = y(0) - y(v), r = Math.min(4, bw / 2, h), g = sv('g', { class: 'day', tabindex: i === now.length - 1 ? 0 : -1, role: 'img', 'aria-label': `${df.format(new Date(o.d))} : ${nf.format(v)}` })
    g.append(sv('rect', { class: 'hit', x: L + i * cw, y: 8, width: cw, height: H - B - 8, fill: 'transparent' }))
    if (v) g.append(sv('path', { class: 'mark', d: `M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }))
    const show = () => { tip.replaceChildren(el('b', { textContent: nf.format(v) }), df.format(new Date(o.d))); tip.hidden = false; tip.style.left = Math.min(W - tip.offsetWidth, Math.max(0, L + (i + 0.5) * cw - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(0, y(v) - tip.offsetHeight - 8) + 'px' }
    g.addEventListener('pointerenter', show); g.addEventListener('focus', show); g.addEventListener('pointerleave', () => { tip.hidden = true }); g.addEventListener('blur', () => { tip.hidden = true })
    g.addEventListener('keydown', e => { const to = e.key === 'ArrowLeft' ? g.previousElementSibling : e.key === 'ArrowRight' ? g.nextElementSibling : null; if (to?.classList.contains('day')) { e.preventDefault(); g.setAttribute('tabindex', -1); to.setAttribute('tabindex', 0); to.focus() } })
    s.append(g)
  })
  now.forEach((o, i) => { if ((now.length - 1 - i) % every === 0) s.append(sv('text', { x: Math.min(W - 20, L + (i + 0.5) * cw), y: H - 6, 'text-anchor': 'middle' }, ds.format(new Date(o.d)))) })
  box.replaceChildren(s, tip)
}
function lists(now) {
  const total = pre => { const m = new Map(); for (const { x } of now) for (const k in x) if (k.startsWith(pre)) m.set(k.slice(2), (m.get(k.slice(2)) ?? 0) + x[k]); return [...m].sort((a, b) => b[1] - a[1]) }
  const lang = c => { if (c === '?') return 'Inconnue'; try { return langs?.of(c) ?? c } catch { return c } }
  $('lists').replaceChildren(...[['Fichiers téléchargés', 'f:', x => x, 'Aucun téléchargement sur cette période.'], ['D’où viennent les visiteurs', 'r:', x => x, 'Personne n’est venu d’un autre site sur cette période.'], ['Pages', 'p:', x => NAMES[x] ?? x, 'Aucune page vue.'], ['Systèmes', 'o:', x => x, 'Aucune visite.'], ['Langues', 'l:', lang, 'Aucune visite.']].map(([title, pre, name, none]) => {
    const all = total(pre), rows = all.slice(0, 8), rest = all.slice(8).reduce((s, r) => s + r[1], 0), top = rows[0]?.[1] ?? 1
    if (rest) rows.push(['', rest])
    return el('section', { className: 'card' }, el('h2', { textContent: title }), rows.length ? el('ol', {}, ...rows.map(([k, n]) => { const t = k ? name(k) : 'Autres', bar = el('i'); bar.style.width = Math.max(1, Math.min(100, (n / top) * 100)) + '%'; return el('li', {}, el('span', { textContent: t, title: t }), el('span', { textContent: nf.format(n) }), bar) })) : el('p', { textContent: none }))
  }))
}
function table(now) {
  const row = (t, cells) => el('tr', {}, ...cells.map(c => el(t, { textContent: c })))
  $('table').replaceChildren(el('thead', {}, row('th', ['Jour', ...METRICS.map(m => m[1])])), el('tbody', {}, ...[...now].reverse().map(o => row('td', [df.format(new Date(o.d)), ...METRICS.map(([k]) => nf.format(o.x[k] ?? 0))]))))
}
function draw() {
  const now = days(span)
  for (const b of document.querySelectorAll('[data-days]')) b.setAttribute('aria-pressed', String(+b.dataset.days === span))
  $('login').hidden = true; $('board').hidden = false; tiles(now); chart(now); lists(now); table(now)
}
function login(text = '') { $('board').hidden = true; $('login').hidden = false; $('state').textContent = text; $('key').focus() }
async function load() {
  if (DEMO) { data = demo(); $('demo').hidden = false; return draw() }
  if (!key) return login()
  $('board').classList.add('dim'); $('state').textContent = 'Chargement'
  const slow = setTimeout(() => { $('state').textContent = 'Le compteur se réveille, cela prend jusqu’à une minute' }, 4000)
  try {
    const r = await fetch(API + '/api/stats', { headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(110000) })
    if (r.status === 401) { key = null; store.set(null); return login('Cette clé n’est pas la bonne') }
    if (!r.ok) throw new Error(String(r.status))
    data = await r.json(); store.set(key); draw()
    $('state').textContent = data.store === 'ok' ? `Mis à jour à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Le stockage ne répond pas : les chiffres récents peuvent manquer'
  } catch { $('state').textContent = 'Le compteur ne répond pas. Réessayez dans une minute.'; if (!data) login($('state').textContent) } finally { clearTimeout(slow); $('board').classList.remove('dim') }
}
function demo() {
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, today = new Date().toISOString().slice(0, 10), out = {}
  for (let i = 0; i < 75; i++) { const u = Math.round((12 + (75 - i) * 1.1) * (0.6 + rnd() * 0.8)), v = Math.round(u * (1.4 + rnd() * 0.5)), dl = Math.round(u * 0.22), w = Math.round(dl * 0.6), m = Math.round(dl * 0.2); out[plus(today, -i)] = { u, v, dl, app: Math.round(u * 0.17), 'f:Raccord-Windows.exe': w, 'f:Raccord-Android.apk': m, 'f:Raccord-Mac-AppleSilicon.dmg': Math.max(0, dl - w - m), 'p:/': Math.round(v * 0.7), 'p:/en/': Math.round(v * 0.2), 'p:/claude.html': Math.round(v * 0.1), 'o:Windows': Math.round(u * 0.55), 'o:Android': Math.round(u * 0.3), 'o:macOS': Math.round(u * 0.15), 'l:fr': Math.round(u * 0.8), 'l:en': Math.round(u * 0.2), 'r:exemple-forum.fr': Math.round(u * 0.3), 'r:exemple-moteur.com': Math.round(u * 0.2) } }
  return { since: plus(today, -74), today, days: out, store: 'ok' }
}
$('login').addEventListener('submit', e => { e.preventDefault(); key = $('key').value.trim(); $('key').value = ''; void load() })
$('reload').addEventListener('click', () => void load())
$('out').addEventListener('click', () => { key = null; data = null; store.set(null); login() })
$('csv').addEventListener('click', () => {
  const rows = [['jour', ...METRICS.map(m => m[1])], ...days(span).map(o => [o.d, ...METRICS.map(([k]) => o.x[k] ?? 0)])], a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.join(';')).join('\r\n')], { type: 'text/csv' })), download: `raccord-${data.today}.csv` })
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
})
document.querySelectorAll('[data-days]').forEach(b => b.addEventListener('click', () => { span = +b.dataset.days; draw() }))
let again; addEventListener('resize', () => { clearTimeout(again); again = setTimeout(() => { if (data && !$('board').hidden) draw() }, 120) })
void load()
