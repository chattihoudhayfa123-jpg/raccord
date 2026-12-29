import { describe, expect, it } from 'vitest'
import { makeClip } from '../src/model.ts'
import { ANIMS, EFFECTS, FILTERS, LOOPS, TRANSITIONS } from '../src/engine/fx/index.ts'
import { TRANSITION_CATS } from '../src/engine/fx/transitions.ts'
import { EFFECT_CATS } from '../src/engine/fx/effects.ts'
import { FILTER_CATS } from '../src/engine/fx/filters.ts'
import { ANIM_CATS } from '../src/engine/fx/anims.ts'
import type { AnimState, Param } from '../src/engine/fx/types.ts'

const clip = makeClip('text', { dur: 3 })
const full = (s: AnimState) => ({ x: s.x ?? 0, y: s.y ?? 0, sx: s.sx ?? 1, sy: s.sy ?? 1, rot: s.rot ?? 0, opacity: s.opacity ?? 1, blur: s.blur ?? 0, l: s.clip?.l ?? 0, t: s.clip?.t ?? 0, r: s.clip?.r ?? 0, b: s.clip?.b ?? 0 })
const lists = { TRANSITIONS, EFFECTS, FILTERS, ANIMS, LOOPS }

describe('catalogue', () => {
  for (const [name, list] of Object.entries(lists)) it(`${name} : identifiants et noms uniques`, () => {
    for (const k of ['id', 'fr', 'en'] as const) { const v = list.map(x => x[k]); expect(v.filter((x, i) => v.indexOf(x) !== i)).toEqual([]) }
    for (const x of list) { expect(x.id).toMatch(/^[a-z][a-z0-9]*$/); expect(x.fr + x.en).not.toMatch(/!|^$/) }
  })
  it('chaque élément est rangé dans une catégorie connue, et aucune n’est vide', () => {
    for (const [list, cats] of [[TRANSITIONS, TRANSITION_CATS], [EFFECTS, EFFECT_CATS], [FILTERS, FILTER_CATS], [ANIMS, ANIM_CATS]] as const) expect([...new Set(list.map(x => x.cat))].sort()).toEqual(cats.map(c => c.id).sort())
  })
  it('quantités attendues', () => {
    expect(TRANSITIONS.length).toBeGreaterThanOrEqual(45); expect(EFFECTS.length).toBeGreaterThanOrEqual(40); expect(FILTERS.length).toBeGreaterThanOrEqual(36); expect(ANIMS.length).toBeGreaterThanOrEqual(24); expect(LOOPS.length).toBe(8)
  })
  it('paramètres : trois au plus, défaut dans les bornes', () => {
    const ok = (p: Param) => p.type === 'color' ? /^#[0-9a-f]{6}$/.test(String(p.def)) : p.type === 'select' ? !!p.options?.some(o => o.v === p.def) : typeof p.def === 'number' && p.min! < p.max! && p.def >= p.min! && p.def <= p.max! && p.step! > 0
    for (const x of [...TRANSITIONS, ...EFFECTS]) { expect(x.params?.length ?? 0, x.id).toBeLessThanOrEqual(3); expect(new Set(x.params?.map(p => p.id)).size).toBe(x.params?.length ?? 0); for (const p of x.params ?? []) expect(ok(p), `${x.id}.${p.id}`).toBe(true) }
    for (const t of TRANSITIONS) expect(t.dur, t.id).toBeGreaterThan(0.2)
  })
})

describe('filtres', () => {
  const N = 17, g = Array.from({ length: N }, (_, i) => i / (N - 1)), skins = [[0.93, 0.76, 0.65], [0.82, 0.6, 0.47], [0.62, 0.41, 0.3], [0.38, 0.24, 0.17]] as [number, number, number][]
  const l = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  it.each(FILTERS.map(f => [f.id, f] as const))('%s : fini, borné, continu, gris croissants', (_, f) => {
    let jump = 0
    for (const r of g) for (const v of g) for (const b of g) {
      const c = f.map(r, v, b)
      for (const x of c) if (!(x >= 0 && x <= 1)) throw new Error(`${f.id} ${[r, v, b]} → ${c}`)
      for (const d of [[1e-3, 0, 0], [0, 1e-3, 0], [0, 0, 1e-3]]) { const e = f.map(Math.min(1, r + d[0]), Math.min(1, v + d[1]), Math.min(1, b + d[2])); jump = Math.max(jump, ...c.map((x, i) => Math.abs(x - e[i]))) }
    }
    expect(jump).toBeLessThan(0.02)
    let last = -1
    for (let i = 0; i <= 64; i++) { const y = l(f.map(i / 64, i / 64, i / 64)); expect(y).toBeGreaterThanOrEqual(last - 1e-6); last = y }
  })
  it.each(FILTERS.map(f => [f.id, f] as const))('%s : noirs, blancs et peau tenus', (_, f) => {
    const k = f.map(0, 0, 0), w = f.map(1, 1, 1)
    expect(l(k)).toBeLessThan(0.1); expect(l(w)).toBeGreaterThan(f.cat === 'nuit' ? 0.75 : 0.92); expect(Math.max(...w) - Math.min(...w)).toBeLessThan(0.27)
    if (f.cat !== 'mono' && f.id !== 'americaine') for (const s of skins) { const c = f.map(...s); expect(c[0], `${f.id} ${s} → ${c}`).toBeGreaterThan(c[1]); if (f.cat !== 'nuit') expect(c[1] + 0.03, `${f.id} ${s} → ${c}`).toBeGreaterThan(c[2]) }
  })
})

describe('animations', () => {
  const id = full({})
  it.each(ANIMS.map(a => [a.id, a] as const))('%s : absent à 0, en place à 1, fini entre les deux', (_, a) => {
    const end = full(a.at(1, clip))
    for (const k of Object.keys(id) as (keyof typeof id)[]) expect(end[k], k).toBeCloseTo(id[k], 6)
    const s = full(a.at(0, clip))
    expect(s.opacity <= 0.001 || s.sx * s.sy === 0 || s.l + s.r >= 1 || s.t + s.b >= 1).toBe(true)
    let prev = s
    for (let i = 1; i <= 200; i++) {
      const v = full(a.at(i / 200, clip))
      for (const x of Object.values(v)) expect(Number.isFinite(x)).toBe(true)
      expect(v.opacity).toBeGreaterThanOrEqual(0); expect(v.opacity).toBeLessThanOrEqual(1); expect(v.sx).toBeGreaterThanOrEqual(0); expect(v.sy).toBeGreaterThanOrEqual(0); expect(v.blur).toBeGreaterThanOrEqual(0)
      if (a.id !== 'flicker') expect(Math.abs(v.x - prev.x) + Math.abs(v.y - prev.y) + Math.abs(v.sx - prev.sx)).toBeLessThan(0.12)
      prev = v
    }
  })
  it.each(LOOPS.map(a => [a.id, a] as const))('boucle %s : bornée, même après une heure', (_, a) => {
    for (let t = -1; t < 3600; t += t < 40 ? 0.037 : 11.3) { const v = full(a.at(t, clip)); expect(Math.abs(v.x)).toBeLessThan(0.05); expect(Math.abs(v.y)).toBeLessThan(0.05); expect(v.sx).toBeGreaterThan(0.9); expect(v.sx).toBeLessThan(1.2); expect(v.opacity).toBeGreaterThan(0.3); expect(v.opacity).toBeLessThanOrEqual(1); expect(Math.abs(v.rot)).toBeLessThan(a.id === 'rotate' ? 360 : 10) }
  })
})
