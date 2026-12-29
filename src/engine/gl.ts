/** Moteur graphique WebGL2. Même code pour l'aperçu et l'export : ce qu'on voit est ce qu'on exporte. */
import type { Blend } from '../model.ts'

export interface Target { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }
export type Uniform = number | number[] | Float32Array | boolean
interface Program { p: WebGLProgram; loc: Map<string, WebGLUniformLocation | null> }

export const VERT = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv=a; gl_Position=vec4(a*2.-1.,0.,1.); }`
export const HEAD = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform vec2 res; uniform float time;
#define PI 3.14159265359
float rand(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rand(i),rand(i+vec2(1,0)),f.x),mix(rand(i+vec2(0,1)),rand(i+vec2(1,1)),f.x),f.y); }
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
mat2 rot2(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
`
const BLENDS: Record<Blend, number> = { normal: 0, multiply: 1, screen: 2, overlay: 3, darken: 4, lighten: 5, add: 6, difference: 7, softlight: 8, hardlight: 9, exclusion: 10, dodge: 11, burn: 12 }
const BLEND = `${HEAD}
uniform sampler2D base,top; uniform float alpha; uniform int mode;
float bl(float b,float s){
  if(mode==1) return b*s; if(mode==2) return b+s-b*s; if(mode==3) return b<.5?2.*b*s:1.-2.*(1.-b)*(1.-s);
  if(mode==4) return min(b,s); if(mode==5) return max(b,s); if(mode==6) return min(1.,b+s); if(mode==7) return abs(b-s);
  if(mode==8) return s<.5?b-(1.-2.*s)*b*(1.-b):b+(2.*s-1.)*((b<=.25?((16.*b-12.)*b+4.)*b:sqrt(b))-b);
  if(mode==9) return s<.5?2.*b*s:1.-2.*(1.-b)*(1.-s); if(mode==10) return b+s-2.*b*s;
  if(mode==11) return s>=1.?1.:min(1.,b/(1.-s)); if(mode==12) return s<=0.?0.:1.-min(1.,(1.-b)/s);
  return s; }
void main(){ vec4 b=texture(base,uv),t=texture(top,uv)*alpha;
  if(mode==0||t.a<=0.){ o=t+b*(1.-t.a); return; }
  vec3 bc=b.a>0.?b.rgb/b.a:vec3(0),tc=t.rgb/t.a; vec3 m=vec3(bl(bc.r,tc.r),bl(bc.g,tc.g),bl(bc.b,tc.b));
  o=vec4((1.-t.a)*b.rgb+(1.-b.a)*t.rgb+t.a*b.a*m, t.a+b.a*(1.-t.a)); }`
const COPY = `${HEAD} uniform sampler2D tex; uniform float alpha; uniform bool flip; void main(){ o=texture(tex,flip?vec2(uv.x,1.-uv.y):uv)*alpha; }`
const GAUSS = `${HEAD} uniform sampler2D tex; uniform vec2 dir; uniform float sigma;
void main(){ float s=max(sigma,.001); int n=int(min(ceil(s*2.5),40.)); vec4 c=texture(tex,uv); float w=1.;
  for(int i=1;i<=n;i++){ float g=exp(-float(i*i)/(2.*s*s)); vec2 d=dir*float(i)/res; c+=(texture(tex,uv+d)+texture(tex,uv-d))*g; w+=2.*g; } o=c/w; }`

export class GL {
  readonly gl: WebGL2RenderingContext
  w = 0; h = 0
  private programs = new Map<string, Program>()
  private pool: Target[] = []
  private vao: WebGLVertexArrayObject
  lost = false
  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('webgl2')
    this.gl = gl
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true })
    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.disable(gl.DEPTH_TEST)
  }
  resize(w: number, h: number) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h))
    if (w === this.w && h === this.h) return
    this.w = w; this.h = h; this.canvas.width = w; this.canvas.height = h
    for (const t of this.pool) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fb) }
    this.pool = []
  }
  /** Répétition à blanc : les programmes nécessaires se compilent en parallèle, rien n'est dessiné. */
  private dry = false
  private brewing = new Map<string, WebGLProgram>()
  /** Lance la compilation de tout ce que `draw` utilisera, et attend sans bloquer la page. */
  async warm(draw: () => void) {
    this.dry = true
    try { draw() } finally { this.dry = false }
    const ext = this.gl.getExtension('KHR_parallel_shader_compile')
    if (ext) for (let i = 0; i < 400 && !this.lost && [...this.brewing.values()].some(p => !this.gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)); i++) await new Promise(r => setTimeout(r, 16))
  }
  private brew(k: string, vert: string, frag: string) {
    const gl = this.gl, p = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s) }
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p)
    this.brewing.set(k, p)
  }
  program(vert: string, frag: string): Program {
    const k = vert + frag, hit = this.programs.get(k)
    if (hit) return hit
    const early = this.brewing.get(k)
    if (early) { this.brewing.delete(k); if (this.gl.getProgramParameter(early, this.gl.LINK_STATUS)) { const r = { p: early, loc: new Map() }; this.programs.set(k, r); return r } }
    const gl = this.gl, p = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => `${i + 1} ${l}`).join('\n').slice(0, 4000))
      gl.attachShader(p, s)
    }
    gl.bindAttribLocation(p, 0, 'a')
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('link: ' + gl.getProgramInfoLog(p))
    const r = { p, loc: new Map() }
    this.programs.set(k, r)
    return r
  }
  texture(linear = true): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    const f = linear ? gl.LINEAR : gl.NEAREST
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  /** Envoie une image (première ligne en haut) dans une texture. */
  upload(tex: WebGLTexture, src: TexImageSource, mip = false) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    if (mip) gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  }
  /** Table de couleurs 3D (n³ triplets, rouge le plus rapide). */
  lut(data: Float32Array, n: number): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!, px = new Uint8Array(n * n * n * 4)
    for (let i = 0; i < n * n * n; i++) { for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.round(Math.min(1, Math.max(0, data[i * 3 + k])) * 255); px[i * 4 + 3] = 255 }
    gl.activeTexture(gl.TEXTURE0 + 7); gl.bindTexture(gl.TEXTURE_3D, t)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE)
    return t
  }
  take(w = this.w, h = this.h): Target {
    const i = this.pool.findIndex(t => t.w === w && t.h === h)
    if (i >= 0) return this.pool.splice(i, 1)[0]
    const gl = this.gl, tex = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const fb = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fb, w, h }
  }
  give(...t: (Target | null | undefined)[]) { for (const x of t) if (x) this.pool.push(x) }
  bind(t: Target | null, clear?: number[]) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.fb ?? null)
    gl.viewport(0, 0, t?.w ?? this.w, t?.h ?? this.h)
    if (clear) { gl.clearColor(clear[0], clear[1], clear[2], clear[3]); gl.clear(gl.COLOR_BUFFER_BIT) }
  }
  /** Dessine le quadrilatère avec un programme. Les textures sont liées dans l'ordre donné. */
  draw(vert: string, frag: string, dst: Target | null, uniforms: Record<string, Uniform>, textures: Record<string, WebGLTexture | { t3: WebGLTexture }> = {}, blend = false, clear?: number[]) {
    if (this.dry) { const k = vert + frag; if (!this.programs.has(k) && !this.brewing.has(k)) this.brew(k, vert, frag); return }
    const gl = this.gl, pr = this.program(vert, frag)
    this.bind(dst, clear)
    gl.useProgram(pr.p)
    const loc = (n: string) => { let l = pr.loc.get(n); if (l === undefined) pr.loc.set(n, l = gl.getUniformLocation(pr.p, n)); return l }
    let unit = 0
    for (const n in textures) {
      const t = textures[n]
      gl.activeTexture(gl.TEXTURE0 + unit)
      if (typeof t === 'object' && 't3' in t) gl.bindTexture(gl.TEXTURE_3D, t.t3)
      else gl.bindTexture(gl.TEXTURE_2D, t as WebGLTexture)
      gl.uniform1i(loc(n), unit++)
    }
    const all: Record<string, Uniform> = { res: [dst?.w ?? this.w, dst?.h ?? this.h], ...uniforms }
    for (const n in all) {
      const l = loc(n), v = all[n]
      if (!l) continue
      if (typeof v === 'boolean') gl.uniform1i(l, v ? 1 : 0)
      else if (typeof v === 'number') { if (n === 'mode' || n.startsWith('i_')) gl.uniform1i(l, v); else gl.uniform1f(l, v) }
      else if (v.length === 2) gl.uniform2fv(l, v)
      else if (v.length === 3) gl.uniform3fv(l, v)
      else if (v.length === 4) gl.uniform4fv(l, v)
      else if (v.length === 9) gl.uniformMatrix3fv(l, false, v)
      else gl.uniform1fv(l, v)
    }
    if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) } else gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  pass(frag: string, dst: Target | null, u: Record<string, Uniform>, t: Record<string, WebGLTexture | { t3: WebGLTexture }>, blend = false, clear?: number[]) { this.draw(VERT, frag, dst, u, t, blend, clear) }
  copy(src: WebGLTexture, dst: Target | null, alpha = 1, flip = false, blend = false) { this.pass(COPY, dst, { alpha, flip }, { tex: src }, blend) }
  /** Flou gaussien ; sigma en pixels. Réduit d'abord l'image quand le flou est large. */
  blur(src: Target, sigma: number): Target {
    let cur = src, k = 1
    while (sigma / k > 8 && cur.w > 32 && cur.h > 32) { const half = this.take(Math.max(2, cur.w >> 1), Math.max(2, cur.h >> 1)); this.copy(cur.tex, half); if (cur !== src) this.give(cur); cur = half; k *= 2 }
    const a = this.take(cur.w, cur.h), b = this.take(cur.w, cur.h)
    this.pass(GAUSS, a, { dir: [1, 0], sigma: sigma / k }, { tex: cur.tex })
    this.pass(GAUSS, b, { dir: [0, 1], sigma: sigma / k }, { tex: a.tex })
    this.give(a); if (cur !== src) this.give(cur)
    if (b.w === src.w && b.h === src.h) return b
    const out = this.take(src.w, src.h)
    this.copy(b.tex, out); this.give(b)
    return out
  }
  /** Pose `top` sur `base` : renvoie la nouvelle base. */
  compose(base: Target, top: WebGLTexture, alpha: number, mode: Blend): Target {
    if (mode === 'normal') { this.copy(top, base, alpha, false, true); return base }
    const out = this.take(base.w, base.h)
    this.pass(BLEND, out, { alpha, mode: BLENDS[mode] ?? 0 }, { base: base.tex, top })
    this.give(base)
    return out
  }
  destroy() { this.gl.getExtension('WEBGL_lose_context')?.loseContext() }
}
export const rgb = (hex: string): [number, number, number] => { const n = parseInt(hex.replace('#', '').slice(0, 6) || '0', 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] }
