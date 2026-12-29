/**
 * Prépare public/models : modèles de vision (gardés dans le dépôt) et moteur WASM (recopié depuis node_modules, hors du dépôt).
 * À lancer avant `vite` et `vite build`. Sans réseau si les modèles sont déjà là.
 */
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'public', 'models')
/** Modèles MediaPipe, licence Apache 2.0 d'après leurs fiches (« model cards »). L'empreinte garantit le fichier testé. */
const MODELS = [
  ['selfie_segmenter_landscape.tflite', 'image_segmenter/selfie_segmenter_landscape/float16/latest', '490e9ea734313e0de10fa0cd9e3c6133e36ea4db2b7a49bde9ef019f72796b8e'],
  ['blaze_face_full_range.tflite', 'face_detector/blaze_face_full_range/float16/latest', '3698b18f063835bc609069ef052228fbe86d9c9a6dc8dcb7c7c2d69aed2b181b'],
]
const WASM = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']
const sha = b => createHash('sha256').update(b).digest('hex')

await mkdir(join(out, 'wasm'), { recursive: true })
for (const [name, dir, hash] of MODELS) {
  const file = join(out, name), have = await readFile(file).catch(() => null)
  if (have && sha(have) === hash) continue
  const url = `https://storage.googleapis.com/mediapipe-models/${dir}/${name}`, r = await fetch(url)
  if (!r.ok) throw new Error(`${name} : ${r.status} ${r.statusText} (${url})`)
  const b = Buffer.from(await r.arrayBuffer())
  if (sha(b) !== hash) throw new Error(`${name} : le fichier en ligne n'est plus celui qui a été testé (${sha(b)}).`)
  await writeFile(file, b)
  console.log(`modèle  ${name}  ${b.length} o`)
}
const from = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
for (const f of WASM) {
  const a = await stat(join(from, f)).catch(() => { throw new Error(`${f} absent : lancez d'abord « npm install ».`) }), b = await stat(join(out, 'wasm', f)).catch(() => null)
  if (b && b.size === a.size && b.mtimeMs >= a.mtimeMs) continue
  await copyFile(join(from, f), join(out, 'wasm', f))
  console.log(`moteur  wasm/${f}  ${a.size} o`)
}
