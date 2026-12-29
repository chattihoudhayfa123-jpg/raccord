/** Application de bureau : une fenêtre qui sert l'application depuis le disque, sans réseau. */
const { app, BrowserWindow, Menu, desktopCapturer, ipcMain, net, protocol, session, shell } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs')

const ROOT = path.join(__dirname, 'app'), ORIGIN = 'app://raccord', fr = () => app.getLocale().startsWith('fr')
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])
if (process.env.RACCORD_TEST) app.setPath('userData', path.join(app.getPath('temp'), 'raccord-essai-' + process.pid))
else if (!app.requestSingleInstanceLock()) app.quit()

let win = null, ready = false
const waiting = [], shared = new Map()
/** Un projet ouvert depuis le système est servi sous une adresse à usage unique. */
function open(file) {
  if (!/\.raccord$/i.test(file) || !fs.existsSync(file)) return
  if (!ready) return void waiting.push(file)
  const id = require('node:crypto').randomUUID()
  shared.set(id, file)
  win.webContents.send('open', { name: path.basename(file), url: `${ORIGIN}/__open/${id}` })
}
app.on('open-file', (e, f) => { e.preventDefault(); open(f) })
app.on('second-instance', (_e, argv) => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } argv.slice(1).forEach(open) })
ipcMain.on('ready', () => { ready = true; for (const f of waiting.splice(0)) open(f) })

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', svg: 'image/svg+xml', json: 'application/json', webmanifest: 'application/manifest+json', woff2: 'font/woff2', woff: 'font/woff', png: 'image/png' }
async function serve(req) {
  const u = new URL(req.url)
  if (u.host !== 'raccord') return new Response('', { status: 404 })
  const p = decodeURIComponent(u.pathname)
  if (p.startsWith('/__open/')) { const id = p.slice(8), f = shared.get(id); shared.delete(id); return f ? net.fetch(pathToFileURL(f).href) : new Response('', { status: 404 }) }
  const file = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p))
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('', { status: 403 })
  try {
    const r = await net.fetch(pathToFileURL(file).href), type = TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream'
    return new Response(r.body, { status: r.status, headers: { 'content-type': type, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless' } })
  } catch { return new Response('', { status: 404 }) }
}
/** Choix de l'écran ou de la fenêtre à enregistrer. */
async function pickSource() {
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } })
  return new Promise(done => {
    const w = new BrowserWindow({ parent: win, modal: true, width: 760, height: 560, resizable: false, minimizable: false, title: fr() ? 'Que faut-il enregistrer ?' : 'What should be recorded?', backgroundColor: '#1b1b1b', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'picker.cjs'), sandbox: true } })
    let chosen = null
    const pick = (e, id) => { if (e.sender === w.webContents) { chosen = sources.find(s => s.id === id) ?? null; w.close() } }
    ipcMain.on('pick', pick)
    w.webContents.on('did-finish-load', () => w.webContents.send('sources', { fr: fr(), list: sources.map(s => ({ id: s.id, name: s.name, img: s.thumbnail.toDataURL() })) }))
    w.on('closed', () => { ipcMain.off('pick', pick); done(chosen) })
    void w.loadFile(path.join(__dirname, 'picker.html'))
  })
}
const ALLOWED = new Set(['media', 'display-capture', 'fileSystem', 'fullscreen', 'local-network-access', 'local-network', 'loopback-network', 'clipboard-sanitized-write', 'clipboard-read', 'persistent-storage', 'local-fonts', 'screen-wake-lock'])
function create() {
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 360, minHeight: 480, backgroundColor: '#141414', show: false, autoHideMenuBar: true, title: 'Raccord', icon: process.platform === 'linux' ? path.join(ROOT, 'icon-512.png') : undefined, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } })
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => { win = null; ready = false })
  win.webContents.on('did-start-navigation', e => { if (e.isMainFrame && !e.isSameDocument) ready = false })
  // Rien ne s'ouvre dans la fenêtre à part l'application ; les liens web vont dans le navigateur.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) { e.preventDefault(); if (/^https:\/\//.test(url)) void shell.openExternal(url) } })
  // Montage non enregistré ou export en cours : la page le signale, on demande avant de fermer.
  win.webContents.on('will-prevent-unload', e => {
    const n = require('electron').dialog.showMessageBoxSync(win, { type: 'question', buttons: fr() ? ['Rester', 'Quitter'] : ['Stay', 'Quit'], defaultId: 0, cancelId: 0, message: fr() ? 'Un travail est en cours. Quitter quand même ?' : 'Work is in progress. Quit anyway?' })
    if (n === 1) e.preventDefault()
  })
  void win.loadURL(`${ORIGIN}/index.html${process.env.RACCORD_TEST ? '?test=1' : ''}`)
}
function menu() {
  const mac = process.platform === 'darwin'
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { label: fr() ? 'Édition' : 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }, { label: fr() ? 'Présentation' : 'View', submenu: [{ role: 'togglefullscreen' }] }, { role: 'windowMenu' }]) : null)
}
app.whenReady().then(() => {
  protocol.handle('app', serve)
  const s = session.defaultSession, ours = u => typeof u === 'string' && u.startsWith(ORIGIN)
  s.setPermissionRequestHandler((wc, p, ok, d) => ok(ALLOWED.has(p) && ours(d.requestingUrl ?? wc?.getURL())))
  s.setPermissionCheckHandler((_wc, p, origin) => ALLOWED.has(p) && ours(origin))
  s.setDisplayMediaRequestHandler(async (_r, ok) => { const v = await pickSource().catch(() => null); if (!v) return ok({}); ok(process.platform === 'win32' ? { video: v, audio: 'loopback' } : { video: v }) }, { useSystemPicker: true })
  menu(); create()
  process.argv.slice(1).forEach(open)
  app.on('activate', () => { if (!win) create() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
