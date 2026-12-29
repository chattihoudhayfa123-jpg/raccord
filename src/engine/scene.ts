/** Compose l'image du projet à un instant donné. */
import type { VideoSample } from 'mediabunny'
import { type Clip, type Project, COLOR_KEYS, sourceTime, val } from '../model.ts'
import { GL, HEAD, rgb, type Target, type Uniform } from './gl.ts'
import { effectById, filterById, lutData, transitionById } from './fx/index.ts'
import { Reader, gifFrame, gifIndex, mediaOf } from './media.ts'
import { cropOf, poseOf, shownAt, type Pose } from './layout.ts'
import { paintText, textPhase, textSize } from './text.ts'
import { paintShape, shapeSize } from './shapes.ts'
import { segment, type Matte } from './cutout.ts'
import { unpackLut } from './luts.ts'

const LAYER_V = `#version 300 es
in vec2 a; out vec2 l; uniform vec2 res,center,size; uniform float rot,pad;
void main(){ vec2 q=(a-.5)*(size+2.*pad); l=q; float c=cos(rot),s=sin(rot); vec2 p=center+vec2(c*q.x-s*q.y,s*q.x+c*q.y); vec2 n=p/res*2.-1.; gl_Position=vec4(n.x,-n.y,0.,1.); }`
const GRADE = `
uniform float adj[16]; uniform sampler3D lut; uniform float lutAmt,seed;
vec3 hue(vec3 c,float h){ const vec3 k=vec3(.57735); float s=sin(h),q=cos(h); return c*q+cross(k,c)*s+k*dot(k,c)*(1.-q); }
vec3 grade(vec3 c,vec2 n){
  c*=pow(2.,adj[0]*.9);
  c.r*=1.+adj[6]*.22+adj[7]*.06; c.b*=1.-adj[6]*.22+adj[7]*.06; c.g*=1.-adj[7]*.16;
  c=clamp(c,0.,1.);
  float y=luma(c); c+=adj[2]*.35*smoothstep(.4,1.,y)*(adj[2]>0.?(1.-c):c); c+=adj[3]*.35*(1.-smoothstep(0.,.6,y))*(adj[3]>0.?(1.-c)*.6:c);
  c+=adj[4]*.22*pow(max(y,0.),3.); c+=adj[5]*.16*pow(1.-clamp(y,0.,1.),3.);
  float k=adj[1]; c=k>=0.?mix(c,mix(c,smoothstep(0.,1.,c),1.),k)+(c-.5)*k*.35:mix(vec3(.5),c,1.+k*.7);
  c=clamp(c,0.,1.); y=luma(c);
  float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)),sat=mx-mn;
  c=mix(vec3(y),c,1.+adj[8]*(adj[8]>0.?1.2:1.)+adj[9]*(1.-sat)*.9);
  if(adj[10]!=0.) c=hue(c,adj[10]*PI);
  c=clamp(c,0.,1.);
  if(lutAmt>0.) c=mix(c,texture(lut,c*(32./33.)+.5/33.).rgb,lutAmt);
  c=mix(c,c*.78+.14,adj[11]);
  if(adj[14]!=0.){ float v=smoothstep(.35,.95,length(n-.5)*1.25); c=adj[14]>0.?c*(1.-v*adj[14]):c+(1.-c)*v*-adj[14]; }
  if(adj[15]>0.) c+=(rand(gl_FragCoord.xy+seed)-.5)*adj[15]*.28;
  return clamp(c,0.,1.); }
`
const LAYER_F = `${HEAD.replace('in vec2 uv;', 'in vec2 l;')}${GRADE}
uniform sampler2D tex,matte; uniform vec2 size,flip,texel; uniform vec4 crop,clip,border,key,keyOpt,mask,maskOpt,mask3; uniform float opacity,radius,pre; uniform int i_rot,i_matte,i_mask;
vec2 src(vec2 n){ vec2 q=crop.xy+n*crop.zw; if(i_rot==90) return vec2(q.y,1.-q.x); if(i_rot==180) return 1.-q; if(i_rot==270) return vec2(1.-q.y,q.x); return q; }
float box(vec2 p,vec2 b,float r){ vec2 d=abs(p)-b+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
float heart(vec2 p){ p=vec2(abs(p.x),.62-p.y*1.05)*1.05; if(p.y+p.x>1.) return length(p-vec2(.25,.75))-.35355; vec2 a=p-vec2(0,1),b=p-.5*max(p.x+p.y,0.); return sqrt(min(dot(a,a),dot(b,b)))*sign(p.x-p.y); }
float star(vec2 p){ const float an=PI/5.,en=PI/3.2; vec2 acs=vec2(cos(an),sin(an)),ecs=vec2(cos(en),sin(en)); p.y=-p.y; float bn=mod(atan(p.x,p.y),2.*an)-an; p=length(p)*vec2(cos(bn),abs(sin(bn))); p-=acs; p+=ecs*clamp(-dot(p,ecs),0.,acs.y/ecs.y); return length(p)*sign(p.x); }
float maskA(vec2 n){
  vec2 p=(n-.5)*size-mask.xy*size; p=rot2(-mask3.x)*p; vec2 h=mask.zw*size*.5; float f=max(maskOpt.x*min(size.x,size.y)*.5,.75),d;
  if(i_mask==1) d=box(p,h,maskOpt.y*min(h.x,h.y)); else if(i_mask==2) d=(length(p/h)-1.)*min(h.x,h.y); else if(i_mask==3) d=p.y; else if(i_mask==4) d=abs(p.y)-h.y;
  else if(i_mask==5) d=heart(p/h*.62)*min(h.x,h.y)*1.6; else d=star(p/h)*min(h.x,h.y);
  float a=1.-smoothstep(-f,f,d); return maskOpt.z>.5?1.-a:a; }
void main(){
  vec2 n=l/size+.5; float d=box(l,size*.5,radius);
  float aa=max(fwidth(d),.0001), cover=1.-smoothstep(-aa*.5,aa*.5,d);
  if(d>border.w+1.) discard;
  vec2 m=vec2(flip.x>.5?1.-n.x:n.x,flip.y>.5?1.-n.y:n.y), s=src(clamp(m,0.,1.));
  vec4 t=texture(tex,s);
  if(adj[12]>0.||adj[13]!=0.){ vec4 b=(texture(tex,s+vec2(texel.x,0))+texture(tex,s-vec2(texel.x,0))+texture(tex,s+vec2(0,texel.y))+texture(tex,s-vec2(0,texel.y)))*.25;
    vec4 w=adj[13]!=0.?(texture(tex,s+texel*9.)+texture(tex,s-texel*9.)+texture(tex,s+vec2(texel.x,-texel.y)*9.)+texture(tex,s+vec2(-texel.x,texel.y)*9.))*.25:t; t.rgb=clamp(t.rgb+(t.rgb-b.rgb)*adj[12]*2.2+(t.rgb-w.rgb)*adj[13]*.7,0.,t.a); }
  float a=t.a; vec3 c=a>0.?t.rgb/a:vec3(0);
  if(key.w>.5){ vec3 kc=key.rgb; vec2 ck=vec2(dot(kc,vec3(-.1146,-.3854,.5)),dot(kc,vec3(.5,-.4542,-.0458))),cc=vec2(dot(c,vec3(-.1146,-.3854,.5)),dot(c,vec3(.5,-.4542,-.0458)));
    float q=distance(ck,cc); a*=smoothstep(keyOpt.x,keyOpt.x+keyOpt.y+.001,q); vec2 kn=normalize(ck+1e-5); float sp=max(0.,dot(cc,kn))*keyOpt.z; vec2 e=cc-kn*sp; float y=luma(c); c=clamp(vec3(y+1.5748*e.y,y-.1873*e.x-.4681*e.y,y+1.8556*e.x),0.,1.); }
  if(i_matte==1) a*=texture(matte,s).r;
  if(pre<.5) c=grade(c,n);
  if(i_mask>0) a*=maskA(n);
  a*=step(clip.x,n.x)*step(clip.y,n.y)*step(n.x,clip.z)*step(n.y,clip.w);
  vec4 r=vec4(c*a,a)*cover;
  if(border.w>0.){ float bo=1.-smoothstep(border.w-aa*.5,border.w+aa*.5,d); bo*=clip.x<=0.&&clip.z>=1.&&clip.y<=0.&&clip.w>=1.?1.:0.; r=r+vec4(border.rgb,1.)*bo*(1.-r.a); }
  o=r*opacity; }`
const ADJUST = `${HEAD}${GRADE} uniform sampler2D tex; uniform float opacity; void main(){ vec4 t=texture(tex,uv); vec3 c=t.a>0.?t.rgb/t.a:vec3(0); o=vec4(mix(c,grade(c,uv),opacity)*t.a,t.a); }`
const SHADOW = `${HEAD} uniform sampler2D tex; uniform vec4 color; uniform vec2 off; void main(){ o=color*color.a*texture(tex,uv-off).a; o.a=color.a*texture(tex,uv-off).a; o.rgb=color.rgb*o.a; }`

const uni = (ps: { id: string; type: string }[] | undefined) => (ps ?? []).map(p => `uniform ${p.type === 'color' ? 'vec3' : 'float'} ${p.id};`).join('')
const uval = (ps: { id: string; type: string; def: number | string }[] | undefined, v: Record<string, number | string> = {}) => Object.fromEntries((ps ?? []).map(p => { const x = v[p.id] ?? p.def; return [p.id, p.type === 'color' ? rgb(String(x)) : Number(x)] })) as Record<string, Uniform>

interface Src { tex: WebGLTexture; w: number; h: number; rot: number; key: string; tw: number; th: number }
export interface Quality { w: number; h: number }

export class Scene {
  readonly gl: GL
  private srcs = new Map<string, Src>()
  private readers = new Map<string, Reader>()
  private mattes = new Map<string, { tex: WebGLTexture; key: string; busy?: boolean }>()
  private luts = new Map<string, WebGLTexture>()
  private noLut: WebGLTexture
  private white: WebGLTexture
  private pad = new OffscreenCanvas(2, 2)
  p!: Project
  /** Fond transparent (export avec canal alpha). */
  transparent = false
  /** Comparaison avant/après : ignore couleur, filtres et effets. */
  plain = false
  onError?: (e: unknown) => void
  /** Rendu final : un détourage impossible arrête le rendu au lieu de laisser passer le fond. */
  strict = false
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.gl = new GL(canvas)
    this.noLut = this.gl.lut(lutData({ id: '', fr: '', en: '', cat: '', map: (r, g, b) => [r, g, b] }, 2), 2)
    this.white = this.gl.texture()
    const w = new OffscreenCanvas(1, 1), g = w.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1)
    this.gl.upload(this.white, w)
  }
  resize(w: number, h: number) { this.gl.resize(w, h) }
  private lutOf(id: string) {
    const hit = this.luts.get(id)
    if (hit) return hit
    const f = filterById.get(id), own = f ? null : this.p.luts?.find(l => l.id === id)
    if (!f && !own) return this.noLut
    const t = this.gl.lut(f ? lutData(f) : unpackLut(own!.data), 33)
    this.luts.set(id, t)
    return t
  }

  // --- Sources ---------------------------------------------------------------
  private slot(id: string) { let s = this.srcs.get(id); if (!s) this.srcs.set(id, s = { tex: this.gl.texture(), w: 0, h: 0, rot: 0, key: '', tw: 1, th: 1 }); return s }
  private reader(c: Clip) {
    let r = this.readers.get(c.id)
    if (!r) { const v = mediaOf(c.asset)?.video; if (!v) return null; this.readers.set(c.id, r = new Reader(v)) }
    r.used = performance.now()
    return r
  }
  private setSample(c: Clip, s: VideoSample) {
    const slot = this.slot(c.id), key = `v${s.timestamp}`
    if (slot.key === key) return
    const img = s.toCanvasImageSource()
    this.gl.upload(slot.tex, img as TexImageSource)
    const raw = img instanceof OffscreenCanvas ? 0 : s.rotation
    Object.assign(slot, { key, w: s.displayWidth, h: s.displayHeight, rot: raw, tw: s.codedWidth, th: s.codedHeight })
    // Ne pas fermer cette image : c'est parfois celle du plan lui-même, dont le détourage a encore besoin.
  }
  private still(c: Clip, local: number) {
    const slot = this.slot(c.id), { w: W, h: H } = this.gl
    if (c.kind === 'image') {
      const m = mediaOf(c.asset)
      if (!m?.bitmap || (m.gif && slot.key.startsWith('g'))) return
      if (slot.key === 'i' + c.asset) return
      this.gl.upload(slot.tex, m.bitmap, true)
      Object.assign(slot, { key: 'i' + c.asset, w: m.bitmap.width, h: m.bitmap.height, rot: 0, tw: m.bitmap.width, th: m.bitmap.height })
      return
    }
    // Texte et formes : dessinés à la résolution utile, redessinés seulement s'ils changent.
    const k = Math.min(4, Math.max(1, Math.ceil(val(c.scale, local, 1) * 2) / 2))
    const key = `${W}x${H}x${k}|${JSON.stringify(c.text ?? c.shape)}|${c.kind === 'text' ? textPhase(c, local) : ''}${fontStamp}`
    if (slot.key === key) return
    const size = c.kind === 'text' ? paintText(this.pad, c, W, H, local, k) : paintShape(this.pad, c, W, H, k)
    this.gl.upload(slot.tex, this.pad, true)
    Object.assign(slot, { key, w: size.w, h: size.h, rot: 0, tw: this.pad.width, th: this.pad.height })
  }
  private setMatte(c: Clip, m: Matte, key: string) {
    let s = this.mattes.get(c.id)
    if (!s) this.mattes.set(c.id, s = { tex: this.gl.texture(), key: '' })
    const gl = this.gl.gl
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.w, m.h, 0, gl.RED, gl.UNSIGNED_BYTE, m.data)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    s.key = key
  }
  /** Prépare toutes les images nécessaires à l'instant t, exactement. */
  async prepare(t: number) {
    const need = this.needed(t)
    await Promise.all(need.map(async ({ c, local }) => {
      try {
        const m = mediaOf(c.asset)
        if (c.kind === 'video') {
          const r = this.reader(c)
          if (!r || !m) return
          const st = this.srcTime(c, local), s = c.reverse && !c.freeze ? await r.backward(st) : await r.exact(st)
          if (!s) return
          this.setSample(c, s)
          if (c.cutout) await this.matte(c, s, st)
        } else if (c.kind === 'image' && m?.gif) {
          const { i, image } = await gifFrame(m.gif, local * c.speed), slot = this.slot(c.id)
          if (slot.key !== 'g' + i) { this.gl.upload(slot.tex, image); Object.assign(slot, { key: 'g' + i, w: image.displayWidth, h: image.displayHeight, rot: 0, tw: image.displayWidth, th: image.displayHeight }) }
          image.close()
        } else this.still(c, local)
        if (c.kind === 'image' && c.cutout && m?.bitmap && this.mattes.get(c.id)?.key !== 'still') { const r = await segment(m.bitmap, c.id, 0); if (r) this.setMatte(c, r, 'still') }
      } catch (e) { if (this.strict && c.cutout) throw e; this.onError?.(e) }
    }))
  }
  private async matte(c: Clip, s: VideoSample, st: number) {
    const key = `m${s.timestamp}`
    if (this.mattes.get(c.id)?.key === key) return
    const f = s.toVideoFrame()
    try { const m = await segment(f, c.id, st, s.rotation); if (m) this.setMatte(c, m, key) } finally { f.close() }
  }
  /** Version temps réel : prend ce qui est prêt, sans attendre. */
  live(t: number) {
    for (const { c, local } of this.needed(t)) {
      const m = mediaOf(c.asset)
      if (c.kind === 'video') {
        const r = this.reader(c)
        if (!r) continue
        const st = this.srcTime(c, local)
        if (c.reverse && !c.freeze) { void r.backward(st).then(s => { if (s) this.setSample(c, s) }).catch(() => {}); continue }
        const s = r.live(st)
        if (!s) continue
        this.setSample(c, s)
        const mt = this.mattes.get(c.id)
        if (c.cutout && !mt?.busy) { const slot = mt ?? { tex: this.gl.texture(), key: '' }; this.mattes.set(c.id, slot); slot.busy = true; void this.matte(c, s, st).catch(() => {}).finally(() => { slot.busy = false }) }
      } else if (m?.gif) {
        const i = gifIndex(m.gif, local * c.speed), slot = this.slot(c.id)
        if (slot.key !== 'g' + i) void gifFrame(m.gif, local * c.speed).then(({ image }) => { this.gl.upload(slot.tex, image); Object.assign(slot, { key: 'g' + i, w: image.displayWidth, h: image.displayHeight, rot: 0, tw: image.displayWidth, th: image.displayHeight }); image.close() }).catch(() => {})
      } else this.still(c, local)
    }
    // Les plans qui arrivent sont ouverts à l'avance pour que la coupe soit nette.
    for (const c of this.p.clips) if (c.kind === 'video' && !c.off && c.start > t && c.start < t + 1 && !c.reverse) { const r = this.reader(c), h = (c.trans?.dur ?? 0) / 2; if (r && c.start - h > t) r.live(this.srcTime(c, -h)) }
    this.prune()
  }
  /** Ferme les lecteurs qui ne servent plus. */
  prune(max = 2500) { const now = performance.now(); for (const [id, r] of this.readers) if (now - r.used > max) { r.close(); this.readers.delete(id) } }
  private srcTime(c: Clip, local: number) {
    const a = this.p.assets.find(x => x.id === c.asset), st = sourceTime(c, local, this.p.fps), last = Math.max(0, (a?.duration ?? 1e9) - 0.5 / (a?.fps || 30))
    return Math.min(last, Math.max(0, st)) + 1e-4
  }
  private needed(t: number) {
    const out: { c: Clip; local: number }[] = []
    for (const s of shownAt(this.p, t)) { if (s.clip.kind !== 'adjust') out.push({ c: s.clip, local: s.local }); if (s.other && s.other.clip.kind !== 'adjust') out.push({ c: s.other.clip, local: s.other.local }) }
    return out
  }
  /** Dimensions d'affichage d'un clip, pour les poignées. */
  sizeOf(c: Clip): { w: number; h: number } | null {
    if (c.kind === 'text') return textSize(c, this.gl.w, this.gl.h)
    if (c.kind === 'shape') { const s = shapeSize(c, this.gl.w, this.gl.h); return { w: s.w, h: s.h } }
    const a = this.p.assets.find(x => x.id === c.asset)
    return a ? { w: a.width, h: a.height } : null
  }

  // --- Dessin ----------------------------------------------------------------
  draw(t: number, out: Target | null = null) {
    const g = this.gl, { w: W, h: H } = g
    if (!W || !H) return
    let base = g.take()
    const bg = rgb(this.p.bg.color)
    g.bind(base, this.transparent ? [0, 0, 0, 0] : [...bg, 1])
    const shown = shownAt(this.p, t)
    if (this.p.bg.type === 'blur' && !this.transparent) {
      const s = shown.find(s => s.clip.kind === 'video' || s.clip.kind === 'image')
      if (s) {
        const f = this.layer({ ...s.clip, fit: 'cover', scale: 1.12, x: 0, y: 0, rot: 0, opacity: 1, animIn: undefined, animOut: undefined, animLoop: undefined, mask: undefined, chroma: undefined, cutout: undefined, radius: 0, border: undefined, crop: undefined, shadow: undefined, fx: undefined }, s.local)
        if (f) { const b = g.blur(f, (this.p.bg.blur / 1000) * H); g.copy(b.tex, base, 1, false, true); g.give(f, b) }
      }
    }
    for (const s of shown) {
      const c = s.clip
      if (c.kind === 'adjust') { if (!this.plain) base = this.adjust(base, c, s.local); continue }
      if (s.other) {
        const a = this.layer(c, s.local), b = this.layer(s.other.clip, s.other.local), def = transitionById.get(s.other.clip.trans!.id) ?? transitionById.get('fade')!, r = g.take()
        const none = g.take()
        g.bind(none, [0, 0, 0, 0])
        g.pass(`${HEAD}uniform sampler2D tA,tB;uniform float p,ratio;${uni(def.params)}
vec4 A(vec2 u){ return u.x<0.||u.y<0.||u.x>1.||u.y>1.?vec4(0):texture(tA,u); } vec4 B(vec2 u){ return u.x<0.||u.y<0.||u.x>1.||u.y>1.?vec4(0):texture(tB,u); }
${def.glsl}
void main(){ o=transition(uv,p); }`, r, { p: s.p!, ratio: W / H, time: t, ...uval(def.params, s.other.clip.trans!.params) }, { tA: (a ?? none).tex, tB: (b ?? none).tex })
        g.give(a, b, none)
        base = g.compose(base, r.tex, 1, 'normal')
        g.give(r)
        continue
      }
      base = this.place(base, c, s.local)
    }
    if (out) g.copy(base.tex, out)
    else g.copy(base.tex, null)
    g.give(base)
  }
  private place(base: Target, c: Clip, local: number): Target {
    const g = this.gl, pose = this.pose(c, local)
    if (!pose || pose.opacity <= 0.001 || pose.w < 0.5 || pose.h < 0.5) return base
    const simple = c.blend === 'normal' && !c.fx?.some(f => !f.off) && !c.shadow && pose.blur < 0.3 && !(c.cutout && c.cutout.mode !== 'remove')
    if (simple || (this.plain && c.blend === 'normal' && !c.shadow)) { this.paint(base, c, pose, local, true); return base }
    const f = this.layer(c, local)
    if (!f) return base
    if (c.shadow) base = this.shadow(base, f, c)
    base = g.compose(base, f.tex, 1, c.blend)
    g.give(f)
    return base
  }
  private shadow(base: Target, f: Target, c: Clip) {
    const g = this.gl, s = c.shadow!, b = g.blur(f, Math.max(0.5, s.blur * g.h * 0.06))
    g.pass(SHADOW, base, { color: [...rgb(s.color), s.opacity], off: [(s.x * g.h) / g.w, -s.y] }, { tex: b.tex }, true)
    g.give(b)
    return base
  }
  private pose(c: Clip, local: number): Pose | null {
    const s = this.srcs.get(c.id)
    return s?.w ? poseOf(c, local, this.gl.w, this.gl.h, s.w, s.h) : null
  }
  /** Rend un clip seul, effets compris, sur un calque transparent. */
  private layer(c: Clip, local: number): Target | null {
    const g = this.gl, pose = this.pose(c, local)
    if (!pose) return null
    let f = g.take()
    g.bind(f, [0, 0, 0, 0])
    if (c.cutout && c.cutout.mode !== 'remove' && this.mattes.get(c.id)?.key) {
      // Sujet net, fond flouté ou remplacé par une couleur.
      const bare = { ...c, cutout: undefined }
      if (c.cutout.mode === 'blur') { this.paint(f, bare, pose, local, true); const b = g.blur(f, (c.cutout.blur / 100) * g.h * 0.06 + 0.5); g.bind(f, [0, 0, 0, 0]); this.paint(f, bare, pose, local, true); g.copy(b.tex, f, 1, false, true); g.give(b) }
      else this.paint(f, bare, pose, local, true, rgb(c.cutout.color))
    }
    this.paint(f, c, pose, local, true)
    if (pose.blur > 0.3) { const b = g.blur(f, pose.blur); g.give(f); f = b }
    if (!this.plain) for (const x of c.fx ?? []) if (!x.off) f = this.effect(f, x.id, val(x.amount, local, 1), local, c.dur, x.params)
    return f
  }
  private effect(f: Target, id: string, amount: number, local: number, dur: number, params?: Record<string, number | string>): Target {
    const def = effectById.get(id), g = this.gl
    if (!def || amount <= 0) return f
    const v = Object.fromEntries((def.params ?? []).map(p => [p.id, params?.[p.id] ?? p.def]))
    const blurred = def.blur ? g.blur(f, Math.max(0.3, (def.blur(amount, v) / 100) * g.h)) : null
    for (let i = 0; i < (def.passes ?? 1); i++) {
      const r = g.take()
      g.pass(`${HEAD}uniform sampler2D tS,tB;uniform float amount,prog,ratio,pass;${uni(def.params)}
vec4 S(vec2 u){ return texture(tS,u); } vec4 B(vec2 u){ return texture(tB,u); }
${def.glsl}
void main(){ o=effect(uv); }`, r, { amount, time: local, prog: dur ? local / dur : 0, ratio: g.w / g.h, pass: i, ...uval(def.params, params) }, { tS: f.tex, tB: (blurred ?? f).tex })
      g.give(f); f = r
    }
    g.give(blurred)
    return f
  }
  private adjust(base: Target, c: Clip, local: number): Target {
    const g = this.gl
    let f = g.take()
    g.pass(ADJUST, f, { ...this.color(c), opacity: val(c.opacity, local, 1) }, { tex: base.tex, lut: { t3: this.lutTex(c) } })
    g.give(base)
    for (const x of c.fx ?? []) if (!x.off) f = this.effect(f, x.id, val(x.amount, local, 1), local, c.dur, x.params)
    return f
  }
  private lutTex(c: Clip) { return c.filter && !this.plain ? this.lutOf(c.filter.id) : this.noLut }
  private color(c: Clip): Record<string, Uniform> {
    const a = new Float32Array(16)
    if (c.adjust && !this.plain) COLOR_KEYS.forEach((k, i) => { a[i] = (c.adjust![k] ?? 0) / 100 })
    return { 'adj[0]': a, lutAmt: c.filter && !this.plain ? c.filter.amount : 0, seed: (this.frame++ % 97) * 1.7 }
  }
  private frame = 0
  private paint(dst: Target, c: Clip, p: Pose, _local: number, blend: boolean, solid?: number[]) {
    const g = this.gl, s = this.srcs.get(c.id)!, k = cropOf(c), m = c.mask, mt = c.cutout ? this.mattes.get(c.id) : undefined
    const unit = Math.min(g.w, g.h), bw = c.border ? c.border.width * unit : 0
    const types = { none: 0, rect: 1, ellipse: 2, linear: 3, mirror: 4, heart: 5, star: 6 }
    g.draw(LAYER_V, solid ? LAYER_F.replace('vec4 r=vec4(c*a,a)*cover;', 'c=solid; vec4 r=vec4(c*a,a)*cover;').replace('uniform sampler2D tex,matte;', 'uniform vec3 solid; uniform sampler2D tex,matte;') : LAYER_F, dst, {
      ...this.color(c), ...(solid ? { solid } : {}), center: [p.cx, p.cy], size: [p.w, p.h], rot: (p.rot * Math.PI) / 180, pad: bw + 2,
      crop: [k.l, k.t, 1 - k.l - k.r, 1 - k.t - k.b], clip: p.clip, flip: [p.flipX ? 1 : 0, p.flipY ? 1 : 0], texel: [1 / s.tw, 1 / s.th], i_rot: s.rot, pre: 0, time: 0,
      opacity: p.opacity, radius: (c.radius ?? 0) * Math.min(p.w, p.h) * 0.5, border: [...rgb(c.border?.color ?? '#ffffff'), bw],
      key: c.chroma ? [...rgb(c.chroma.color), 1] : [0, 0, 0, 0], keyOpt: c.chroma ? [c.chroma.similarity * 0.5, c.chroma.smooth * 0.4, c.chroma.spill, 0] : [0, 0, 0, 0],
      i_matte: mt?.key ? 1 : 0, i_mask: m ? types[m.type] : 0, mask: m ? [m.x, m.y, Math.max(0.001, m.w), Math.max(0.001, m.h)] : [0, 0, 1, 1], maskOpt: m ? [m.feather, m.radius, m.invert ? 1 : 0, 0] : [0, 0, 0, 0], mask3: [((m?.rot ?? 0) * Math.PI) / 180, 0, 0, 0],
    }, { tex: s.tex, matte: mt?.key ? mt.tex : this.white, lut: { t3: this.lutTex(c) } }, blend)
  }
  /** Oublie tout ce qui concerne un clip dont la source a changé. */
  forget(ids?: string[]) {
    for (const [id, r] of this.readers) if (!ids || ids.includes(id)) { r.close(); this.readers.delete(id) }
    for (const [id, s] of this.srcs) if (!ids || ids.includes(id)) { this.gl.gl.deleteTexture(s.tex); this.srcs.delete(id) }
    for (const [id, s] of this.mattes) if (!ids || ids.includes(id)) { this.gl.gl.deleteTexture(s.tex); this.mattes.delete(id) }
  }
  destroy() { this.forget(); this.gl.destroy() }
}
/** Change quand une police finit de charger, pour redessiner les textes. */
export let fontStamp = 0
export const bumpFonts = () => { fontStamp++ }
