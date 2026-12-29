import type { Filter } from './types.ts'
import { TRANSITIONS } from './transitions.ts'
import { FILTERS } from './filters.ts'
import { EFFECTS } from './effects.ts'
import { ANIMS, LOOPS } from './anims.ts'
export * from './types.ts'
export { ANIMS, EFFECTS, FILTERS, LOOPS, TRANSITIONS }
const by = <T extends { id: string }>(l: T[]) => new Map(l.map(x => [x.id, x]))
export const transitionById = by(TRANSITIONS), effectById = by(EFFECTS), animById = by(ANIMS), loopById = by(LOOPS), filterById = by(FILTERS)
/** Table 3D d'un filtre. */
export function lutData(f: Filter, n = 33) {
  const d = new Float32Array(n * n * n * 3)
  let i = 0
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const c = f.map(r / (n - 1), g / (n - 1), b / (n - 1)); d[i++] = c[0]; d[i++] = c[1]; d[i++] = c[2] }
  return d
}
/** Lit un fichier .cube (table 3D). */
export function parseCube(text: string): { n: number; data: Float32Array } | null {
  let n = 0
  const v: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim()
    if (!l || l[0] === '#') continue
    const m = /^LUT_3D_SIZE\s+(\d+)/i.exec(l)
    if (m) { n = +m[1]; continue }
    const p = l.split(/\s+/).map(Number)
    if (p.length === 3 && p.every(Number.isFinite)) v.push(...p)
  }
  return n >= 2 && n <= 65 && v.length === n * n * n * 3 ? { n, data: Float32Array.from(v) } : null
}
