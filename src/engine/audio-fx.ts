/** Traitements du son d'un clip (hauteur, inversion, débruitage). Un sous-ensemble tourne ici ; le reste est branché par dsp.ts. */
import { type Clip, sourceSpan } from '../model.ts'
import { RATE, pcm } from './media.ts'

export interface AudioOpts { speed: number; keepPitch: boolean; pitch: number; reverse: boolean; denoise: number; dur: number }
/** Vrai si le clip doit être calculé d'avance au lieu d'être lu directement. */
export const needsProcessing = (c: Clip) => !!c.reverse || !!c.denoise || !!c.pitch || (!!c.keepPitch && (!!c.ramp?.length || Math.abs(c.speed - 1) > 1e-3))
const keyOf = (c: Clip) => [c.asset, c.in.toFixed(4), sourceSpan(c).toFixed(4), c.ramp?.length ? JSON.stringify(c.ramp) + c.dur.toFixed(4) : c.speed, c.keepPitch ? 1 : 0, c.pitch ?? 0, c.reverse ? 1 : 0, c.denoise ?? 0].join('|')
const cache = new Map<string, { buf?: AudioBuffer; job: Promise<AudioBuffer | null> }>()
export const processedNow = (c: Clip) => cache.get(keyOf(c))?.buf ?? null
/** Son du clip entièrement traité : couvre [0, durée du clip] à vitesse 1. */
export function processed(c: Clip): Promise<AudioBuffer | null> {
  const k = keyOf(c), hit = cache.get(k)
  if (hit) return hit.job
  const rec: { buf?: AudioBuffer; job: Promise<AudioBuffer | null> } = { job: Promise.resolve(null) }
  rec.job = (async () => {
    const span = sourceSpan(c), src = await pcm(c.asset!, c.in, c.in + span)
    const { processAudio } = await import('./dsp.ts')
    const out = await processAudio(src, { speed: c.speed, ramp: c.ramp?.length ? c.ramp : undefined, keepPitch: !!c.keepPitch, pitch: c.pitch ?? 0, reverse: !!c.reverse, denoise: c.denoise ?? 0, dur: c.dur })
    const buf = new AudioBuffer({ length: Math.max(1, out[0].length), numberOfChannels: 2, sampleRate: RATE })
    buf.copyToChannel(out[0], 0); buf.copyToChannel(out[1], 1)
    rec.buf = buf
    return buf
  })()
  rec.job.catch(() => cache.delete(k))
  cache.set(k, rec)
  while (cache.size > 24) cache.delete(cache.keys().next().value!)
  return rec.job
}
