/** Banc d'essai du moteur dans un vrai navigateur. */
import * as model from '../../src/model.ts'
import * as edit from '../../src/edit.ts'
import * as media from '../../src/engine/media.ts'
import * as audio from '../../src/engine/audio.ts'
import * as exp from '../../src/engine/export.ts'
import * as fx from '../../src/engine/fx/index.ts'
import { Scene } from '../../src/engine/scene.ts'
import { Player } from '../../src/engine/player.ts'

const load = async (name: string) => { const b = await (await fetch(`./media/${name}`)).blob(); return media.openMedia(new File([b], name, { type: b.type })) }
const ctl = () => ({ signal: new AbortController().signal, onProgress: () => {} })
async function b64(b: Blob) { return new Promise<string>(r => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(b) }) }
/** Rend une image et renvoie ses pixels (RVBA, ligne du haut d'abord). */
async function pixels(p: model.Project, t: number, w = p.w, h = p.h, scene?: Scene) {
  const c = scene ? scene.gl.canvas : new OffscreenCanvas(w, h), s = scene ?? new Scene(c)
  s.p = p; s.resize(w, h); await s.prepare(t); s.draw(t)
  const g = new OffscreenCanvas(w, h).getContext('2d')!
  g.drawImage(c as OffscreenCanvas, 0, 0)
  const d = g.getImageData(0, 0, w, h).data
  if (!scene) s.destroy()
  return d
}
/** Numéro d'image lu dans le code-barres (10 bandes, une par bit). */
const barcode = (d: Uint8ClampedArray, w: number, h: number) => { let n = 0; for (let b = 0; b < 10; b++) if (d[(Math.floor(h / 2) * w + Math.floor((b + 0.5) * w / 10)) * 4] > 125) n |= 1 << b; return n }
const at = (d: Uint8ClampedArray, w: number, h: number, x: number, y: number) => Array.from(d.slice((Math.floor(y * h) * w + Math.floor(x * w)) * 4, (Math.floor(y * h) * w + Math.floor(x * w)) * 4 + 4))
const api = { model, edit, media, audio, exp, fx, Scene, Player, load, ctl, b64, pixels, barcode, at }
export type Api = typeof api
Object.assign(window, { R: api })
