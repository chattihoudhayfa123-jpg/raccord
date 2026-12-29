import { L } from './i18n.ts'
import { native } from './files.ts'
import { toast } from './store.ts'

/** Installe le service worker de la version web. L'application de bureau et celle d'Android ont déjà leurs fichiers. */
export function goOffline() {
  if (native || !import.meta.env.PROD || !('serviceWorker' in navigator)) return
  void navigator.serviceWorker.register('./sw.js').then(reg => {
    const tell = (w: ServiceWorker | null) => { if (w && navigator.serviceWorker.controller) toast(L('Une nouvelle version sera prête à la prochaine ouverture de Raccord', 'A new version will be ready the next time you open Raccord')) }
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') tell(w) }) })
  }).catch(() => {})
}
/** Fichier .raccord ouvert depuis le système, quand Raccord est installé par le navigateur. */
export function onLaunchFile(cb: (f: File) => void) {
  const q = (window as { launchQueue?: { setConsumer(f: (p: { files: { getFile(): Promise<File> }[] }) => void): void } }).launchQueue
  q?.setConsumer(p => { const f = p.files[0]; if (f) void f.getFile().then(cb) })
}
