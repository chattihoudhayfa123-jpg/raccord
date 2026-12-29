/**
 * Transitions. `p` arrive linéaire : chaque shader choisit son accélération.
 * Règle commune : à p = 0 l'image est exactement A, à p = 1 exactement B. Les tailles sont relatives au cadre, donc l'aperçu réduit et l'export se ressemblent.
 */
import type { Param, Transition } from './types.ts'
import { GLSL } from './effects.ts'

export const TRANSITION_CATS = [
  { id: 'base', fr: 'Fondus', en: 'Dissolves' },
  { id: 'mouvement', fr: 'Mouvement', en: 'Movement' },
  { id: 'zoom', fr: 'Zoom et rotation', en: 'Zoom and spin' },
  { id: 'volets', fr: 'Volets', en: 'Wipes' },
  { id: 'lumiere', fr: 'Lumière', en: 'Light' },
  { id: 'distorsion', fr: 'Distorsion', en: 'Distortion' },
  { id: 'pellicule', fr: 'Pellicule et matière', en: 'Film and texture' },
  { id: 'glitch', fr: 'Numérique', en: 'Digital' },
  { id: '3d', fr: 'Relief', en: '3D' },
]

const LIB = GLSL + `
/* Accélérations sans branche : avec un test, le compilateur HLSL de Windows met jusqu'à 10 s sur certains shaders. */
float io3(float p){ float q=min(p,1.-p),c=4.*q*q*q; return mix(c,1.-c,step(.5,p)); }
float io5(float p){ float q=min(p,1.-p),c=16.*q*q*q*q*q; return mix(c,1.-c,step(.5,p)); }
float bell(float p){ return sat(4.*p*(1.-p)); }
vec4 Am(vec2 u){ return A(mir(u)); }
vec4 Bm(vec2 u){ return B(mir(u)); }
float cov(vec2 u){ vec2 d=min(u,1.-u),w=max(fwidth(u),1e-6),c=clamp(d/w+.5,0.,1.); return c.x*c.y; }
vec4 scr(vec4 c,vec3 l){ return vec4(c.a-(c.a-c.rgb)*exp(-l),c.a); }
`
// Sens du mouvement : l'image avance de `D()` dans le repère de la texture.
const DIR = 'vec2 D(){ return dir<.5?vec2(1,0):dir<1.5?vec2(-1,0):dir<2.5?vec2(0,-1):vec2(0,1); }\n'
const dir: Param = { id: 'dir', fr: 'Direction', en: 'Direction', type: 'select', def: 0, options: [{ v: 0, fr: 'Vers la gauche', en: 'Left' }, { v: 1, fr: 'Vers la droite', en: 'Right' }, { v: 2, fr: 'Vers le haut', en: 'Up' }, { v: 3, fr: 'Vers le bas', en: 'Down' }] }
const range = (id: string, fr: string, en: string, min: number, max: number, def: number, step = 1): Param => ({ id, fr, en, type: 'range', min, max, step, def })
const color = (id: string, fr: string, en: string, def: string): Param => ({ id, fr, en, type: 'color', def })
const soft = (def: number) => range('soft', 'Douceur du bord', 'Edge softness', 0, 100, def)

const T = (id: string, fr: string, en: string, cat: string, dur: number, glsl: string, params?: Param[]): Transition =>
  ({ id, fr, en, cat, dur, glsl: LIB + (params?.some(x => x.id === 'dir') ? DIR : '') + glsl, ...(params ? { params } : {}) })

// --- Morceaux partagés -------------------------------------------------------
/** A et B côte à côte, parcourus avec un flou de mouvement proportionnel à la vitesse. */
const SLIDE = `
vec4 two(vec2 u,vec2 d){ return dot(u-.5,d)+.5<1.?Am(u):Bm(u-d); }
vec4 slide(vec2 uv,float p,vec2 d){
  float e=io5(p),v=io5(min(1.,p+.03))-io5(max(0.,p-.03)),j=ign(); vec4 c=vec4(0);
  for(int i=0;i<20;i++) c+=two(uv+d*(e+v*((float(i)+j)/20.-.5)*.7),d);
  return c/20.; }
`
/** Zoom continu en échelle logarithmique : le plan change au milieu du mouvement, pendant l'obturation. */
const ZOOM = `
vec4 zoom(vec2 uv,float p,float L){
  float e=io5(p),v=io5(min(1.,p+.04))-io5(max(0.,p-.04)),j=ign(); vec4 c=vec4(0);
  for(int i=0;i<24;i++){ float s=e+v*((float(i)+j)/24.-.5)*.8; c+=s<.5?Am(.5+(uv-.5)*exp(-L*s)):Bm(.5+(uv-.5)*exp(-L*(s-1.))); }
  return c/24.; }
`
/** Volet : B gagne là où `t` (0 à 1) est dépassé par `e`. */
const MASK = 'vec4 wipe(vec2 uv,float t,float e,float w){ return mix(B(uv),A(uv),smoothstep(e*(1.+w)-w,e*(1.+w),t)); }\n'
/** Rayon et plan en perspective, pour le cube, le retournement et la porte. */
const RAY = `
vec2 S2; float sg; bool ve;
vec2 enter(vec2 uv){ ve=dir>1.5; sg=(dir<.5||dir>2.5)?1.:-1.; S2=vec2(ratio,1.); vec2 q=(uv-.5)*S2; if(ve){ q=q.yx; S2=S2.yx; } q.x*=sg; return q; }
vec2 leave(vec2 u){ if(sg<0.) u.x=1.-u.x; return ve?u.yx:u; }
vec3 turn(vec3 v,float a){ float c=cos(a),s=sin(a); return vec3(v.x*c-v.z*s,v.y,v.x*s+v.z*c); }
`

export const TRANSITIONS: Transition[] = [
  // --- Fondus ----------------------------------------------------------------
  T('fade', 'Fondu enchaîné', 'Cross dissolve', 'base', 1, 'vec4 transition(vec2 uv,float p){ return mix(A(uv),B(uv),p); }'),
  // Mélange en lumière linéaire : les hautes lumières percent d'abord, comme au tirage.
  T('filmfade', 'Fondu filmique', 'Film dissolve', 'base', 1, `
vec4 transition(vec2 uv,float p){ vec4 a=A(uv),b=B(uv); return vec4(pow(mix(pow(a.rgb,vec3(2.2)),pow(b.rgb,vec3(2.2)),p),vec3(1./2.2)),mix(a.a,b.a,p)); }`),
  T('black', 'Fondu au noir', 'Dip to black', 'base', 1.2, `
vec4 transition(vec2 uv,float p){ vec4 a=A(uv),b=B(uv); float k=smoothstep(0.,.48,p),q=smoothstep(.52,1.,p); return vec4(a.rgb*(1.-k)+b.rgb*q,mix(a.a,b.a,smoothstep(.45,.55,p))); }`),
  T('white', 'Fondu au blanc', 'Dip to white', 'base', 1.2, `
vec4 transition(vec2 uv,float p){ vec4 a=A(uv),b=B(uv); float k=smoothstep(0.,.48,p),q=smoothstep(.52,1.,p),m=smoothstep(.45,.55,p),al=mix(a.a,b.a,m); return vec4(a.rgb*(1.-k)+b.rgb*q+al*max(0.,k-q),al); }`),
  T('color', 'Fondu par une couleur', 'Dip to color', 'base', 1.2, `
vec4 transition(vec2 uv,float p){ vec4 a=A(uv),b=B(uv); float k=smoothstep(0.,.48,p),q=smoothstep(.52,1.,p),m=smoothstep(.45,.55,p),al=mix(a.a,b.a,m); return vec4(a.rgb*(1.-k)+b.rgb*q+tint*al*max(0.,k-q),al); }`,
    [color('tint', 'Couleur', 'Color', '#f0803c')]),
  T('additive', 'Fondu additif', 'Additive dissolve', 'base', 1, `
vec4 transition(vec2 uv,float p){ vec4 a=A(uv)*(1.-smoothstep(.35,1.,p)),b=B(uv)*smoothstep(0.,.65,p); return min(a+b,vec4(1)); }`),
  T('blurfade', 'Fondu flou', 'Blur dissolve', 'base', 1, `
vec4 transition(vec2 uv,float p){
  float k=bell(p),r=.055*k*k,m=smoothstep(.2,.8,p),j=ign(),f=j*1.4; vec4 c=vec4(0);
  for(int i=0;i<20;i++){ float a=float(i)*2.39996+f; vec2 u=uv+sqrt((float(i)+.5)/20.)*r*vec2(cos(a)/ratio,sin(a)); c+=(float((i*7)%20)+j)/20.<m?Bm(u):Am(u); }
  return c/20.; }`),
  // Les zones claires de l'image entrante arrivent d'abord, les ombres suivent.
  T('lumafade', 'Fondu par luminance', 'Luma dissolve', 'base', 1.2, `
vec4 transition(vec2 uv,float p){ vec4 a=A(uv),b=B(uv); float l=1.-luma(mix(a.rgb,b.rgb,.7)),w=.35,e=p*(1.+w); return mix(a,b,smoothstep(l-.001,l+w,e)*step(1e-5,p)); }`),

  // --- Mouvement -------------------------------------------------------------
  T('push', 'Pousser', 'Push', 'mouvement', 0.8, 'vec4 transition(vec2 uv,float p){ vec2 d=D(),u=uv+d*io3(p); return dot(u-.5,d)+.5<1.?A(u):B(u-d); }', [dir]),
  T('slideleft', 'Glissé à gauche', 'Slide left', 'mouvement', 0.6, SLIDE + 'vec4 transition(vec2 uv,float p){ return slide(uv,p,vec2(1,0)); }'),
  T('slideright', 'Glissé à droite', 'Slide right', 'mouvement', 0.6, SLIDE + 'vec4 transition(vec2 uv,float p){ return slide(uv,p,vec2(-1,0)); }'),
  T('slideup', 'Glissé vers le haut', 'Slide up', 'mouvement', 0.6, SLIDE + 'vec4 transition(vec2 uv,float p){ return slide(uv,p,vec2(0,-1)); }'),
  T('slidedown', 'Glissé vers le bas', 'Slide down', 'mouvement', 0.6, SLIDE + 'vec4 transition(vec2 uv,float p){ return slide(uv,p,vec2(0,1)); }'),
  // Panoramique filé : quatre largeurs d'image parcourues, la coupe est cachée dans le flou.
  T('whip', 'Filé', 'Whip pan', 'mouvement', 0.5, `
vec4 transition(vec2 uv,float p){
  vec2 d=D(); float e=io3(p),v=(io3(min(1.,p+.03))-io3(max(0.,p-.03)))*smoothstep(0.,.1,p)*smoothstep(1.,.9,p),j=ign(); vec4 c=vec4(0);
  for(int i=0;i<20;i++){ float s=e+v*((float(i)+j)/20.-.5); c+=s<.5?Am(uv+d*s*4.):Bm(uv+d*(s-1.)*4.); }
  return c/20.; }`, [dir]),
  T('cover', 'Recouvrir', 'Cover', 'mouvement', 0.8, `
vec4 transition(vec2 uv,float p){
  vec2 d=D(),u=uv+d*(io3(p)-1.); float e=io3(p),t=dot(u-.5,d)+.5; if(t>=0.) return B(u);
  vec4 a=A(uv+d*e*.3); a.rgb*=(1.-.35*e)*(1.-.55*exp(t*16.)*smoothstep(0.,.06,e)); return a; }`, [dir]),
  T('reveal', 'Découvrir', 'Reveal', 'mouvement', 0.8, `
vec4 transition(vec2 uv,float p){
  vec2 d=D(); float e=io3(p); vec2 u=uv+d*e; float t=dot(u-.5,d)+.5; if(t<1.) return A(u);
  vec4 b=B(uv+d*(e-1.)*.3); b.rgb*=(.65+.35*e)*(1.-.55*exp((1.-t)*16.)*(1.-smoothstep(.85,1.,e))); return b; }`, [dir]),
  T('shake', 'Secousse', 'Impact shake', 'mouvement', 0.6, `
vec2 off(float p){ return vec2(sin(p*47.)+.5*sin(p*89.+1.),cos(p*53.)+.5*sin(p*97.+2.)); }
vec4 at(vec2 u,float p){ return p<.5?Am(u):Bm(u); }
vec4 transition(vec2 uv,float p){
  float x=(p-.5)*4.6,k=exp(-x*x)*smoothstep(0.,.2,p)*smoothstep(1.,.8,p),j=ign(); vec4 r=vec4(0),g=r,b=r;
  for(int i=0;i<7;i++){ float s=p+((float(i)+j)/7.-.5)*.05; vec2 o=off(s)*.05*k*vec2(1,ratio*.8),u=.5+(uv-.5)*(1.-.12*k)+o; r+=at(u+o*.18,p); g+=at(u,p); b+=at(u-o*.18,p); }
  return vec4(r.r,g.g,b.b,max(g.a,max(r.a,b.a)))/7.; }`),

  // --- Zoom et rotation ------------------------------------------------------
  T('zoomin', 'Zoom avant', 'Zoom in', 'zoom', 0.7, ZOOM + 'vec4 transition(vec2 uv,float p){ return zoom(uv,p,1.5); }'),
  T('zoomout', 'Zoom arrière', 'Zoom out', 'zoom', 0.7, ZOOM + 'vec4 transition(vec2 uv,float p){ return zoom(uv,p,-1.5); }'),
  T('punch', 'Coup de zoom', 'Zoom punch', 'zoom', 0.6, `
float Z(float p){ const float c=.4; if(p<c){ float q=p/c; return 1.+.9*q*q*q*q; } float t=min(1.,(p-c)/(1.-c)),q=1.-t; return 1.+.9*q*q*q*q*q*cos(t*7.); }
vec4 transition(vec2 uv,float p){
  float j=ign(),w=.09*bell(p); vec4 c=vec4(0);
  for(int i=0;i<16;i++){ float s=clamp(p+((float(i)+j)/16.-.5)*w,0.,1.); vec2 u=.5+(uv-.5)/Z(s); c+=s<.4?Am(u):Bm(u); }
  return c/16.; }`),
  T('spin', 'Vrille', 'Spin', 'zoom', 0.7, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float e=io5(p),v=io5(min(1.,p+.04))-io5(max(0.,p-.04)),j=ign(); vec4 c=vec4(0);
  for(int i=0;i<24;i++){ float s=e+v*((float(i)+j)/24.-.5)*.6,z=1.+.45*bell(sat(s)); vec2 u=inv(rot2((s<.5?s:s-1.)*PI)*q/z); c+=s<.5?Am(u):Bm(u); }
  return c/24.; }`),
  T('roll', 'Bascule', 'Tilt and zoom', 'zoom', 0.8, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float j=ign(),w=.1*bell(p); vec4 c=vec4(0);
  for(int i=0;i<14;i++){ float s=sat(p+((float(i)+j)/14.-.5)*w),e=io3(s),b=bell(s),z=1.+.6*b*b; vec2 u=inv(rot2((s<.5?e:e-1.)*.7)*q/z); c+=s<.5?Am(u):Bm(u); }
  return c/14.; }`),

  // --- Volets ----------------------------------------------------------------
  T('wipe', 'Volet', 'Wipe', 'volets', 0.8, MASK + `
vec4 transition(vec2 uv,float p){ return wipe(uv,.5-dot(uv-.5,D()),p*p*(3.-2.*p),.003+soft*.006); }`, [{ ...dir, def: 1 }, soft(6)]),
  T('clock', 'Horloge', 'Clock wipe', 'volets', 1, MASK + `
vec4 transition(vec2 uv,float p){ vec2 q=asp(uv); float t=fract(atan(q.x,q.y)/(2.*PI)+1.); return wipe(uv,t,mix(p,p*p*(3.-2.*p),.5),.0025/max(length(q),.02)); }`),
  T('iris', 'Iris', 'Iris', 'volets', 0.9, `
vec4 transition(vec2 uv,float p){
  vec2 c=vec2(cx,100.-cy)*.01,k=vec2(ratio,1.),q=(uv-c)*k,m=max(c,1.-c)*k; float w=.004+soft*.004,R=length(m)+w,e=mix(p*p,p*p*(3.-2.*p),.5);
  return mix(B(uv),A(uv),smoothstep(e*(R+w)-w,e*(R+w),length(q)+1e-5)); }`, [soft(4), range('cx', 'Centre horizontal', 'Center X', 0, 100, 50), range('cy', 'Centre vertical', 'Center Y', 0, 100, 50)]),
  T('diamond', 'Losange', 'Diamond', 'volets', 0.9, `
vec4 transition(vec2 uv,float p){ vec2 q=abs(asp(uv)); float w=.004+soft*.004,R=(ratio+1.)*.5+w,e=p*p*(3.-2.*p); return mix(B(uv),A(uv),smoothstep(e*(R+w)-w,e*(R+w),q.x+q.y+1e-5)); }`, [soft(4)]),
  T('heart', 'Cœur', 'Heart', 'volets', 1, `
float heart(vec2 p){ p.x=abs(p.x); if(p.y+p.x>1.) return length(p-vec2(.25,.75))-.35355; vec2 a=p-vec2(0,1),b=p-.5*max(p.x+p.y,0.); return sqrt(min(dot(a,a),dot(b,b)))*sign(p.x-p.y); }
vec4 transition(vec2 uv,float p){ float s=max(p*p*(1.6-.6*p)*corner()/.33,1e-4),d=heart(asp(uv)/s+vec2(0,.52))*s; return mix(A(uv),B(uv),smoothstep(.004,-.004,d)*step(1e-4,p)); }`),
  T('blinds', 'Store', 'Blinds', 'volets', 0.9, `
vec4 transition(vec2 uv,float p){
  float t=uv.y*n,i=(n-1.-floor(t))/n,e=io3(sat((p-i*.35)/.65)),f=1.-fract(t); vec4 c=mix(B(uv),A(uv),smoothstep(e*1.03-.03,e*1.03,f));
  c.rgb*=1.-.4*exp(-abs(f-e)*14.)*bell(e); return c; }`, [range('n', 'Lames', 'Slats', 3, 30, 9)]),
  T('checker', 'Damier', 'Checkerboard', 'volets', 1, `
vec4 transition(vec2 uv,float p){
  vec2 g=vec2(max(1.,floor(n*ratio+.5)),n),i=floor(uv*g),f=abs(fract(uv*g)-.5)*2.; float dl=(i.x/g.x+1.-(i.y+1.)/g.y)*.28+mod(i.x+i.y,2.)*.12,e=io3(sat((p-dl)/(1.-.68)));
  return mix(B(uv),A(uv),smoothstep(e*1.04-.04,e*1.04,max(f.x,f.y))); }`, [range('n', 'Rangées', 'Rows', 2, 20, 6)]),
  // Coupe en biais tenue par un ruban, comme sur une colleuse.
  T('splice', 'Collure', 'Splice', 'volets', 0.9, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv),n=normalize(vec2(1.,-.38)); float e=io3(p),w=.055,E=abs(n.x)*ratio*.5+abs(n.y)*.5+w+.01,d=dot(q,n)-mix(-E,E,e);
  vec4 c=d<0.?B(vec2(mir(uv+vec2((1.-e)*.12,0.)))):A(mir(uv-vec2(e*.12,0.)));
  float px=fwidth(d),t=smoothstep(w+px,w,abs(d)),l=vn(vec2(dot(q,vec2(-n.y,n.x))*240.,d*14.));
  vec3 tape=mix(c.rgb,vec3(.93,.87,.74)*c.a,.26+.07*l)+c.a*.1*smoothstep(.012,0.,abs(abs(d)-w+.006));
  c.rgb=mix(c.rgb,tape,t); c.rgb*=1.-.75*smoothstep(.0035+px,.0015,abs(d)); return c; }`),
  T('doors', 'Portes', 'Doors', 'volets', 0.9, `
vec4 transition(vec2 uv,float p){
  bool v=axis>.5; float e=io3(p),x=(v?uv.y:uv.x)-.5,s=x<0.?-1.:1.,y=x-s*e*.5; if(y*s>=0.) { vec2 o=v?vec2(0,s*e*.5):vec2(s*e*.5,0); return A(uv-o); }
  vec4 b=B(.5+(uv-.5)/mix(1.18,1.,e)); b.rgb*=(.45+.55*e)*(1.-.6*exp(y*s*18.)*(1.-smoothstep(.8,1.,e))); return b; }`,
    [{ id: 'axis', fr: 'Ouverture', en: 'Opening', type: 'select', def: 0, options: [{ v: 0, fr: 'Horizontale', en: 'Horizontal' }, { v: 1, fr: 'Verticale', en: 'Vertical' }] }]),
  T('strips', 'Bandes croisées', 'Sliding strips', 'volets', 0.9, `
vec4 transition(vec2 uv,float p){
  float i=floor(uv.y*n),s=mod(i,2.)<.5?1.:-1.,e=io5(sat((p-(n-1.-i)/max(1.,n-1.)*.3)/.7)); vec2 d=vec2(s,0),u=uv+d*e; vec4 c=dot(u-.5,d)+.5<1.?A(u):B(u-d);
  float f=fract(uv.y*n); c.rgb*=1.-.35*bell(e)*smoothstep(.12,0.,min(f,1.-f)); return c; }`, [range('n', 'Bandes', 'Strips', 2, 16, 6)]),

  // --- Lumière ---------------------------------------------------------------
  T('flash', 'Flash', 'Flash', 'lumiere', 0.5, `
vec4 transition(vec2 uv,float p){
  float k=p<.3?pow(p/.3,3.):pow(1.-(p-.3)/.7,2.4); vec4 c=p<.3?A(uv):B(uv); float l=luma(c.rgb);
  return scr(c,(k*k*5.+k*1.5*l)*vec3(1.,.96,.88)); }`),
  T('leak', 'Fuite de lumière', 'Light leak', 'lumiere', 1.2, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float k=bell(p),n=fbm(q*1.1+vec2(-p*1.7,p*.5)),m=fbm(q*2.3+vec2(-p*2.4,3.)),x=uv.x-mix(-.5,1.5,p)+(n-.5)*.7,g=exp(-x*x*7.),h=exp(-pow(uv.x-mix(1.3,-.2,p)+(m-.5)*.6,2.)*14.)*smoothstep(.3,.8,uv.y+n*.4);
  float f=k*(g*1.7+h*.9+smoothstep(.45,.9,n)*.4); vec4 c=mix(A(uv),B(uv),smoothstep(.3,.7,p));
  c.rgb*=mix(vec3(1),vec3(1.,.66,.4),sat(f)); return scr(c,f*vec3(1.15,.24,.03)+f*f*vec3(.12,.2,.03)+pow(g,3.)*k*k*vec3(.6,.75,.35)); }`),
  // Surexposition : les hautes lumières brûlent d'abord, puis tout le cadre.
  T('expose', 'Surexposition', 'Overexpose', 'lumiere', 0.9, `
vec4 burnt(vec4 c,float k){ vec3 x=c.a>0.?c.rgb/c.a:vec3(0); x=1.-pow(1.-min(x,.9999),vec3(1.+k*k*11.)); k*=k*k; return vec4(mix(x,vec3(1),k*k)*c.a,c.a); }
vec4 transition(vec2 uv,float p){ float k=1.-abs(2.*p-1.); return mix(burnt(A(uv),k),burnt(B(uv),k),smoothstep(.42,.58,p)); }`),
  T('beam', 'Trait de lumière', 'Light sweep', 'lumiere', 0.9, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float e=mix(p,io3(p),.6),E=ratio*.5+.75,x=q.x+q.y*.22-mix(-E,E,e),k=smoothstep(0.,.08,p)*smoothstep(1.,.92,p); vec4 c=mix(B(uv),A(uv),smoothstep(-.012,.012,x));
  float g=exp(-x*x*2600.)*3.2+exp(-abs(x)*16.)*.95+exp(-abs(x)*4.5)*.3*(.7+.6*vn(vec2(q.y*5.,p*6.))); return scr(c,g*k*vec3(1.,.8,.55)); }`),

  // --- Distorsion ------------------------------------------------------------
  T('ripple', 'Ondulation', 'Ripple', 'distorsion', 1.1, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float r=length(q),R=corner(),f=mix(p,p*p*(3.-2.*p),.5)*(R+.7)-.35,d=r-f,k=smoothstep(0.,.15,p)*smoothstep(1.,.8,p),env=exp(-d*d*34.)*k,s=sin(d*44.);
  vec2 u=uv+q/max(r,.001)*s*env*.035/vec2(ratio,1.); vec4 c=mix(Bm(u),Am(u),smoothstep(-.05,.05,d)); return scr(c,vec3(max(0.,cos(d*44.))*env*.45)); }`),
  T('swirl', 'Tourbillon', 'Swirl', 'distorsion', 1, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float k=1.-abs(2.*p-1.); k=k*k*k*(1.6-.6*k); float r=length(q)/corner(),a=k*7.*(1.-smoothstep(0.,1.,r)); vec2 u=inv(rot2(p<.5?a:-a)*q*(1.-.25*k*(1.-r))); return mix(Am(u),Bm(u),smoothstep(.4,.6,p)); }`),
  // Les deux images glissent l'une vers l'autre selon leurs écarts de luminance, mesurés sur une grille large pour rester lisse.
  T('morph', 'Morphing', 'Morph', 'distorsion', 1.1, `
vec2 knot(vec2 i,vec2 g){ vec2 s=vec2(0); for(int k=0;k<5;k++){ vec2 u=(i+vec2(h1(vec2(k,1.))-.5,h1(vec2(k,2.))-.5))/g; s+=vec2(luma(Am(u).rgb),luma(Bm(u).rgb)); } return s/5.; }
vec2 field(vec2 u){ vec2 g=vec2(9.*ratio,9.),q=u*g,i=floor(q),f=q-i; f=f*f*(3.-2.*f); return mix(mix(knot(i,g),knot(i+vec2(1,0),g),f.x),mix(knot(i+vec2(0,1),g),knot(i+vec2(1,1),g),f.x),f.y); }
vec4 transition(vec2 uv,float p){ float e=io3(p); vec2 l=field(uv),o=vec2(l.x-l.y,l.x+l.y-1.)*vec2(.3,.2); return mix(Am(uv+o*e),Bm(uv-o*(1.-e)),smoothstep(.15,.85,e)); }`),
  T('liquid', 'Liquide', 'Liquid', 'distorsion', 1.1, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv)*2.2; float k=bell(p),e=io3(p); float z=p*1.4; vec2 w=vec2(vn(q+vec2(0,z))*.65+vn(q*2.3+vec2(z,4.))*.35,vn(q+vec2(5.2,-z))*.65+vn(q*2.3+vec2(9.,z))*.35)-.5; float n=fbm(q*.8+w*2.4+3.),m=smoothstep(n-.09,n+.09,e*1.4-.2);
  vec2 o=w*.42*k; vec4 a=Am(uv+o*e*1.6),b=Bm(uv-o*(1.-e)*1.6); vec4 c=mix(a,b,m); return scr(c,vec3(4.*m*(1.-m)*k*.28)); }`),
  T('stretch', 'Étirement', 'Stretch', 'distorsion', 0.7, `
vec4 transition(vec2 uv,float p){
  float j=ign(); vec4 c=vec4(0);
  for(int i=0;i<8;i++){ float s=sat(p+((float(i)+j)/8.-.5)*.05*bell(p)),k=1.-abs(2.*s-1.); k=k*k*k*2.6; c+=s<.5?A(vec2(1.-pow(1.-uv.x,exp(-k)),uv.y)):B(vec2(pow(uv.x,exp(-k)),uv.y)); }
  return c/8.; }`),

  // --- Pellicule et matière --------------------------------------------------
  T('burn', 'Brûlure de pellicule', 'Film burn', 'pellicule', 1.4, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float n=fbm(q*2.6+7.)*.62+fbm(q*9.+2.)*.16+length(q-vec2(.16*ratio,-.08))/(corner()*1.35)*.42; n=sat((n-.24)/.74);
  float e=mix(p,p*p*(3.-2.*p),.6)*1.5-.25,d=e-n,k=smoothstep(0.,.08,p)*smoothstep(1.,.92,p); vec4 a=Am(uv+vec2(fbm(q*7.)-.5,fbm(q*7.+4.)-.5)*.05*smoothstep(-.2,0.,d)*k),b=B(uv);
  a.rgb*=mix(vec3(1),vec3(.75,.36,.12),smoothstep(-.24,-.07,d)*k)*mix(1.,.04,smoothstep(-.1,-.025,d)*k);
  vec4 c=mix(a,b,smoothstep(-.004,.012,d)); float h=exp(-pow((d-.004)*46.,2.)),g=exp(-abs(d)*13.); float fl=.85+.3*vn(vec2(time*9.,1.));
  return scr(c,k*fl*(h*vec3(3.2,1.9,.7)+g*vec3(.95,.3,.05))); }`),
  // Amorce d'opérateur : mire, balayage et décompte.
  T('leader', 'Amorce', 'Film leader', 'pellicule', 1.6, `
float seg(vec2 p,vec2 a,vec2 b){ vec2 q=p-a,d=b-a; return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.)); }
float arc(vec2 p,float r,float mid,float h){ p=rot2(mid)*p; p.y=abs(p.y); return atan(p.y,p.x)<h?abs(length(p)-r):length(p-r*vec2(cos(h),sin(h))); }
float digit(vec2 p,float n){
  if(n>2.5) return min(arc(p-vec2(0,.105),.105,.45,2.02),arc(p-vec2(0,-.115),.125,-.4,1.97));
  if(n>1.5) return min(arc(p-vec2(0,.09),.12,1.15,1.75),min(seg(p,vec2(.1,.024),vec2(-.13,-.225)),seg(p,vec2(-.13,-.225),vec2(.135,-.225))));
  return min(seg(p,vec2(.02,-.225),vec2(.02,.21)),seg(p,vec2(.02,.21),vec2(-.085,.12))); }
vec4 transition(vec2 uv,float p){
  if(p<.12||p>.88){ float x=p<.12?.12-p:p-.88; vec4 c=p<.12?A(uv):B(uv); float k=exp(-x*58.)-exp(-.12*58.); return scr(c,vec3(1.,.93,.8)*k*4.); }
  float s=(p-.12)/.76*3.,i=floor(min(s,2.999)),f=s-i,fr=floor(time*24.+.01); vec2 q=asp(uv)+(vec2(h1(vec2(fr,1.)),h1(vec2(fr,2.)))-.5)*.008; float u=min(ratio,1.); q/=u;
  float r=length(q),a=fract(atan(q.x,q.y)/(2.*PI)+1.),px=1.5/res.y/u,g=.74+.05*(h1(vec2(fr,5.))-.5)-.16*r*r; g*=mix(1.,.62,smoothstep(.002/max(r,.01),0.,a-f));
  float l=min(abs(q.x),abs(q.y)); l=min(l-.0022,min(abs(r-.40),abs(r-.355))-.0045); g*=mix(1.,.16,smoothstep(px,-px,l)); g*=mix(1.,.08,smoothstep(px,-px,digit(q,3.-i)-.028));
  g+=(vn(uv*vec2(ratio,1.)*260.+fr*7.)-.5)*.13; float sx=h1(vec2(floor(fr/3.),8.)); g+=.3*smoothstep(.0016,0.,abs(uv.x-sx))*step(.4,vn(vec2(uv.y*5.,fr)));
  vec4 c=vec4(g*vec3(1.,.955,.86),1.); c.rgb+=(exp(-(p-.12)*70.)+exp(-(.88-p)*70.))*.8; return clamp(c,0.,1.); }`),
  // La bande saute d'une image dans la fenêtre du projecteur.
  T('filmroll', 'Défilement de pellicule', 'Film roll', 'pellicule', 0.8, `
vec4 cell(vec2 u,float k){ const float L=1.09; float i=floor((1.-u.y)/L); vec2 v=vec2(u.x,u.y+i*L); vec2 w=clamp(v,0.,1.); vec4 c=i<1.?A(w):B(w); float r=.05*k; vec2 q=abs(asp(v))-vec2(ratio,1.)*.5+r; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r;
  return mix(c,vec4(.035,.026,.02,1.),max(step(v.y,0.),smoothstep(-.002,.002,d)*step(.001,k))); }
vec4 transition(vec2 uv,float p){
  float k=smoothstep(0.,.12,p)*smoothstep(1.,.88,p),e=io5(p)+.035*sin(p*26.)*k*k,v=io5(min(1.,p+.03))-io5(max(0.,p-.03)),j=ign(); vec2 u=uv-vec2(.006*sin(p*41.)*k,e*1.09); vec4 c=vec4(0);
  for(int i=0;i<14;i++) c+=cell(u+vec2(0,v*((float(i)+j)/14.-.5)*.7),k); c/=14.; return scr(c,vec3(.5,.3,.12)*k*.35*vn(vec2(p*30.,2.))); }`),
  T('ink', 'Encre', 'Ink', 'pellicule', 1.4, `
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); vec2 w=vec2(fbm(q*3.),fbm(q*3.+5.))-.5; float r=min(length(q-vec2(-.22*ratio,.12)),min(length(q-vec2(.25*ratio,-.16))+.12,length(q-vec2(.1*ratio,.3))+.3));
  float n=sat((r/(corner()*1.25)+(fbm(q*4.+w*3.)-.5)*.42+(vn(q*21.)-.5)*.06+.1)/1.12),e=mix(p*p,p,.55)*1.62-.06,d=e-n,k=smoothstep(0.,.05,p)*smoothstep(1.,.85,p);
  vec4 a=A(uv),b=B(uv); float wet=smoothstep(-.09,0.,d),in1=smoothstep(0.,.016,d),in2=smoothstep(.06,.44,d+(fbm(q*6.+w*2.)-.5)*.3*k); in2=max(in2,1.-smoothstep(1.,.86,p));
  a.rgb*=1.-.3*wet*k; vec4 i=vec4(tint*(.75+.5*fbm(q*5.+w*4.)),1.)*max(a.a,b.a); return mix(a,mix(i,b,in2),in1*step(1e-4,p)); }`, [color('tint', 'Couleur de l’encre', 'Ink color', '#11131c')]),
  T('tear', 'Papier déchiré', 'Torn paper', 'pellicule', 1.1, `
float line(float y){ return .16*y+(vn(vec2(y*4.,1.))*.65+vn(vec2(y*11.,5.))*.35-.5)*.34+(vn(vec2(y*38.,4.))-.5)*.022+(vn(vec2(y*110.,6.))-.5)*.007; }
vec2 move(vec2 q,float s,float a,float t){ vec2 c=vec2(0,-.62); q.x-=s*t; return rot2(s*a)*(q-c)+c; }
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv); float a=.1*smoothstep(0.,.6,p),e=p*p*p*(1.4-.4*p),t=e*(ratio*.5+.62),k=smoothstep(0.,.1,p); vec2 l=move(q,-1.,a,t),r=move(q,1.,a,t);
  float dl=l.x-line(l.y),dr=line(r.y)-r.x,fl=(.008+.03*vn(vec2(l.y*21.,2.))+.008*vn(vec2(l.y*120.,3.)))*k,fr=(.004+.012*vn(vec2(r.y*24.,9.)))*k;
  vec4 c=B(uv); c.rgb*=1.-.55*exp(-max(0.,min(dl-fl,dr-fr))*15.)*k*(1.-smoothstep(.75,1.,p)); float px=1.2/res.y;
  vec3 pap=vec3(.95,.935,.9)*(.86+.18*vn(q*160.)); vec4 R=dr<0.?Am(inv(r)):vec4(pap,1),Lc=dl<0.?Am(inv(l)):vec4(pap*(1.-.25*sat(dl/max(fl,1e-4))),1);
  if(p<=0.) return A(uv); c=mix(c,R,smoothstep(fr+px,fr,dr)); c.rgb*=1.-.4*exp(-max(0.,dl-fl)*30.)*k*step(dr,fr); return mix(c,Lc,smoothstep(fl+px,fl,dl)); }`),

  // --- Numérique -------------------------------------------------------------
  T('glitch', 'Glitch', 'Glitch', 'glitch', 0.7, `
vec4 transition(vec2 uv,float p){
  float k=bell(p); k*=sqrt(k); float st=floor(p*18.),row=floor((uv.y+h1(vec2(st,3.)))*8.),fine=floor(uv.y*46.),a=h1(vec2(row,st)),b=h1(vec2(fine,st+7.));
  float o=(h1(vec2(row,st+1.))-.5)*.5*k*step(1.-.6*k,a)+(b-.5)*.12*k*step(1.-.35*k,b),s=(.006+.03*a)*k; vec2 u=vec2(uv.x+o,uv.y+(h1(vec2(st,4.))-.5)*.05*k*step(.7,a));
  bool to=p>.25+.5*h1(vec2(row,11.)); vec4 r=to?Bm(u+vec2(s,0)):Am(u+vec2(s,0)),g=to?Bm(u):Am(u),d=to?Bm(u-vec2(s,0)):Am(u-vec2(s,0)); vec4 c=vec4(r.r,g.g,d.b,max(g.a,max(r.a,d.a)));
  vec2 bl=floor(uv*vec2(14.*ratio,20.)); float z=step(1.-.1*k,h1(bl+st*13.)); c.rgb=mix(c.rgb,c.a*(1.-c.brg/max(c.a,.001)),z); c.rgb*=1.-.18*k*step(.5,fract(uv.y*120.)); return c; }`),
  T('pixel', 'Pixellisation', 'Pixelate', 'glitch', 0.8, `
vec4 transition(vec2 uv,float p){
  float k=1.-abs(2.*p-1.),l=floor(k*7.5); bool to=p>.5; if(l<1.) return to?B(uv):A(uv); float s=.0022*exp2(l*.86); vec2 g=vec2(s/ratio,s),c=(floor((uv-.5)/g)+.5)*g+.5; vec4 r=vec4(0);
  for(int y=0;y<3;y++) for(int x=0;x<3;x++){ vec2 u=clamp(c+(vec2(x,y)-1.)*g*.3,.001,.999); r+=mix(A(u),B(u),smoothstep(.42,.58,p)); } return r/9.; }`),
  T('blocks', 'Blocs compressés', 'Codec blocks', 'glitch', 0.9, `
vec4 transition(vec2 uv,float p){
  vec2 g=vec2(floor(16.*ratio+.5),16.),i=floor(uv*g),I=floor(uv*g/4.); float th=.17+.6*(h1(i)*.55+h1(I+5.)*.45),d=(p-th)/.16,k=smoothstep(0.,1.,sat(d+1.))*(1.-sat(d)); vec2 mv=(vec2(h1(I+2.),h1(I+9.))-.5)*.22*k;
  vec2 u=uv+mv; vec4 a=Am(u),b=Bm(uv),m=mix(Am((i+.5)/g+mv),Bm((i+.5)/g),.5); vec4 c=d<0.?mix(a,m,k*.55):mix(b,m,k*.85); return c; }`),
  T('tvoff', 'Extinction cathodique', 'CRT power off', 'glitch', 0.8, `
vec4 transition(vec2 uv,float p){
  float k=1.-abs(2.*p-1.),y=smoothstep(.25,.8,k),x=smoothstep(.8,.99,k); vec2 s=vec2(mix(1.,.004,x),mix(1.,.0045,y)),u=.5+(uv-.5)/s; vec4 c=p<.5?A(u):B(u); float al=max(A(uv).a,B(uv).a);
  vec2 q=abs(uv-.5); float g=exp(-q.y/(s.y*.5+.004)*1.4)*smoothstep(s.x*.5+.03,s.x*.5-.01,q.x); c.rgb=mix(c.rgb,vec3(c.a),y*.75); return max(c,vec4(vec3(.8,.92,1.)*g*y*.8,1.)*al*smoothstep(0.,.02,y)+c*step(y,0.)); }`),
  T('rgb', 'Décalage RVB', 'RGB split', 'glitch', 0.7, `
vec4 transition(vec2 uv,float p){
  float k=bell(p); k*=k; vec2 o=vec2(.055,.012)*k; vec4 r=mix(Am(uv+o),Bm(uv+o),smoothstep(.2,.6,p)),g=mix(Am(uv),Bm(uv),smoothstep(.3,.7,p)),b=mix(Am(uv-o),Bm(uv-o),smoothstep(.4,.8,p)); return vec4(r.r,g.g,b.b,max(g.a,max(r.a,b.a))); }`),

  // --- Relief ----------------------------------------------------------------
  T('cube', 'Cube', 'Cube', '3d', 0.9, RAY + `
vec4 transition(vec2 uv,float p){
  vec2 q=enter(uv); float h=S2.x*.5,e=io3(p),a=e*PI*.5,D=1.5*max(S2.x,S2.y); vec3 ro=turn(vec3(0,0,-D-h-.32*S2.x*bell(e)),a),rd=turn(vec3(q,D),a);
  float ta=(-h-ro.z)/rd.z,tb=(h-ro.x)/(abs(rd.x)<1e-6?-1e-6:rd.x); vec3 a3=ro+rd*ta,b3=ro+rd*tb; vec2 ua=vec2(a3.x/S2.x,a3.y/S2.y)+.5,ub=vec2(b3.z/S2.x,b3.y/S2.y)+.5;
  float ca=cov(ua)*step(0.,rd.z)*step(0.,ta)*step(p,.99999),cb=cov(ub)*step(rd.x,0.)*step(0.,tb)*step(.00001,p); vec4 A1=A(clamp(leave(ua),0.,1.)),B1=B(clamp(leave(ub),0.,1.));
  A1.rgb*=mix(1.,.3,sin(a)); B1.rgb*=mix(1.,.3,cos(a)); return A1*ca+B1*cb*(1.-ca); }`, [dir]),
  T('flip', 'Retournement', 'Flip', '3d', 0.9, RAY + `
vec4 transition(vec2 uv,float p){
  vec2 q=enter(uv); float e=io3(p),a=e*PI,D=1.6*max(S2.x,S2.y); vec3 ro=turn(vec3(0,0,-D-.5*S2.x*bell(e)),a),rd=turn(vec3(q,D),a); float t=-ro.z/(abs(rd.z)<1e-6?1e-6:rd.z); vec3 h=ro+rd*t; vec2 u=vec2(h.x/S2.x,h.y/S2.y)+.5;
  float c=cov(u)*step(0.,t); bool fr=e<.5; if(!fr) u.x=1.-u.x; u=clamp(leave(u),0.,1.); vec4 r=fr?A(u):B(u); r.rgb*=mix(.4,1.,abs(cos(a))); return r*c; }`, [dir]),
  T('door', 'Porte battante', 'Swing open', '3d', 1, RAY + `
vec4 transition(vec2 uv,float p){
  vec2 q=enter(uv); float h=S2.x*.5,e=io3(p),a=-e*PI*.5,D=1.7*max(S2.x,S2.y); vec3 ro=turn(vec3(h,0,-D),a),rd=turn(vec3(q,D),a); float t=-ro.z/(abs(rd.z)<1e-6?1e-6:rd.z); vec3 P=ro+rd*t; vec2 u=vec2(P.x/S2.x,P.y/S2.y+.5);
  float c=cov(u)*step(0.,t)*step(p,.99999); vec4 b=B(.5+(uv-.5)/mix(1.2,1.,e)); b.rgb*=mix(.3,1.,e); vec4 A1=A(clamp(leave(u),0.,1.)); A1.rgb*=mix(1.,.45,sin(e*PI*.5)); return mix(b,A1,c); }`, [dir]),
  // Page enroulée sur un cylindre ; le verso laisse deviner l'image.
  T('page', 'Page tournée', 'Page turn', '3d', 1.1, `
float out2(vec2 u){ vec2 d=max(-u,u-1.)*vec2(ratio,1.); return length(max(d,0.)); }
vec4 transition(vec2 uv,float p){
  vec2 q=asp(uv),n=normalize(vec2(-1.,.42)); float r=.15,e=mix(p,p*p*(3.-2.*p),.7),E=abs(n.x)*ratio*.5+abs(n.y)*.5,m=mix(-E,E+r+.02,e),s=dot(q,n),d=m-s,sh=smoothstep(0.,.05,p)*(1.-smoothstep(.85,1.,p));
  float ang=d>0.?asin(min(d/r,1.)):0.,arcB=d>0.?(PI-ang)*r:PI*r-d; vec2 ub=inv(q+n*(m-arcB-s)); float ob=out2(ub); bool back=d<r&&ob<=0.;
  vec4 c; if(d>=r){ c=B(uv); c.rgb*=1.-.55*exp(-(d-r)*9.)*sh; } else { vec2 u=inv(q+n*(m-ang*r-s)); if(d<=0.) u=uv; bool in1=d<=0.||out2(u)<=0.; c=in1?A(u):B(uv); if(in1&&d>0.) c.rgb*=1.-.5*pow(sin(ang),3.); if(!in1) c.rgb*=1.-.5*sh; c.rgb*=1.-.45*exp(-ob*12.)*sh; }
  if(back){ vec4 a=A(ub); float l=d>0.?.62+.42*pow(1.-sin(ang),.6):1.04-.2*exp(d*8.); vec3 pap=mix(vec3(.93,.915,.88),a.rgb/max(a.a,.001),.16)*l; c=mix(c,vec4(min(pap,1.),1.)*max(a.a,.0),smoothstep(0.,.003,min(min(ub.x,1.-ub.x)*ratio,min(ub.y,1.-ub.y)))); }
  return c; }`),
]
