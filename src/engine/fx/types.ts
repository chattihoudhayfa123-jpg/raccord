import type { Clip } from '../../model.ts'

export interface Param { id: string; fr: string; en: string; type: 'range' | 'color' | 'select'; min?: number; max?: number; step?: number; def: number | string; options?: { v: number; fr: string; en: string }[] }
/**
 * Transition. `glsl` définit `vec4 transition(vec2 uv, float p)` ; p va de 0 à 1.
 * Disponibles : A(uv) image sortante, B(uv) image entrante (prémultipliées, y vers le haut), ratio (largeur/hauteur), time, rand, noise, rot2, PI, et chaque paramètre en `uniform`.
 */
export interface Transition { id: string; fr: string; en: string; cat: string; glsl: string; params?: Param[]; dur?: number }
/**
 * Effet d'image plein cadre. `glsl` définit `vec4 effect(vec2 uv)`.
 * Disponibles : S(uv) image du clip (prémultipliée), amount (0 à 1), time (secondes du clip), prog (0 à 1 le long du clip), ratio, res, rand, noise, rot2, luma, PI, et chaque paramètre en `uniform`.
 * `passes` > 1 : le shader est rejoué, avec `pass` (0,1…). `blur` : sigma en % de la hauteur, l'image floutée est lue par `B(uv)`.
 */
export interface Effect { id: string; fr: string; en: string; cat: string; glsl: string; params?: Param[]; passes?: number; blur?: (amount: number, p: Record<string, number | string>) => number }
/** Filtre de couleur : une fonction pure, transformée en table 3D. Entrée et sortie de 0 à 1. */
export interface Filter { id: string; fr: string; en: string; cat: string; map: (r: number, g: number, b: number) => [number, number, number] }
/** État d'un clip pendant une animation d'entrée ou de sortie. x, y en fraction du cadre, scale multiplicatif, rot en degrés. */
export interface AnimState { x?: number; y?: number; sx?: number; sy?: number; rot?: number; opacity?: number; blur?: number; /** Balayage : part visible par bord. */ clip?: { l?: number; t?: number; r?: number; b?: number } }
/** `at(p)` : p = 0 clip absent, p = 1 clip en place. Sert à l'entrée comme à la sortie (joué à l'envers). */
export interface ClipAnim { id: string; fr: string; en: string; cat: string; at: (p: number, c: Clip) => AnimState }
/** Animation continue ; `t` en secondes. */
export interface LoopAnim { id: string; fr: string; en: string; at: (t: number, c: Clip) => AnimState }
