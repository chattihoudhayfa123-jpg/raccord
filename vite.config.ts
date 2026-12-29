import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Écrit sw.js avec la liste des fichiers à garder hors ligne ; les plus lourds sont gardés à leur premier usage. */
const offline = (): Plugin => ({
  name: 'raccord-offline', apply: 'build',
  closeBundle() {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
    copyFileSync('THIRD-PARTY.md', 'dist/licences.txt')
    const files = walk('dist').filter(f => !/sw\.js$/.test(f) && !/[\\/]models[\\/]/.test(f) && statSync(f).size < 2e6), hash = createHash('sha256')
    for (const f of files) hash.update(f).update(readFileSync(f))
    const list = ['./', ...files.map(f => './' + relative('dist', f).replaceAll('\\', '/')).filter(f => f !== './index.html')]
    writeFileSync('dist/sw.js', readFileSync('src/sw.js', 'utf8').replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace(/FILES = __FILES__/, 'FILES = ' + JSON.stringify(list)))
  },
})

export default defineConfig({
  base: './',
  plugins: [react(), offline()],
  worker: { format: 'es' },
  // Listées d'avance : sans cela, le serveur recharge la page quand il les découvre.
  optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'immer', 'lucide-react', 'mediabunny', 'gifenc', 'fflate', '@anthropic-ai/sdk', 'signalsmith-stretch', '@shiguredo/rnnoise-wasm', '@huggingface/transformers', '@mediapipe/tasks-vision'] },
  server: { port: 5190, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
})
