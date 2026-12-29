/** Fabrique un bruitage à l'écart, pour que l'interface ne se fige pas. */
import { SFX } from './sfx.ts'
onmessage = (e: MessageEvent<string>) => {
  const s = SFX.find(x => x.id === e.data)
  try { const d = s!.make(); postMessage({ d }, { transfer: d.map(c => c.buffer) }) } catch (x) { postMessage({ error: String(x) }) }
}
