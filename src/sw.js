// Service worker : Raccord s'ouvre et fonctionne sans réseau après la première visite.
// La liste des fichiers et la version sont remplis à la construction (vite.config.ts).
const SHELL = 'raccord-__VERSION__', HEAVY = 'raccord-lourd-1', FILES = __FILES__
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))))
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('raccord-') && k !== SHELL && k !== HEAVY) await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope) || e.request.headers.has('range')) return
  e.respondWith((async () => {
    const shell = await caches.open(SHELL), hit = await shell.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })
    if (hit) return hit
    // Modèles et moteurs : gardés à leur premier usage, trop lourds pour être pris d'office.
    const heavy = /\.(wasm|tflite)$|\/models\/|\/assets\//.test(u.pathname), kept = heavy && await caches.match(e.request)
    if (kept) return kept
    const r = await fetch(e.request)
    if (heavy && r.ok && r.status === 200) { const copy = r.clone(); e.waitUntil(caches.open(HEAVY).then(c => c.put(e.request, copy)).catch(() => {})) }
    return r
  })())
})
