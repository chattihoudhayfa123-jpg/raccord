import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './ui/App.tsx'
import { L } from './i18n.ts'
import { restoreFonts } from './files.ts'

void restoreFonts().catch(() => {})
const root = document.getElementById('root')!
if (!('VideoDecoder' in window) || !document.createElement('canvas').getContext('webgl2')) {
  root.innerHTML = `<main class="home"><div class="in"><h1>${L('Ce navigateur est trop ancien pour Raccord', 'This browser is too old for Raccord')}</h1><p>${L('Il manque le décodage vidéo (WebCodecs) ou WebGL 2. Mettez à jour Chrome, Edge, Firefox ou Safari, ou installez l’application.', 'Video decoding (WebCodecs) or WebGL 2 is missing. Update Chrome, Edge, Firefox or Safari, or install the app.')}</p></div></main>`
} else createRoot(root).render(<App />)
if (new URLSearchParams(location.search).has('test')) void import('./store.ts').then(s => import('./engine/export.ts').then(x => Object.assign(window, { RT: { ...s, ...x, get player() { return s.player } } })))
