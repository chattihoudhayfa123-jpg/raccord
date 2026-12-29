/**
 * Effets d'image. `amount` dose toujours de façon continue : à 0 l'image est intacte.
 * Les tailles sont relatives au cadre et le hasard ne dépend que de `time` : l'aperçu réduit et l'export donnent la même image.
 */
import type { Effect, Param } from './types.ts'

export const EFFECT_CATS = [
  { id: 'flou', fr: 'Flou et netteté', en: 'Blur and focus' },
  { id: 'lumiere', fr: 'Lumière', en: 'Light' },
  { id: 'pellicule', fr: 'Pellicule', en: 'Film' },
  { id: 'video', fr: 'Vidéo et capteurs', en: 'Video and sensors' },
  { id: 'style', fr: 'Dessin et style', en: 'Drawing and style' },
  { id: 'mouvement', fr: 'Mouvement', en: 'Motion' },
  { id: 'deformation', fr: 'Déformation', en: 'Distortion' },
  { id: 'atmosphere', fr: 'Atmosphère', en: 'Atmosphere' },
  { id: 'cadre', fr: 'Cadre et sujet', en: 'Frame and subject' },
]

/** Outils communs aux effets et aux transitions. Le hachage évite `sin`, qui varie d'une carte graphique à l'autre. */
export const GLSL = `
float sat(float x){ return clamp(x,0.,1.); }
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h2(vec2 p){ return vec2(h1(p),h1(p+71.7)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
/* Écrit sans boucle : la compilation est bien plus courte sous Windows. */
float fbm(vec2 p){ const mat2 m=mat2(1.6,1.2,-1.2,1.6); vec2 b=m*p+3.1,c=m*b+3.1,d=m*c+3.1; return (vn(p)*8.+vn(b)*4.+vn(c)*2.+vn(d))/15.; }
float ign(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }
vec2 mir(vec2 u){ return 1.-abs(1.-mod(u,2.)); }
vec2 asp(vec2 u){ return (u-.5)*vec2(ratio,1.); }
vec2 inv(vec2 q){ return q/vec2(ratio,1.)+.5; }
float corner(){ return length(vec2(ratio,1.))*.5; }
`
const LIB = GLSL + `
vec4 Sm(vec2 u){ return S(mir(u)); }
vec3 un(vec4 c){ return c.a>0.?c.rgb/c.a:vec3(0); }
vec4 pre(vec3 c,float a){ return vec4(clamp(c,0.,1.)*a,a); }
/* Numéro d'image à la cadence f. */
float fr(float f){ return floor(time*f+.01); }
/* Petit côté du cadre, en hauteurs d'image : garde les mêmes proportions en vertical. */
float mn(){ return min(ratio,1.); }
vec2 disk(int i,float n,float f){ float a=float(i)*2.39996+f; return sqrt((float(i)+.5)/n)*vec2(cos(a),sin(a)); }
/* Ajoute de la lumière ; hors du sujet, elle apporte son propre alpha. */
vec4 light(vec4 s,vec3 g){ g=1.-exp(-max(g,0.)); return vec4(1.-(1.-s.rgb)*(1.-g),s.a+(1.-s.a)*max(g.r,max(g.g,g.b))); }
/* Même chose, limitée à la surface du clip. */
vec4 lit(vec4 s,vec3 g){ return vec4(s.a-(s.a-s.rgb)*exp(-max(g,0.)),s.a); }
/* Finesse utile d'un motif de n lignes : il s'efface avant de moirer sur un petit aperçu. */
float fine(float n){ return smoothstep(1.7,3.2,res.y/n); }
`
const range = (id: string, fr: string, en: string, min: number, max: number, def: number, step = 1): Param => ({ id, fr, en, type: 'range', min, max, step, def })
const color = (def: string, id = 'tint', fr = 'Couleur', en = 'Color'): Param => ({ id, fr, en, type: 'color', def })
const select = (id: string, fr: string, en: string, def: number, options: [number, string, string][]): Param => ({ id, fr, en, type: 'select', def, options: options.map(([v, f, e]) => ({ v, fr: f, en: e })) })
const size = (def: number, min = 1, max = 100) => range('size', 'Taille', 'Size', min, max, def)
const speed = (def: number, max = 100) => range('speed', 'Vitesse', 'Speed', 0, max, def)
/** Centre en pourcentage du cadre, compté depuis le coin en haut à gauche. */
const centre = (x = 50, y = 50) => [range('cx', 'Centre horizontal', 'Center X', 0, 100, x), range('cy', 'Centre vertical', 'Center Y', 0, 100, y)]
const C = 'vec2 at(){ return vec2(cx,100.-cy)*.01; }\n'

const E = (id: string, fr: string, en: string, cat: string, glsl: string, params?: Param[], extra?: Partial<Effect>): Effect =>
  ({ id, fr, en, cat, glsl: LIB + (params?.some(p => p.id === 'cx') ? C : '') + glsl, ...(params ? { params } : {}), ...extra })
const n = (v: number | string) => Number(v)

// --- Morceaux partagés -------------------------------------------------------
/** Flou d'objectif à rayon variable (en hauteurs d'image). `B` est déjà adouci, ce qui efface le grain des échantillons. */
const LENS = `
vec4 lens(vec2 uv,float r){ if(r<.0006) return S(uv); float f=ign()*1.6,m=smoothstep(.004,.018,r); vec4 s=vec4(0); for(int i=0;i<16;i++){ vec2 u=uv+disk(i,16.,f)*r/vec2(ratio,1.); s+=m<1.?mix(S(u),B(u),m):B(u); } return s/16.; }
`
/** Accidents de pellicule, tirés au hasard à 24 images par seconde. Coordonnées en hauteurs d'image. */
const FILM = `
float grainf(vec2 q,float s){ vec2 p=q*1080./s+h2(vec2(fr(24.),3.))*311.; return vn(p)*.6+vn(rot2(.6)*p*.53)*.4-.5; }
vec3 grained(vec3 c,vec2 q,float s,float a){ float l=luma(c); return c+grainf(q,s)*a*(.35+.65*smoothstep(0.,.25,l)*(1.-smoothstep(.55,1.,l)*.75)); }
float dustf(vec2 q,float d){
  float t=fr(12.),o=0.; vec2 g=q*4.+h2(vec2(t,6.))*4.,c=floor(g); /* chaque grain tient dans sa case */
  if(h1(c+t*7.3)<d){ vec2 p=g-c-.2-.6*h2(c+t*3.1); float z=h1(c+t),a=atan(p.y,p.x);
    if(z<.72){ float R=mix(.012,.05,z*z*1.6)*(.7+.6*vn(vec2(a*1.6+9.,z*90.))); o=max(o,smoothstep(R,R*.55,length(p))); }
    else { p=rot2(z*90.)*p; float w=p.y-.09*sin(p.x*9.+z*50.)-.05*sin(p.x*23.); o=max(o,smoothstep(.012,.004,abs(w))*smoothstep(.17,.13,abs(p.x))*.9); } }
  return o; }
float scratchf(vec2 q,float d){
  float o=0.; for(int k=0;k<5;k++){ float f=float(k),t=floor(time*(.7+f*.31)+.01+f*.37),r=h1(vec2(t,f*7.1)); if(r>d) continue; float x=(h1(vec2(t,f+20.))-.5)*ratio+(h1(vec2(fr(24.),f))-.5)*.004+.004*sin(q.y*3.+t);
    o=max(o,smoothstep(.0026,.0006,abs(q.x-x))*smoothstep(.25,.6,vn(vec2(q.y*3.+fr(24.)*1.7,f*9.)))*(.45+.55*h1(vec2(fr(24.),f+3.)))); }
  return o; }
float flick(){ return (h1(vec2(fr(24.),9.))-.5)*.6+(vn(vec2(time*3.,4.))-.5); }
`
/** Zones claires seulement. L'image est déjà adoucie, donc les petites lumières y sont affaiblies : le seuil commence bas. `spot` ne garde que les vrais points brillants. */
const HI = 'vec3 spot(vec2 u){ vec3 c=B(u).rgb; return c*smoothstep(.78,.96,luma(c)*.6+max(c.r,max(c.g,c.b))*.4); }\nvec3 hi(vec2 u,float t){ vec3 c=B(u).rgb; return c*smoothstep(t*.4,t*1.25,luma(c)*.7+max(c.r,max(c.g,c.b))*.3); }\n'

export const EFFECTS: Effect[] = [
  // --- Flou et netteté -------------------------------------------------------
  E('blur', 'Flou', 'Blur', 'flou', 'vec4 effect(vec2 uv){ return mix(S(uv),B(uv),smoothstep(0.,.03,amount)); }', undefined, { blur: a => a * 5 }),
  E('blurzoom', 'Flou radial', 'Radial blur', 'flou', `
vec4 effect(vec2 uv){ float j=ign(); vec4 s=vec4(0); for(int i=0;i<28;i++) s+=S(uv+(at()-uv)*(float(i)+j)/28.*amount*.4); return s/28.; }`, centre()),
  E('blurdir', 'Flou directionnel', 'Directional blur', 'flou', `
vec4 effect(vec2 uv){ float j=ign(),a=radians(angle); vec2 d=vec2(cos(a)/ratio,sin(a))*amount*.16; vec4 s=vec4(0); for(int i=0;i<28;i++) s+=S(uv+d*((float(i)+j)/28.-.5)); return s/28.; }`, [range('angle', 'Angle', 'Angle', -90, 90, 0)]),
  E('blurspin', 'Flou tournant', 'Spin blur', 'flou', `
vec4 effect(vec2 uv){ float j=ign(); vec2 c=asp(at()),q=asp(uv)-c; vec4 s=vec4(0); for(int i=0;i<28;i++) s+=S(inv(rot2(((float(i)+j)/28.-.5)*amount*.5)*q+c)); return s/28.; }`, centre()),
  E('focus', 'Mise au point', 'Selective focus', 'flou', LENS + `
vec4 effect(vec2 uv){ vec2 q=(asp(uv)-asp(at()))/mn(); q.x*=1.15; float r=size*.006; return lens(uv,smoothstep(r*.75,r*1.9,length(q))*amount*.045); }`, [size(45, 5, 100), ...centre(50, 45)], { blur: a => a * 1.2 }),
  E('tiltshift', 'Maquette', 'Tilt-shift', 'flou', LENS + `
vec4 effect(vec2 uv){ float d=abs(1.-uv.y-pos*.01),h=size*.005; vec4 c=lens(uv,smoothstep(h*.7,h*.7+.42,d)*amount*.05); float l=luma(c.rgb); c.rgb=clamp(mix(vec3(l),c.rgb,1.+.35*amount),0.,c.a); return c; }`,
    [range('pos', 'Position', 'Position', 0, 100, 60), size(28, 5, 80)], { blur: a => a * 1.2 }),

  // --- Lumière ---------------------------------------------------------------
  E('glow', 'Lueur', 'Glow', 'lumiere', HI + `
vec4 effect(vec2 uv){ float f=ign()*1.6,R=.02+size*.0013,w=0.; vec3 g=vec3(0); for(int i=0;i<14;i++){ vec2 d=disk(i,14.,f); float k=exp(-2.2*dot(d,d)); g+=hi(uv+d*R/vec2(ratio,1.),seuil*.0085)*k; w+=k; } vec4 s=S(uv); return light(s,g/w*(2.-1.35*luma(s.rgb))*amount); }`,
    [range('seuil', 'Seuil', 'Threshold', 0, 100, 55), size(55)], { blur: (_, p) => 0.5 + n(p.size) * 0.02 }),
  // Lumière renvoyée par le dos du film : un liseré rouge orangé autour des hautes lumières.
  E('halation', 'Halation', 'Halation', 'lumiere', HI + `
vec4 effect(vec2 uv){ float f=ign()*1.6,R=.01+size*.0008,w=0.; vec3 g=vec3(0); for(int i=0;i<12;i++){ vec2 d=disk(i,12.,f); float k=exp(-1.6*dot(d,d)); g+=hi(uv+d*R/vec2(ratio,1.),.62)*k; w+=k; }
  vec4 s=S(uv); float l=max(0.,luma(g/w)-luma(s.rgb)*.95); return light(s,l*vec3(3.,.68,.15)*amount); }`, [size(40)], { blur: (_, p) => 0.85 + n(p.size) * 0.008 }),
  E('mist', 'Voile doux', 'Soft mist', 'lumiere', `
vec4 effect(vec2 uv){ vec4 s=S(uv),b=B(uv); vec3 c=mix(s.rgb,1.-(1.-s.rgb)*(1.-b.rgb*.55),amount); c=mix(c,b.rgb,.22*amount); return vec4(min(c,vec3(s.a)),s.a); }`, undefined, { blur: () => 2.6 }),
  E('streaks', 'Reflets anamorphiques', 'Anamorphic streaks', 'lumiere', HI + `
vec4 effect(vec2 uv){ float j=ign(); vec3 g=vec3(0); for(int i=0;i<18;i++){ float t=(float(i)+j)/18.,d=t*t*(.1+size*.006); g+=(spot(uv+vec2(d,0))+spot(uv-vec2(d,0)))*(1.-t)*(1.-t); } vec4 s=S(uv); return light(s,luma(g)*(.75-.55*luma(s.rgb))*tint*amount); }`, [size(60), color('#4f8dff')], { blur: () => 0.2 }),
  E('stars', 'Filtre étoile', 'Star filter', 'lumiere', HI + `
vec4 effect(vec2 uv){ float j=ign(); vec3 g=vec3(0); for(int k=0;k<4;k++){ float a=radians(angle)+float(k)*PI*.5; vec2 v=vec2(cos(a)/ratio,sin(a))*(.03+size*.0017); for(int i=0;i<9;i++){ float t=(float(i)+j)/9.; g+=spot(uv+v*t)*(1.-t)*(1.-t); } } vec4 s=S(uv); return light(s,g*(.42-.34*luma(s.rgb))*amount); }`, [size(50), range('angle', 'Angle', 'Angle', 0, 90, 45)], { blur: () => 0.16 }),
  E('rays', 'Rayons', 'Light rays', 'lumiere', HI + `
vec4 effect(vec2 uv){ vec2 c=at(),d=(c-uv)*(.35+size*.006); float j=ign(); vec3 g=vec3(0); for(int i=0;i<20;i++){ float t=(float(i)+j)/20.; g+=hi(uv+d*t,.55)*(1.-t*.75); } vec2 q=asp(uv)-asp(c); float a=atan(q.y,q.x);
  float r=.72+.56*vn(vec2(a*9.,time*.25)); return lit(S(uv),g/20.*r*vec3(1.35,1.12,.8)*2.*(1.-.45*luma(S(uv).rgb))*amount); }`, [size(70), ...centre(76, 40)], { blur: () => 1.15 }),
  E('leaks', 'Fuites de lumière', 'Light leaks', 'lumiere', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv); float t=time*.012*speed; float a=fbm(q*.75+vec2(t,-t*.5)),b=fbm(q*1.2+vec2(-t*.8,t*.4)+8.),e=max(abs(uv.x-.5),abs(uv.y-.5))*2.; float f=smoothstep(.45,.92,a*.75+b*.25+.36*e*e)*(.75+.5*vn(vec2(time*1.3,2.)));
  s.rgb*=mix(vec3(1),vec3(1.,.66,.4),sat(f)*amount); return lit(s,(f*mix(vec3(1.,.13,.03),vec3(1.,.5,.12),smoothstep(.35,.7,b))+f*f*f*vec3(.2,.2,.05))*1.05*amount); }`, [speed(35)]),
  // Disques de lumière flottants, sur trois plans.
  E('bokeh', 'Bokeh', 'Bokeh', 'lumiere', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv)/mn(); vec3 g=vec3(0);
  for(int l=0;l<3;l++){ float f=float(l),z=(2.6+f*1.5)*(1.7-size*.012); vec2 p=q*z+vec2(time*.05*(1.+f),time*.09*(1.+f*.6))+f*17.; vec2 i=floor(p-.5);
    for(int k=0;k<4;k++){ vec2 c=i+vec2(k%2,k/2),r=h2(c+f*31.); if(r.x>.62) continue; float R=.14+.24*r.y,d=length(p-c-.5-(fract(r*vec2(17.3,31.7))-.5)*.24),px=z/res.y*1.5+.03; float o=smoothstep(R+px,R-px,d)*(.55+.45*smoothstep(R*.6,R,d)),w=.5+.5*sin(time*(.6+r.y)+r.x*40.); g+=o*w*mix(tint,vec3(1.,.95,.88),r.y*.55)*(.5-.09*f); } }
  return lit(s,g*1.25*amount); }`, [size(50), color('#ffb45e')]),
  E('strobe', 'Stroboscope', 'Strobe', 'lumiere', `
vec4 effect(vec2 uv){ vec4 s=S(uv); float t=fract(time*freq+.001); return mode2<.5?lit(s,vec3(1.,.98,.94)*exp(-t*7.)*3.2*amount):vec4(s.rgb*(1.-amount*step(.5,t)),s.a); }`,
    [range('freq', 'Éclats par seconde', 'Flashes per second', 0.5, 12, 3, 0.5), select('mode2', 'Type', 'Type', 0, [[0, 'Éclair blanc', 'White flash'], [1, 'Coupure au noir', 'Black cut']])]),

  // --- Pellicule -------------------------------------------------------------
  E('grain', 'Grain argentique', 'Film grain', 'pellicule', FILM + `
vec4 effect(vec2 uv){ vec4 s=S(uv); return pre(grained(un(s),asp(uv),1.+size*.03,.36*amount),s.a); }`, [size(25, 0)]),
  E('dust', 'Poussières', 'Dust', 'pellicule', FILM + `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv); float d=dens*.004,k=dustf(q,d),w=dustf(q+37.,d*.6); return pre(mix(mix(un(s),vec3(.05,.04,.035),k*amount),vec3(.96,.94,.88),w*amount),s.a); }`, [range('dens', 'Quantité', 'Density', 5, 100, 40)]),
  E('scratches', 'Rayures', 'Scratches', 'pellicule', FILM + `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv); float d=dens*.01; return pre(mix(un(s)*(1.-.6*scratchf(q+vec2(.31,0),d*.6)*amount),vec3(.93,.96,.86),scratchf(q,d)*amount*.9),s.a); }`, [range('dens', 'Quantité', 'Density', 5, 100, 55)]),
  E('weave', 'Tremblement de fenêtre', 'Gate weave', 'pellicule', `
vec4 effect(vec2 uv){ vec2 j=(h2(vec2(fr(24.),1.))-.5)*.5+vec2(vn(vec2(time*1.7,1.)),vn(vec2(time*2.1,7.)))-.5; float a=(vn(vec2(time*1.3,4.))-.5)*.012*amount; vec2 q=rot2(a)*asp(uv)*(1.-.03*amount); return Sm(inv(q+j*vec2(.012,.02)*amount)); }`),
  // De temps en temps, la bande décroche et la barre d'image traverse l'écran.
  E('gatejump', 'Saut de fenêtre', 'Gate jump', 'pellicule', `
vec4 effect(vec2 uv){ float f=.25+freq*.02,c=floor(time*f),t=(time*f-c)/f,on=step(h1(vec2(c,5.)),.85),w=h1(vec2(c,2.))*.35+.05,x=(t-w)/.34; float e=x>0.&&x<1.?on:0.; x=sat(x); float y=e*(x<.4?-.42*smoothstep(0.,.4,x)*(1.+.12*sin(x*60.)):-.42+1.49*smoothstep(.4,1.,x));
  y=e>0.?mix(0.,y,amount):0.; if(x>=.4&&e>0.) y=amount<1.?-.42*amount*(1.-smoothstep(.4,1.,x)):y; float Y=uv.y-y; const float L=1.07; vec4 k=S(uv); if(e<=0.) return k; Y=mod(Y,L); return Y>1.?vec4(.02,.016,.012,1.)*k.a:S(vec2(uv.x,Y)); }`, [range('freq', 'Fréquence', 'Frequency', 0, 100, 45)]),
  E('vignette', 'Vignettage', 'Vignette', 'pellicule', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=(uv-.5)*2.*mix(vec2(1),vec2(ratio,1.)/max(ratio,1.),.35); float r=length(q),a=mix(1.05,.15,size*.01),v=smoothstep(a,a+1.15,r); return vec4(mix(s.rgb,tint*s.a,v*amount),s.a); }`, [size(50), color('#000000')]),
  E('oldfilm', 'Vieille pellicule', 'Old film', 'pellicule', FILM + `
vec4 effect(vec2 uv){ vec2 j=(h2(vec2(fr(18.),1.))-.5)*vec2(.004,.011)+vec2(0,.006*sin(time*2.3)); vec2 q=asp(uv),u=inv(q*(1.-.03*amount)+j*amount); vec4 s=Sm(u); vec3 c=un(s),o=c; float l=dot(c,vec3(.32,.55,.13)); l=smoothstep(.02,.95,l); l=mix(l,pow(l,.85),.5);
  vec3 bw=ton<.5?vec3(l):ton<1.5?mix(vec3(.09,.05,.025),vec3(1.,.93,.78),l)*mix(vec3(1.,.88,.7),vec3(1),l):mix(vec3(l),c,.62)*vec3(1.08,.97,.76)+vec3(.05,.03,0.); bw*=1.+.2*flick(); bw=grained(bw,q,1.8,.42);
  bw=mix(bw,vec3(.93,.92,.86),scratchf(q,.6)*.8); bw=mix(bw,vec3(.04),dustf(q,.12)); bw=mix(bw,vec3(.95),dustf(q+37.,.04)); vec2 e=abs(uv-.5)*2.; float v=smoothstep(.55,1.5,length(e)); bw*=1.-.8*v; return pre(mix(o,bw,amount),s.a); }`,
    [select('ton', 'Rendu', 'Look', 1, [[0, 'Noir et blanc', 'Black and white'], [1, 'Sépia', 'Sepia'], [2, 'Couleur passée', 'Faded color']])]),
  // Film de famille : fenêtre arrondie, couleurs chaudes, mise au point un peu molle.
  E('film8', 'Petit format', 'Home movie', 'pellicule', FILM + `
vec4 effect(vec2 uv){ vec2 j=(h2(vec2(fr(18.),1.))-.5)*vec2(.006,.012); vec2 q=asp(uv),u=inv(q*(1.-.02*amount)+j*amount); vec4 s=Sm(u),b=B(mir(u)); vec3 o=un(s),c=mix(o,un(b),.7); float l=luma(c); c=mix(vec3(l),c,1.05); c=pow(max(c,0.),vec3(.92,.97,1.08)); c=c*vec3(1.03,.975,.86)+vec3(.04,.024,.02); c=mix(c,smoothstep(0.,1.,c),.35);
  float t=vn(vec2(time*1.1,3.)); c+=vec3(.95,.32,.07)*smoothstep(.3,-.05,uv.x+.18*fbm(vec2(uv.y*2.,time*.9)))*smoothstep(.35,.8,t)*.9; c*=1.+.14*flick(); c=grained(c,q,2.3,.32); c=mix(c,vec3(.05),dustf(q,.05)); c=mix(c,vec3(.95),scratchf(q,.3)*.6);
  vec2 g=abs(q)-vec2(ratio,1.)*.5+.022*mn()+.07*mn(); float d=length(max(g,0.))+min(max(g.x,g.y),0.)-.07*mn(),m=smoothstep(.006,-.004,d+(vn(q*70.)-.5)*.004); c*=1.-.35*smoothstep(-.3,0.,d); return pre(mix(o,mix(vec3(.012,.01,.008),c,m),amount),s.a); }`, undefined, { blur: () => 0.14 }),

  // --- Vidéo et capteurs -----------------------------------------------------
  E('vhs', 'Cassette VHS', 'VHS tape', 'video', `
vec3 yiq(vec3 c){ return vec3(dot(c,vec3(.299,.587,.114)),dot(c,vec3(.596,-.274,-.322)),dot(c,vec3(.211,-.523,.312))); }
vec4 effect(vec2 uv){
  float f=fr(30.),ln=floor(uv.y*240.),a=amount; float tr=fract(time*.07+.2),band=exp(-pow((uv.y-tr*1.3+.15)*16.,2.)); float o=(vn(vec2(ln*.35,f*3.))-.5)*.0032+(h1(vec2(ln,f))-.5)*.0016+band*(vn(vec2(ln*.6,f))-.35)*.045+.05*smoothstep(.035,0.,uv.y)*(.6+vn(vec2(f,ln*.3)));
  vec2 u=vec2(uv.x+o*a,uv.y); vec4 s=S(uv); vec3 y=vec3(0); vec2 iq=vec2(0); float w=0.;
  for(int i=0;i<12;i++){ float t=float(i)/11.,g=exp(-t*2.2); iq+=yiq(Sm(u-vec2((t*.028-.003)*a/ratio*1.6,0.)).rgb).yz*g; w+=g; } iq/=w;
  float px=.0017*a/ratio*1.78,l0=yiq(Sm(u).rgb).x,l1=yiq(Sm(u-vec2(px,0)).rgb).x,l2=yiq(Sm(u+vec2(px,0)).rgb).x,l3=yiq(Sm(u-vec2(px*3.,0)).rgb).x,L=mix(l0,(l0+l1+l2)/3.+(l1-l3)*.22,a); y=vec3(L,mix(yiq(Sm(u).rgb).yz,iq*1.12,a));
  vec3 c=vec3(y.x+.956*y.y+.621*y.z,y.x-.272*y.y-.647*y.z,y.x-1.106*y.y+1.703*y.z); c=mix(c,c*.86+vec3(.055,.045,.07),a);
  c+=(vn(vec2(uv.x*ratio*190.,ln+f*31.))-.5)*.13*a; float dx=uv.x*(14.+20.*h1(vec2(ln,f+5.)))+h1(vec2(ln,f))*9.,dash=step(.9984-.035*band,h1(vec2(floor(dx),ln+f*17.))); c+=dash*(1.-fract(dx))*(.35+.65*h1(vec2(ln,f+2.)))*a*.7; c+=band*.1*a; c*=1.-.1*a*mix(.5,step(.5,fract(uv.y*240.)),fine(480.)); return vec4(clamp(c,0.,1.)*s.a,s.a)+vec4(0); }`),
  E('crt', 'Écran cathodique', 'CRT screen', 'video', `
vec4 effect(vec2 uv){ vec2 q=(uv-.5)*2.; q*=1.+vec2(.045,.055)*q.yx*q.yx*curve*.02*amount; vec2 u=q*.5+.5; vec4 k=S(uv); vec2 e=abs(q); float n1=270.,ed=smoothstep(1.012,1.,max(e.x,e.y));
  vec2 o=vec2(.0011,0)*amount*1.78/ratio; vec4 a=Sm(u+o),b=Sm(u),d=Sm(u-o); vec3 c=vec3(a.r,b.g,d.b); float y=u.y*n1,sl=.5+.5*cos(y*6.2832),l=luma(c),m=fine(n1); c*=mix(1.,mix(1.,mix(.735,mix(.35,1.12,sl),m),.75*(1.-.4*l)),amount);
  float tx=fract(u.x*n1*ratio*.75)*3.; vec3 mk=vec3(step(tx,1.),step(1.,tx)*step(tx,2.),step(2.,tx)); c*=mix(vec3(1),mix(vec3(.96),.72+.72*mk,fine(n1*2.4)),.8*amount); c=mix(c,c*1.14+B(u).rgb*.24,amount); c*=1.-.4*amount*smoothstep(.55,1.5,length(q)); c*=1.+.03*amount*sin(u.y*9.-time*7.);
  return vec4(clamp(c,0.,b.a)*ed,mix(k.a,b.a,step(.0001,amount))); }`, [range('curve', 'Courbure', 'Curvature', 0, 100, 50)], { blur: () => 1.15 }),
  E('glitch', 'Glitch', 'Glitch', 'video', `
vec4 effect(vec2 uv){ float f=fr(15.),b=floor(time*(.6+speed*.05)),on=step(h1(vec2(b,3.)),.72)*step(h1(vec2(f,8.)),.8),k=amount*mix(.12,1.,on),row=floor((uv.y+h1(vec2(f,3.)))*7.),fn=floor(uv.y*54.),a=h1(vec2(row,f)),c=h1(vec2(fn,f+7.));
  float o=(h1(vec2(row,f+1.))-.5)*.3*k*step(.62,a)+(c-.5)*.07*k*step(.8,h1(vec2(fn,f+4.))),s=(.004+.018*a*on)*k; vec2 u=vec2(uv.x+o,uv.y); vec4 r=Sm(u+vec2(s,0)),g=Sm(u),d=Sm(u-vec2(s,0)); vec4 v=vec4(r.r,g.g,d.b,g.a);
  vec2 i=floor(uv*vec2(10.*ratio,16.)); float z=step(1.-.045*k*on,h1(i+f*13.)); v.rgb=mix(v.rgb,Sm(u+h2(i)-.5).gbr,z*step(.001,k)); v.rgb*=1.-.12*k*mix(.5,step(.5,fract(uv.y*150.)),fine(300.)); return vec4(min(v.rgb,v.a),v.a); }`, [speed(50)]),
  E('chroma', 'Aberration chromatique', 'Chromatic aberration', 'video', `
vec4 effect(vec2 uv){ vec2 q=uv-.5,d=q*dot(q,q)*.22*amount+q*.01*amount; vec3 c=vec3(0),w=vec3(0); float a=0.,j=ign(); for(int i=0;i<12;i++){ float t=(float(i)+j)/12.; vec3 k=vec3(smoothstep(.65,0.,t),1.-abs(2.*t-1.),smoothstep(.35,1.,t)); vec4 s=Sm(uv+d*(1.-2.*t)); c+=s.rgb*k; w+=k; a+=s.a; } c/=w; a/=12.; return vec4(c,max(a,max(c.r,max(c.g,c.b)))); }`),
  E('night', 'Vision nocturne', 'Night vision', 'video', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec3 o=un(s); vec2 q=asp(uv)/mn(); float l=luma(o),b=luma(un(B(uv))); l=1.-exp(-(l*1.3+b*.6)*1.2); l+=(vn(asp(uv)*430.+h2(vec2(fr(24.),1.))*99.)-.5)*.3; l*=1.-.1*mix(.5,step(.5,fract(uv.y*240.)),fine(480.)); vec3 c=mix(vec3(.01,.05,.02),tint,sat(l))+pow(sat(l),5.)*.35; c*=1.-smoothstep(.42,.86,length(q))*.92; return pre(mix(o,c,amount),s.a); }`, [color('#6dff7a')], { blur: () => 1.15 }),
  E('thermal', 'Caméra thermique', 'Thermal camera', 'video', `
vec3 heat(float t){ return clamp(vec3(1.9*t-.35+.35*smoothstep(.12,.3,t)*(1.-t),pow(sat(t*1.55-.62),1.25)+.02,.62*sin(min(t*4.6,PI))+pow(sat(t*3.4-2.45),2.)),0.,1.); }
vec4 effect(vec2 uv){ vec4 s=S(uv); vec3 b=un(B(uv)); float l=sat(luma(b)*.72+(b.r-b.b)*.42+.04); l+=(h1(floor(asp(uv)*320.)+fr(12.)*3.)-.5)*.03; return pre(mix(un(s),heat(sat(l)),amount),s.a); }`, undefined, { blur: () => 0.45 }),

  // --- Dessin et style -------------------------------------------------------
  E('mosaic', 'Mosaïque', 'Mosaic', 'style', `
vec4 effect(vec2 uv){ float z=(.004+size*.0012)*amount; if(z<.0012) return S(uv); vec2 g=z/vec2(ratio,1.),c=(floor((uv-.5)/g)+.5)*g+.5; vec4 s=vec4(0); for(int i=0;i<16;i++) s+=S(clamp(c+(vec2(i%4,i/4)-1.5)*.25*g,.001,.999)); return s/16.; }`, [size(30)]),
  // Trame d'imprimerie : trois encres, chacune sous son angle.
  E('halftone', 'Demi-teinte', 'Halftone', 'style', `
float dotk(vec2 q,float z,float a,vec3 m,float lum){ vec2 p=rot2(a)*q/z,c=floor(p)+.5; vec3 s=un(B(inv(rot2(-a)*c*z))); float v=1.-(lum>.5?luma(s):dot(s,m)); v=sat(v); float w=v*v,r; w*=w; r=sqrt(v)*mix(.56,.73,w*w); float px=1.2/res.y/z; return mix(smoothstep(r+px,r-px,length(p-c))*smoothstep(0.,.05,v),v,smoothstep(.1,.45,px)); }
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv); float z=.004+size*.00034; vec3 p=vec3(.975,.96,.925),c; if(encre<.5) c=p*(1.-vec3(dotk(q,z,.26,vec3(1,0,0),0.),dotk(q,z,1.31,vec3(0,1,0),0.),dotk(q,z,0.,vec3(0,0,1),0.))*vec3(.93,.9,.88)); else c=mix(p,vec3(.07,.065,.075),dotk(q,z,.785,vec3(0),1.)); return pre(mix(un(s),c,amount),s.a); }`,
    [size(25), select('encre', 'Encres', 'Inks', 0, [[0, 'Couleur', 'Color'], [1, 'Noir', 'Black']])], { blur: (_, p) => 0.1 + n(p.size) * 0.012 }),
  E('posterize', 'Postérisation', 'Posterize', 'style', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec3 o=un(s),c=un(B(uv)); float l=max(luma(c),.001),q=l*niv,f=fract(q),w=clamp(fwidth(q),.02,.5),y=(floor(q)+smoothstep(.5-w,.5+w,f))/niv; vec3 k=c*(y/l); k=mix(vec3(luma(k)),k,1.25); return pre(mix(o,k,amount),s.a); }`, [range('niv', 'Niveaux', 'Levels', 2, 10, 5)], { blur: () => 0.13 }),
  E('edges', 'Contours lumineux', 'Glowing edges', 'style', `
float L(vec2 u){ return luma(B(u).rgb); }
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 d=vec2(1./ratio,1.)*(.0009+size*.00003); float a=L(uv-d),b=L(uv+vec2(d.x,-d.y)),c=L(uv+vec2(-d.x,d.y)),e=L(uv+d),t=L(uv+vec2(0,d.y)),v=L(uv-vec2(0,d.y)),l=L(uv-vec2(d.x,0)),r=L(uv+vec2(d.x,0));
  float g=length(vec2(b+2.*r+e-a-2.*l-c,c+2.*t+e-a-2.*v-b)); g=smoothstep(.05,.75,g); vec3 k=un(s)*.1+tint*g*1.25+g*g*g*.6; return pre(mix(un(s),k,amount),s.a); }`, [color('#ff9a4d'), size(35)], { blur: () => 0.1 }),
  // Division par le flou : seuls les détails restent, comme un crayon sur du papier. Les ombres sont hachurées.
  E('sketch', 'Dessin au crayon', 'Pencil sketch', 'style', `
float ha(vec2 q,float a,float w){ vec2 p=rot2(a)*q*95.; float n0=vn(p*vec2(.35,2.2)); return smoothstep(w,w-.45,abs(fract(p.y+n0*.35)-.5)*2.+n0*.35); }
vec4 effect(vec2 uv){ vec4 s=S(uv); vec3 o=un(s),b=un(B(uv)); vec2 q=asp(uv); float l=luma(o),y=luma(b),g=pow(sat((l+.012)/(y+.012)),2.6); float t=vn(q*330.)*.6+vn(q*760.)*.4; float ink=1.-g; ink=max(ink,ha(q,.75,sat(1.02-y*2.1))*.55); ink=max(ink,ha(q,-.6,sat(.72-y*2.6))*.6); ink=sat(ink*(.62+.75*t)+(1.-smoothstep(0.,.5,y))*.2);
  vec3 p=vec3(.965,.95,.915)-.05*(t-.5),c=mix(p,vec3(.13,.13,.15),ink); c=mix(c,c*mix(vec3(1),b/max(y,.06),.85),teinte*.01); return pre(mix(o,c,amount),s.a); }`, [range('teinte', 'Couleur', 'Color', 0, 100, 0)], { blur: () => 0.75 }),
  E('paint', 'Peinture', 'Painting', 'style', `
vec4 effect(vec2 uv){ vec4 s=S(uv); float R=(.003+size*.00018); vec2 px=R/vec2(ratio,1.)/3.; vec3 best=vec3(0); float mv=1e9; for(int k=0;k<4;k++){ vec2 d=vec2(k%2==0?1.:-1.,k<2?1.:-1.); vec3 m=vec3(0),v=vec3(0); for(int i=0;i<16;i++){ vec3 c=S(uv+vec2(i%4,i/4)*d*px).rgb; m+=c; v+=c*c; } m/=16.; v=abs(v/16.-m*m); float e=v.r+v.g+v.b; if(e<mv){ mv=e; best=m; } }
  float l=luma(best); best=mix(vec3(l),best,1.18); vec2 q=asp(uv); best*=1.+(vn(q*vec2(420.,60.))+vn(q*vec2(60.,420.))-1.)*.035; return vec4(clamp(mix(s.rgb,best,amount),0.,s.a),s.a); }`, [size(40)]),
  E('comic', 'Bande dessinée', 'Comic book', 'style', `
float L(vec2 u){ return luma(B(u).rgb); }
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv),d=vec2(1./ratio,1.)*.0016; vec3 c=un(B(uv)); float gx=L(uv+vec2(d.x,0))-L(uv-vec2(d.x,0)),gy=L(uv+vec2(0,d.y))-L(uv-vec2(0,d.y)),e=smoothstep(.05,.17,length(vec2(gx,gy))),l=luma(c),t=l*4.,w=clamp(fwidth(t),.03,.5),y=(floor(t)+smoothstep(.5-w,.5+w,fract(t))+.35)/4.35;
  c*=y/max(l,.02); c=mix(vec3(luma(c)),c,1.45); float z=.0095; vec2 p=rot2(.5)*q/z; float r=sqrt(sat(.62-l))*.62,k=smoothstep(r+.09,r-.09,length(fract(p)-.5)); c=mix(c,c*.52,k*.8*step(.02,r)); c=mix(min(c*1.06+.02,1.),vec3(.05,.045,.06),e); return pre(mix(un(s),c,amount),s.a); }`, undefined, { blur: () => 0.17 }),
  E('duotone', 'Bichromie', 'Duotone', 'style', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec3 c=un(s); float l=smoothstep(.02,.96,luma(c)); return pre(mix(c,mix(tint,clair,l),amount),s.a); }`, [color('#1d2b5e', 'tint', 'Ombres', 'Shadows'), color('#ffcf9e', 'clair', 'Lumières', 'Highlights')]),
  E('negative', 'Négatif', 'Negative', 'style', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec3 c=un(s),k=pow(1.-c,vec3(1.15)); k=mix(k,(k*.82+.07)*vec3(1.,.63,.4)+vec3(.06,.02,0.),masque*.01); return pre(mix(c,k,amount),s.a); }`, [range('masque', 'Masque orangé', 'Orange mask', 0, 100, 80)]),

  // --- Mouvement -------------------------------------------------------------
  E('shake', 'Tremblement de caméra', 'Camera shake', 'mouvement', `
vec3 pose(float t){ t*=1.+speed*.12; return vec3(vn(vec2(t,1.))+.5*vn(vec2(t*2.3,5.)),vn(vec2(t,9.))+.5*vn(vec2(t*2.1,13.)),vn(vec2(t*.8,17.))*1.5)-.75; }
vec4 effect(vec2 uv){ float j=ign(); vec4 c=vec4(0); for(int i=0;i<8;i++){ vec3 p=pose(time+((float(i)+j)/8.-.5)*.022)*amount; c+=Sm(inv(rot2(p.z*.05)*asp(uv)*(1.-.09*amount)+p.xy*vec2(.075,.06)*mn())); } return c/8.; }`, [speed(50)]),
  E('handheld', 'Caméra portée', 'Handheld', 'mouvement', `
vec4 effect(vec2 uv){ float t=time*(.25+speed*.014); vec3 p=vec3(vn(vec2(t,1.))+.35*vn(vec2(t*2.7,5.)),vn(vec2(t*1.1,9.))+.35*vn(vec2(t*3.1,13.)),vn(vec2(t*.7,17.))*1.35)-.675; p*=amount; return Sm(inv(rot2(p.z*.035)*asp(uv)*(1.-.07*amount)+p.xy*.055*mn())); }`, [speed(40)]),
  E('beat', 'Battement zoomé', 'Zoom beat', 'mouvement', `
vec4 effect(vec2 uv){ float t=fract(time*bpm/60.+.001),k=exp(-t*5.5)*smoothstep(0.,.035,t)*amount,j=ign(); vec4 c=vec4(0); for(int i=0;i<12;i++) c+=S(.5+(uv-.5)*(1.-k*(.16+.05*(float(i)+j)/12.))); return c/12.; }`, [range('bpm', 'Tempo', 'Tempo (BPM)', 40, 200, 120)]),
  E('kenburns', 'Zoom progressif', 'Progressive zoom', 'mouvement', `
vec4 effect(vec2 uv){ float e=sat(prog); if(sens>.5) e=1.-e; vec2 c=at(); return S(c+(uv-c)*exp(-.42*amount*e)); }`, [select('sens', 'Sens', 'Direction', 0, [[0, 'Vers l’avant', 'Zoom in'], [1, 'Vers l’arrière', 'Zoom out']]), ...centre()]),

  // --- Déformation -----------------------------------------------------------
  E('fisheye', 'Œil de poisson', 'Fisheye', 'deformation', `
vec4 effect(vec2 uv){ vec2 q=asp(uv); float R=corner(),r=max(length(q)/R,1e-5),a=max(amount,.001)*1.22,k=tan(r*a)/tan(a)/r; vec4 s=S(inv(q*k)); s.rgb*=1.-.35*amount*smoothstep(.6,1.05,r); return s; }`),
  E('waves', 'Ondes', 'Waves', 'deformation', `
vec4 effect(vec2 uv){ float f=6.+(100.-size)*.34,t=time*speed*.09; return Sm(uv+vec2(sin(uv.y*f+t)/ratio+.4*sin(uv.y*f*1.9-t*1.3)/ratio,.6*sin(uv.x*ratio*f*.8+t*.8))*.028*amount); }`, [size(60), speed(35)]),
  E('heat', 'Brume de chaleur', 'Heat haze', 'deformation', `
vec4 effect(vec2 uv){ vec2 q=asp(uv),p=vec2(q.x*13.,q.y*7.-time*(.5+speed*.06)); vec2 n0=vec2(fbm(p),fbm(p+vec2(7.7,-time*.6)))-.5; float h=mix(1.,smoothstep(1.05,0.,uv.y),.55); vec4 c=vec4(0); for(int i=0;i<4;i++) c+=Sm(uv+n0*vec2(.022/ratio,.03)*h*amount*(.75+.25*float(i))); return c/4.; }`, [speed(45)]),
  E('water', 'Reflet dans l’eau', 'Water reflection', 'deformation', `
vec4 effect(vec2 uv){ float y0=1.-niveau*.01,d=(y0-uv.y)/max(y0,.01); vec4 s=S(uv); if(d<=0.) return s; float z=1./(d+.12),t=time*1.4; vec2 p=vec2((uv.x-.5)*ratio*z*3.2,z*9.); float w=vn(p+vec2(0,t*1.3))+.5*vn(p*2.3-vec2(t*.6,-t))-.75,w2=vn(p*vec2(.7,1.)+vec2(5.,t))-.5;
  vec2 u=vec2(uv.x+w*.05*d*d/ratio+w2*.012*d,y0+(y0-uv.y)*(1.-y0)/max(y0,.01)*.94+w*.07*d); vec4 r=Sm(u); r.rgb=r.rgb*mix(.86,.6,d)*vec3(.88,.97,1.04); r.rgb=min(r.rgb+r.a*smoothstep(.34,.62,w)*.22*d,r.a); return mix(s,r,amount*smoothstep(0.,.012,d)); }`, [range('niveau', 'Niveau de l’eau', 'Water level', 20, 95, 62)]),
  E('caustics', 'Miroitement d’eau', 'Water shimmer', 'deformation', `
float ca(vec2 p,float t){ vec2 w=vec2(vn(p*.8+t*.4),vn(p*.8+vec2(9.,-t*.5)))*1.7; float a=1.-abs(2.*vn(p*1.3+w+t*.25)-1.),b=1.-abs(2.*vn(p*1.7-w+vec2(4.,-t*.3))-1.); return pow(a*b,3.2); }
vec4 effect(vec2 uv){ vec2 q=asp(uv)*(11.-size*.075); float t=time*(.4+speed*.02),k=ca(q,t),x=ca(q+vec2(.06,0),t),y=ca(q+vec2(0,.06),t); vec2 g=vec2(x-k,y-k); vec4 s=Sm(uv+(g*.018+vec2(vn(q*.6+t)-.5,vn(q*.6-t+5.)-.5)*.022)/vec2(ratio,1.)*amount); s.rgb*=mix(vec3(1),vec3(.72,.93,1.),amount*.6); return lit(s,vec3(.72,.95,1.)*k*.95*amount); }`, [size(50), speed(40)]),
  E('flute', 'Verre cannelé', 'Fluted glass', 'deformation', `
vec4 effect(vec2 uv){ float a=radians(angle),z=.012+size*.0011; vec2 q=rot2(a)*asp(uv); float f=fract(q.x/z)-.5,k=f*2.; q.x+=-k*z*1.9*amount*(.65+.35*k*k); vec2 u=inv(rot2(-a)*q); vec2 o=(rot2(-a)*vec2(z*.22*amount,0.))/vec2(ratio,1.); vec4 c=(Sm(u)*2.+Sm(u+o)+Sm(u-o))*.25; c.rgb*=1.-.3*amount*smoothstep(.55,1.,abs(k)); return lit(c,vec3(.16*amount*smoothstep(.3,.0,abs(k+.45)))); }`, [size(45), range('angle', 'Angle', 'Angle', -90, 90, 0)]),
  E('mirror', 'Miroir', 'Mirror', 'deformation', `
vec4 effect(vec2 uv){ vec2 u=uv; if(axe<.5) u.x=min(u.x,1.-u.x); else if(axe<1.5) u.x=max(u.x,1.-u.x); else if(axe<2.5) u.y=max(u.y,1.-u.y); else if(axe<3.5) u.y=min(u.y,1.-u.y); else u=vec2(min(u.x,1.-u.x),max(u.y,1.-u.y)); return mix(S(uv),S(u),amount); }`,
    [select('axe', 'Côté gardé', 'Side to keep', 0, [[0, 'Gauche', 'Left'], [1, 'Droite', 'Right'], [2, 'Haut', 'Top'], [3, 'Bas', 'Bottom'], [4, 'Quatre coins', 'Four corners']])]),
  E('kaleido', 'Kaléidoscope', 'Kaleidoscope', 'deformation', `
vec4 effect(vec2 uv){ vec2 q=asp(uv); float s=PI/branches,t=time*speed*.006,a=atan(q.y,q.x)+t,r=length(q); a=abs(mod(a,2.*s)-s)+.6+t*.35; vec2 k=r*vec2(cos(a),sin(a))*.95+vec2(.1*sin(t*.7),.04); return Sm(inv(mix(q,k,smoothstep(0.,1.,amount)))); }`, [range('branches', 'Branches', 'Segments', 3, 16, 6), speed(20)]),
  E('wall', 'Mur d’images', 'Video wall', 'deformation', `
vec4 effect(vec2 uv){ float z=mix(1.,nb,amount); vec2 u=(uv-.5)*z+(mod(nb,2.)<.5?mix(.5,1.,amount)+10.:10.5),i=floor(u); vec2 v=fract(u); float g=marge*.0015*z*amount; vec2 e=min(v,1.-v)*vec2(ratio,1.); return S(v)*(g>0.?smoothstep(g*.5-.002*z,g*.5+.0005*z,min(e.x,e.y)):1.); }`, [range('nb', 'Images par côté', 'Images per side', 2, 6, 3), range('marge', 'Écart', 'Gap', 0, 40, 0)]),
  E('magnify', 'Loupe', 'Magnifier', 'deformation', `
vec4 effect(vec2 uv){ vec2 c=asp(at()),q=asp(uv)-c; float R=(.05+size*.0042)*mn(),r=length(q)/R; vec4 s=S(uv); float k=smoothstep(0.,.2,amount); s.rgb*=1.-.28*k*smoothstep(1.22,1.,r)*step(1.,r); if(r>=1.05) return s; float z=1./(1.+1.6*amount*(1.-.35*r*r*r*r)); vec4 m=S(inv(q*z+c)); float px=2./res.y/R; m=lit(m,vec3(.5*k*smoothstep(.35,0.,length(q/R-vec2(-.42,.5)))));
  float rim=smoothstep(.965-px,.965,r)*k; float li=.35+.5*sat(dot(normalize(q),vec2(-.6,.8))); m=mix(m,vec4(vec3(li),1.),rim); return mix(m,s,smoothstep(1.-px,1.,r-.05*0.)*1.); }`, [size(40), ...centre(34, 50)]),

  // --- Atmosphère ------------------------------------------------------------
  E('rain', 'Pluie', 'Rain', 'atmosphere', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv)/mn(); float a=radians(vent),o=0.; for(int l=0;l<4;l++){ float f=float(l),z=1.+f*.75; vec2 p=rot2(-a)*q*z; p.x*=17.; float cx0=floor(p.x),h=h1(vec2(cx0,f*7.)); p.y=p.y*(1.1+.2*f)+time*(2.9+h*1.1)+h*31.; vec2 i=vec2(cx0,floor(p.y)),v=fract(vec2(p.x,p.y)); float r=h1(i+f*19.); if(r>.55) continue; float x=v.x-.2-.6*h1(i+3.); o+=smoothstep(.055,.0,abs(x))*smoothstep(0.,.05,v.y-.1)*smoothstep(.62,.12,v.y)*(.62-.1*f); }
  s.rgb*=mix(vec3(1),vec3(.74,.8,.87),.75*amount); s=lit(s,vec3(.16,.18,.21)*.5*amount*(.6+.8*fbm(asp(uv)*2.+vec2(time*.3,time*.1)))); return lit(s,o*vec3(.8,.88,1.)*1.1*amount); }`, [range('vent', 'Vent', 'Wind', -40, 40, 10)]),
  E('snow', 'Neige', 'Snow', 'atmosphere', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv)/mn(); float o=0.; for(int l=0;l<5;l++){ float f=float(l),z=2.6+f*2.2; vec2 p=q*z; p.x+=-time*vent*.012*(1.+f*.1)*z*.4+.35*sin(time*.6+p.y*.6+f*2.)+f*9.; p.y+=time*(.28+.03*f)*z*.55; vec2 i=floor(p); for(int k=0;k<4;k++){ vec2 c=i+vec2(k%2,k/2),r=h2(c+f*23.); if(r.x>.7) continue; vec2 d=p-c-(r-.5)*.5; float R=(.055+.09*r.y)*(.55+size*.009),b=l<2?.75:.35; o+=smoothstep(R,R*(1.-b)-.004*z,length(d))*(l<1?.5:.85); } }
  s.rgb*=mix(vec3(1),vec3(.88,.93,1.),amount*.6); return lit(s,(o*1.7+.05)*vec3(.94,.97,1.)*amount); }`, [size(45), range('vent', 'Vent', 'Wind', -100, 100, 25)]),
  E('fog', 'Brume', 'Fog', 'atmosphere', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv); float t=time*.05; float a=fbm(q*vec2(1.5,2.6)+vec2(t*1.4,0.)+fbm(q*2.+vec2(-t,3.))*.8),b=fbm(q*vec2(3.,5.)+vec2(t*2.6,7.)); float h=smoothstep(1.05,.1,uv.y+(a-.5)*.5+.5-haut*.01); float k=sat(h*(.35+.95*smoothstep(.25,.8,a*.7+b*.3)))*amount; return vec4(mix(s.rgb,tint*s.a,k*.92),s.a); }`, [range('haut', 'Hauteur', 'Height', 0, 100, 50), color('#d5dbe0')]),
  E('embers', 'Braises', 'Embers', 'atmosphere', `
vec4 effect(vec2 uv){ vec4 s=S(uv); vec2 q=asp(uv)/mn(); vec3 g=vec3(0); for(int l=0;l<4;l++){ float f=float(l),z=3.+f*1.6; vec2 p=q*z; p.y-=time*(.45+.1*f)*(1.+f*.2); p.x+=.4*sin(time*.7+p.y*1.1+f*2.)+time*.12+f*11.; vec2 i=floor(p); for(int k=0;k<4;k++){ vec2 c=i+vec2(k%2,k/2),r=h2(c+f*41.); if(r.x>.5) continue; vec2 d=rot2(sin(time*2.+r.y*30.)*.7)*(p-c-(r-.5)*.4); d.x*=1.7; float R=.02+.03*r.y,e=length(d),w=.45+.55*sin(time*(3.+5.*r.y)+r.x*60.); g+=(smoothstep(R,R*.3,e)*vec3(2.6,1.5,.6)+exp(-e*e/(R*R*9.))*vec3(.6,.17,.03))*(w*w+.15); } }
  s.rgb*=mix(vec3(1),vec3(1.,.93,.85),amount*.5); return lit(s,(g*1.3+vec3(.16,.045,.01)*smoothstep(.7,0.,uv.y))*amount); }`),

  // --- Cadre et sujet --------------------------------------------------------
  E('bars', 'Barres cinéma', 'Cinema bars', 'cadre', `
vec4 effect(vec2 uv){ vec2 v=ratio<format?vec2(1.,ratio/format):vec2(format/ratio,1.),m=mix(vec2(1),v,amount),q=abs(uv-.5)*2.,px=2./res; float k=min(sat((m.x-q.x)/px.x+.5),sat((m.y-q.y)/px.y+.5)); if(m.x>=1.) k=sat((m.y-q.y)/px.y+.5); if(m.y>=1.) k=m.x>=1.?1.:sat((m.x-q.x)/px.x+.5); return mix(vec4(0,0,0,1),S(uv),k); }`,
    [select('format', 'Format', 'Ratio', 2.39, [[2.39, '2,39:1', '2.39:1'], [2, '2:1', '2:1'], [1.85, '1,85:1', '1.85:1'], [1.3333, '4:3', '4:3'], [1, '1:1', '1:1'], [0.8, '4:5', '4:5']])]),
  E('frame', 'Cadre arrondi', 'Rounded frame', 'cadre', `
vec4 effect(vec2 uv){ float m=marge*.0024*mn()*amount,r=rayon*.0032*mn()*amount; vec2 q=asp(uv),h=vec2(ratio,1.)*.5-m,d=abs(q)-h+r; float k=length(max(d,0.))+min(max(d.x,d.y),0.)-r,px=1./res.y; vec4 s=S(inv(q*min(ratio*.5/h.x,.5/h.y))); return mix(vec4(tint,1.),s,m+r<=0.?1.:smoothstep(px*.5,-px*.5,k)); }`, [range('marge', 'Marge', 'Margin', 0, 50, 18), range('rayon', 'Arrondi', 'Roundness', 0, 100, 25), color('#141414')]),
  E('outline', 'Contour lumineux', 'Glowing outline', 'cadre', `
vec4 effect(vec2 uv){ vec4 s=S(uv); float R=.003+size*.00006,a=0.; for(int i=0;i<16;i++){ float t=float(i)*PI/8.; a=max(a,S(uv+vec2(cos(t)/ratio,sin(t))*R).a); } float g=smoothstep(0.,.55,B(uv).a); vec3 c=tint; vec4 h=vec4(c,1.)*g*g*.85; vec4 l=vec4(mix(c,vec3(1),.55),1.)*a; vec4 o=l+h*(1.-l.a); return s+o*amount*(1.-s.a); }`, [color('#ffb060'), size(45)], { blur: (_, p) => 0.4 + n(p.size) * 0.035 }),
  E('sticker', 'Autocollant', 'Sticker outline', 'cadre', `
float ring(vec2 uv,float R){ float a=0.; for(int i=0;i<16;i++){ float t=float(i)*PI/8.; vec2 d=vec2(cos(t)/ratio,sin(t))*R; a=max(a,max(S(uv+d).a,i%2==0?S(uv+d*.55).a:0.)); } return a; }
vec4 effect(vec2 uv){ vec4 s=S(uv); float R=(.002+size*.00025)*mn()*amount*1.4,k=smoothstep(0.,.1,amount); vec4 o=vec4(tint,1.)*ring(uv,R)*k; vec4 sh=vec4(0,0,0,1)*B(uv+vec2(-.004/ratio,.008)*amount).a*.4*k; o=o+sh*(1.-o.a); return s+o*(1.-s.a); }`, [color('#ffffff'), size(35)], { blur: () => 1.15 }),
]
