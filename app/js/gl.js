// A small realistic renderer: WebGL2, physically based surfaces, soft shadows. No libraries.
// Units: 1 = 100 mm. Matrices are column-major.

export const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
export const trs = (p = [0, 0, 0], r = [0, 0, 0], s = 1) => {
  const [x, y, z] = r, [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s;
  const cx = Math.cos(x), nx = Math.sin(x), cy = Math.cos(y), ny = Math.sin(y), cz = Math.cos(z), nz = Math.sin(z);
  return new Float32Array([ // Ry * Rx * Rz * S
    (cy * cz + ny * nx * nz) * sx, cx * nz * sx, (-ny * cz + cy * nx * nz) * sx, 0,
    (-cy * nz + ny * nx * cz) * sy, cx * cz * sy, (ny * nz + cy * nx * cz) * sy, 0,
    ny * cx * sz, -nx * sz, cy * cx * sz, 0, p[0], p[1], p[2], 1]);
};
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const at = (m, p) => [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
const look = (eye, to, up = [0, 1, 0]) => {
  const z = norm(sub(eye, to)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
};
const persp = (fov, aspect, n, f, [sx, sy] = [0, 0]) => {
  const k = 1 / Math.tan(fov * Math.PI / 360);
  return new Float32Array([k / aspect, 0, 0, 0, 0, k, 0, 0, -sx, -sy, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
};
const ortho = (h, n, f) => new Float32Array([1 / h, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, 2 / (n - f), 0, 0, 0, (f + n) / (n - f), 1]);
const lin = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
export const colour = c => Array.isArray(c) ? c : [1, 3, 5].map(i => lin(parseInt(c.slice(i, i + 2), 16) / 255));

// --- shapes: { p, n, u, i } -------------------------------------------------
const geo = () => ({ p: [], n: [], u: [], i: [] });

export function box(w, h, d, r = 0.03, seg = 3) {
  const g = geo(), H = [w / 2, h / 2, d / 2];
  r = Math.min(r, ...H);
  const line = half => {
    const a = [];
    for (let k = 0; k <= seg; k++) a.push([-half, -Math.tan((1 - k / seg) * Math.PI / 4)]);
    for (let k = 0; k <= seg; k++) a.push([half, Math.tan(k / seg * Math.PI / 4)]);
    return a;
  };
  for (const [n, u, v] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const s of [1, -1]) {
    const U = line(H[u] - r), W = line(H[v] - r), base = g.p.length / 3;
    for (const [iv, ov] of W) for (const [iu, ou] of U) {
      const c = [0, 0, 0], o = [0, 0, 0];
      c[n] = s * (H[n] - r); c[u] = iu; c[v] = iv; o[n] = s; o[u] = ou; o[v] = ov;
      const m = norm(o);
      g.p.push(c[0] + m[0] * r, c[1] + m[1] * r, c[2] + m[2] * r); g.n.push(...m);
      g.u.push((iu + ou * r) / (2 * H[u]) + 0.5, (iv + ov * r) / (2 * H[v]) + 0.5);
    }
    for (let y = 0; y < W.length - 1; y++) for (let x = 0; x < U.length - 1; x++) {
      const a = base + y * U.length + x, b = a + 1, c = a + U.length, e = c + 1;
      s > 0 ? g.i.push(a, b, e, a, e, c) : g.i.push(a, e, b, a, c, e);
    }
  }
  return g;
}

// profile: [[radius, y], …] from bottom to top
export function lathe(profile, seg = 40) {
  const g = geo(), N = [];
  for (let k = 0; k < profile.length - 1; k++) {
    const dr = profile[k + 1][0] - profile[k][0], dy = profile[k + 1][1] - profile[k][1], l = Math.hypot(dr, dy) || 1;
    N.push([dy / l, -dr / l]);
  }
  const join = (a, b) => b && a[0] * b[0] + a[1] * b[1] > 0.76 ? [a[0] + b[0], a[1] + b[1]] : a;
  for (let k = 0; k < N.length; k++) {
    const base = g.p.length / 3;
    for (const [pt, nn] of [[profile[k], join(N[k], N[k - 1])], [profile[k + 1], join(N[k], N[k + 1])]]) {
      const l = Math.hypot(...nn);
      for (let s = 0; s <= seg; s++) {
        const a = s / seg * Math.PI * 2, c = Math.cos(a), z = Math.sin(a);
        g.p.push(pt[0] * c, pt[1], pt[0] * z); g.n.push(nn[0] / l * c, nn[1] / l, nn[0] / l * z); g.u.push(s / seg, pt[1]);
      }
    }
    for (let s = 0; s < seg; s++) { const a = base + s, b = a + 1, c = a + seg + 1, d = c + 1; g.i.push(a, c, b, b, c, d); }
  }
  return g;
}

export function torus(R, r, seg = 48, sides = 12) {
  const pts = [];
  for (let k = 0; k <= sides; k++) { const a = -k / sides * Math.PI * 2; pts.push([R + Math.cos(a) * r, -Math.sin(a) * r]); }
  return lathe(pts, seg);
}

export function tube(points, r, steps = 14, sides = 10) {
  const g = geo(), P = [], pt = k => points[Math.max(0, Math.min(points.length - 1, k))];
  for (let k = 0; k < points.length - 1; k++) for (let s = 0; s < steps || (k === points.length - 2 && s === steps); s++) {
    const t = s / steps, [a, b, c, d] = [pt(k - 1), pt(k), pt(k + 1), pt(k + 2)];
    P.push([0, 1, 2].map(i => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t ** 3)));
  }
  let side = null;
  P.forEach((p, k) => {
    const dir = norm(sub(P[Math.min(P.length - 1, k + 1)], P[Math.max(0, k - 1)]));
    side = side ? norm(sub(side, dir.map(v => v * dot(side, dir)))) : norm(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(side, dir);
    for (let s = 0; s <= sides; s++) {
      const a = s / sides * Math.PI * 2, n = [0, 1, 2].map(i => side[i] * Math.cos(a) + up[i] * Math.sin(a));
      g.n.push(...n); g.p.push(p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r); g.u.push(s / sides, k);
    }
    if (k) for (let s = 0; s < sides; s++) { const b = k * (sides + 1) + s, a = b - sides - 1; g.i.push(a, a + 1, b, a + 1, b + 1, b); }
  });
  return g;
}

// Flat sheet facing up, w along x, d along z. uv is the part of the picture to use.
export const sheet = (w, d, [u0, v0, u1, v1] = [0, 0, 1, 1]) => ({
  p: [-w / 2, 0, -d / 2, w / 2, 0, -d / 2, w / 2, 0, d / 2, -w / 2, 0, d / 2], n: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  u: [u0, v0, u1, v0, u1, v1, u0, v1], i: [0, 3, 2, 0, 2, 1] });

export const KIND = { plain: 0, powder: 1, tolex: 2, weave: 3, brushed: 4, wood: 5, rug: 6, plaster: 7 };

// Collects many shapes and their surfaces into one mesh.
export class Builder {
  v = []; i = []; count = 0;
  add(g, m, { c = '#888888', r = 0.5, m: metal = 0, k = 'plain', cc = 0, e = 0 } = {}) {
    m = Array.isArray(m) ? trs(m) : m || trs();
    const col = colour(c), X = [m[0], m[1], m[2]], Y = [m[4], m[5], m[6]], Z = [m[8], m[9], m[10]];
    const cf = [cross(Y, Z), cross(Z, X), cross(X, Y)];
    for (let q = 0; q < g.p.length / 3; q++) {
      const n = g.n.slice(q * 3, q * 3 + 3);
      this.v.push(...at(m, g.p.slice(q * 3, q * 3 + 3)), ...norm([0, 1, 2].map(i => cf[0][i] * n[0] + cf[1][i] * n[1] + cf[2][i] * n[2])),
        g.u[q * 2], g.u[q * 2 + 1], ...col, e, r, metal, KIND[k], cc);
    }
    for (const x of g.i) this.i.push(x + this.count);
    this.count += g.p.length / 3;
    return this;
  }
}

export class Node {
  constructor(o = {}) { Object.assign(this, { p: [0, 0, 0], r: [0, 0, 0], s: 1, kids: [], meshes: [], show: true, world: trs() }, o); }
  add(...k) { this.kids.push(...k); return k[0]; }
  update(parent) { const l = trs(this.p, this.r, this.s); this.world = parent ? mul(parent, l) : l; for (const k of this.kids) if (k.show) k.update(this.world); }
  each(fn) { if (!this.show) return; for (const m of this.meshes) fn(m, this.world); for (const k of this.kids) k.each(fn); }
}

// --- shaders ----------------------------------------------------------------
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU; layout(location=3) in vec4 aC; layout(location=4) in vec4 aM;
uniform mat4 uW, uVP; out vec3 vP, vN, vL, vLN; out vec2 vU; out vec4 vC; flat out vec4 vM;
void main(){ vec4 w=uW*vec4(aP,1.); vP=w.xyz; vN=mat3(uW)*aN; vL=aP; vLN=aN; vU=aU; vC=aC; vM=aM; gl_Position=uVP*w; }`;
const DVS = `#version 300 es
layout(location=0) in vec3 aP; uniform mat4 uW, uVP; void main(){ gl_Position=uVP*uW*vec4(aP,1.); }`;
const DFS = `#version 300 es
precision mediump float; void main(){}`;
const GVS = `#version 300 es
precision highp float; uniform mat4 uVP; uniform vec3 uC,uR,uT; uniform float uS; out vec2 vQ;
void main(){ vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vQ=q; gl_Position=uVP*vec4(uC+(uR*q.x+uT*q.y)*uS,1.); }`;
const GFS = `#version 300 es
precision highp float; in vec2 vQ; uniform vec3 uI; out vec4 o;
void main(){ float d=length(vQ), g=max(0.,1.-d); g=g*g*(.35+.65*g); o=vec4(uI*g,0.); }`;

const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vP, vN, vL, vLN; in vec2 vU; in vec4 vC; flat in vec4 vM; out vec4 o;
uniform mat4 uW, uLVP, uTVP; uniform vec3 uEye, uL, uTint; uniform vec4 uTopInfo; uniform float uHasTex, uGlow, uFade, uLamp;
uniform sampler2D uTex, uTop; uniform sampler2DShadow uSh;
float h1(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.y*97.); }
float ns(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ return ns(p)*.5+ns(p*2.03+7.)*.25+ns(p*4.1+3.)*.125+ns(p*8.2)*.0625; }
float soft(vec2 q, vec2 b, float e){ vec2 d=1.-smoothstep(b-e,b+e,abs(q)); return d.x*d.y; }
vec3 env(vec3 d, float r){
  float k=.06+r*.75;
  vec3 c=mix(vec3(.17,.125,.09),vec3(.50,.54,.52),smoothstep(-k,k*.8,d.y));
  c=mix(c,vec3(.78,.80,.79),smoothstep(.45-k*.4,.75+k*.5,d.y));
  // two tall windows front left, one broad soft light above right
  vec3 w=normalize(vec3(-.72,.46,.52)), t=normalize(cross(vec3(0,1,0),w)), b=cross(w,t); float f=dot(d,w);
  if(f>.02){ vec2 q=vec2(dot(d,t),dot(d,b))/f; float e=.03+r*.8;
    float win=soft(q-vec2(-.31,0),vec2(.27,.5),e)+soft(q-vec2(.31,0),vec2(.27,.5),e);
    c+=vec3(1.,.97,.9)*win*mix(7.,2.3,sqrt(r)); }
  vec3 w2=normalize(vec3(.55,.8,-.1)); vec3 t2=normalize(cross(vec3(0,0,1),w2)), b2=cross(w2,t2); f=dot(d,w2);
  if(f>.02){ vec2 q=vec2(dot(d,t2),dot(d,b2))/f; c+=vec3(.85,.93,1.)*soft(q,vec2(.22,.7),.05+r*.8)*mix(2.6,.8,sqrt(r)); }
  return c;
}
vec2 brdf(float r,float nv){ vec4 a=r*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float q=min(a.x*a.x,exp2(-9.28*nv))*a.x+a.y; return vec2(-1.04,1.04)*q+a.zw; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec3 light(vec3 N,vec3 V,vec3 L,vec3 alb,vec3 f0,float r){
  float nl=max(dot(N,L),0.); if(nl<=0.) return vec3(0); vec3 H=normalize(V+L);
  float nv=max(dot(N,V),.02), nh=max(dot(N,H),0.), vh=max(dot(V,H),0.), a=max(r*r,.004), a2=a*a, d=nh*nh*(a2-1.)+1.;
  float D=a2/(3.14159*d*d), g=.5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)+1e-4);
  vec3 F=f0+(1.-f0)*pow(1.-vh,5.); return (alb/3.14159*(1.-F)+min(D*g,60.)*F)*nl; }
void main(){
  vec3 N=normalize(vN), V=normalize(uEye-vP), LN=abs(vLN); if(dot(N,V)<0.&&vM.z<4.5) N=N;
  vec3 c=vC.rgb; float r=vM.x, me=vM.y; int k=int(vM.z+.5); vec4 tx=vec4(1);
  if(uHasTex>.5){ tx=texture(uTex,vU); c*=tx.rgb; }
  vec3 A,B; vec2 q;
  if(LN.y>=LN.x&&LN.y>=LN.z){ A=vec3(1,0,0);B=vec3(0,0,1);q=vL.xz; } else if(LN.x>LN.z){ A=vec3(0,0,1);B=vec3(0,1,0);q=vL.zy; } else { A=vec3(1,0,0);B=vec3(0,1,0);q=vL.xy; }
  float px=max(length(dFdx(q)),length(dFdy(q))); vec2 dh=vec2(0);
  if(k==1){ float s=70., f=clamp(1.-px*s*.7,0.,1.); float a=ns(q*s); dh=vec2(ns(q*s+vec2(.4,0))-a,ns(q*s+vec2(0,.4))-a)*.22*f; c*=1.+(ns(q*s*.7)-.5)*.16*f; }
  else if(k==2){ float s=26., f=clamp(1.2-px*s*.8,0.,1.); vec2 p=q*s; float a=ns(p)*.7+ns(p*2.3)*.3, x=ns(p+vec2(.3,0))*.7+ns((p+vec2(.3,0))*2.3)*.3, y=ns(p+vec2(0,.3))*.7+ns((p+vec2(0,.3))*2.3)*.3; dh=vec2(x-a,y-a)*1.1*f; c*=mix(1.,.72+.5*a,f); }
  else if(k==3){ float s=34., f=clamp(1.3-px*s*.5,0.,1.); vec2 p=q*s; float w=sin(p.x*2.2)*sin(p.y*2.2), l=step(.5,fract(p.x*.175))*.5; c*=mix(.72,.62+.38*w,f)*(.85+.3*l); dh=vec2(cos(p.x*2.2),cos(p.y*2.2))*.25*f; }
  else if(k==4){ float a=ns(vec2(q.x*2.,q.y*160.)); float f=clamp(1.-px*60.,0.,1.); r+=(a-.5)*.16*f; c*=1.+(a-.5)*.12*f; }
  else if(k==5){ float W=1.15, id=floor(q.x/W), off=h1(vec2(id,3.))*9.; float end=(q.y+off)/8.5, j=floor(end); float v=h1(vec2(id,j));
    vec2 g=vec2(q.x*5.+v*40.,q.y*.32+v*17.); float gr=fbm(g+vec2(fbm(g*.6)*1.6,0.)), fine=ns(vec2(q.x*55.,q.y*1.6+v*9.));
    float f=clamp(1.-px*16.,0.,1.); c*=(.72+.5*v)*(.66+.72*gr)*(1.+(fine-.5)*.22*f);
    float ex=min(fract(q.x/W),1.-fract(q.x/W))*W, ey=min(fract(end),1.-fract(end))*8.5; float gap=smoothstep(.0,.028+px*.8,ex)*smoothstep(0.,.022+px*.8,ey); c*=mix(.32,1.,mix(1.,gap,clamp(1.4-px*9.,0.,1.)));
    r=r+(gr-.45)*.35+(1.-gap)*.3; dh=vec2((1.-smoothstep(0.,.05,ex))*sign(fract(q.x/W)-.5)*-.35,(fine-.5)*.015)*f; }
  else if(k==6){ vec2 hf=vec2(uTopInfo.z,uTopInfo.w), e=hf-abs(q); float edge=min(e.x,e.y);
    float s=13., f=clamp(1.2-px*s*1.1,0.,1.); vec2 p=q*s; float rib=abs(sin(p.y*3.14159)), th=ns(vec2(p.x*2.,floor(p.y)*7.));
    float band=step(.42,edge)*step(edge,.56)+step(.78,edge)*step(edge,.84); float zig=step(abs(fract(q.x*.8+(e.y<e.x?0.:q.y*.8))-.5)*.5,(edge-.98)*.9)*step(.98,edge)*step(edge,1.26);
    c=mix(c,vec3(.62,.58,.46),band*.85); c=mix(c,vec3(.40,.085,.045),zig*.8);
    float worn=fbm(q*.8+4.); c*=(.75+.5*worn)*mix(.8,.55+.45*rib+.25*(th-.5),f); dh=vec2((th-.5)*.5,cos(p.y*6.28)*.5)*f; }
  else if(k==7){ float a=fbm(q*.7), f=clamp(1.-px*9.,0.,1.); c*=.965+.08*a; float s=ns(q*9.); dh=vec2(ns(q*9.+vec2(.3,0))-s,ns(q*9.+vec2(0,.3))-s)*.08*f; }
  N=normalize(N-mat3(uW)*(A*dh.x+B*dh.y)); float nv=max(dot(N,V),.02);
  // spread roughness where the surface bends quickly, so highlights do not sparkle
  vec3 nx=dFdx(N), ny=dFdy(N); r=sqrt(clamp(r*r+min(.5*(dot(nx,nx)+dot(ny,ny)),.18),.0025,1.));
  // key light through the window
  vec3 Ng=normalize(vN); float nl=dot(Ng,uL), sh=1.;
  if(nl>0.){ vec4 lp=uLVP*vec4(vP+Ng*.035,1.); vec3 s=lp.xyz*.5+.5;
    if(all(lessThan(abs(lp.xy),vec2(.98)))){ sh=0.; float a=ign(gl_FragCoord.xy)*6.2832; float near=clamp((vP.y)*.0,0.,1.);
      for(int i=0;i<14;i++){ float t=sqrt((float(i)+.5)/14.), g=a+float(i)*2.39996; sh+=texture(uSh,vec3(s.xy+vec2(cos(g),sin(g))*t*.0034,s.z-.0012)); } sh/=14.; } }
  // what stands above and around this point hides the room light
  float ao=1.; { vec3 P=vP+Ng*.06; float sum=0., wt=0., a=ign(gl_FragCoord.yx+11.)*6.2832; vec2 side=Ng.xz; float sl=length(side);
    for(int i=0;i<16;i++){ float t=(float(i)+.5)/16., g=a+float(i)*2.39996; vec2 d=vec2(cos(g),sin(g)); float R=.08+1.5*t*t; vec2 w=P.xz+d*R; vec2 uv=(uTVP*vec4(w.x,0.,w.y,1.)).xy*.5+.5;
      float hh=uTopInfo.x-texture(uTop,uv).r*uTopInfo.y; float up=max(0.,hh-P.y); float wg=(1.-t*.6)*max(0.,mix(1.,dot(d,side/max(sl,1e-3)),sl)); sum+=wg*up/sqrt(up*up+R*R); wt+=wg; }
    ao=1.-.86*sum/max(wt,1e-3); ao=mix(ao,1.,.06); }
  if(k==7){ // daylight falls through window panes onto the wall
    vec3 w=vP+uL*((14.-vP.z)/uL.z); vec2 p=w.xy-vec2(-14.2,20.); p.x+=p.y*.0; vec2 g=abs(fract(p/vec2(4.1,5.2))-.5)*vec2(4.1,5.2); float pane=smoothstep(.12,.75,min(2.05-g.x,2.6-g.y)); float win=soft(p,vec2(8.2,7.8),1.1); sh*=mix(.34,1.,pane*win); }
  vec3 alb=c*(1.-me), f0=mix(vec3(.04),c,me);
  vec3 col=light(N,V,uL,alb,f0,r)*vec3(1.,.94,.84)*3.5*sh;
  col+=light(N,V,normalize(vec3(.75,.5,-.65)),alb,f0,max(r,.25))*vec3(.8,.92,1.)*.65*mix(ao,1.,.3);
  vec3 lv=vec3(7.2,6.4,-4.2)-vP; float ld=dot(lv,lv); col+=light(N,V,lv/sqrt(ld),alb,f0,max(r,.2))*vec3(1.,.62,.30)*uLamp/(ld+3.)*mix(ao,1.,.4);
  vec3 R=reflect(-V,N); vec2 ab=brdf(r,nv); float so=clamp(pow(nv+ao,exp2(-12.*r-1.))-1.+ao,0.,1.);
  col+=alb*env(N,1.)*.82*ao+env(R,r)*(f0*ab.x+ab.y)*so;
  if(vM.w>0.){ float Fc=(.04+.96*pow(1.-nv,5.))*vM.w; col=col*(1.-Fc)+env(reflect(-V,Ng),.06)*Fc*so+light(Ng,V,uL,vec3(0),vec3(.04),.1)*3.*sh*vM.w; }
  col+=vC.a*(uHasTex>.5?tx.rgb*vC.rgb:vC.rgb)*uTint*uGlow;
  float dist=length(uEye-vP); col=mix(col,vec3(.60,.65,.63),smoothstep(26.,70.,dist)*.5);
  col*=.92; col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14); col=clamp(col,0.,1.);
  col=mix(12.92*col,1.055*pow(col,vec3(1./2.4))-.055,step(.0031308,col)); col+=(ign(gl_FragCoord.xy)-.5)/255.; o=vec4(col,1.);
}`;

export class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.canvas = canvas;
    this.main = this.program(VS, FS); this.depth = this.program(DVS, DFS); this.glow = this.program(GVS, GFS);
    this.white = this.texture(Object.assign(document.createElement('canvas'), { width: 1, height: 1 }));
    this.shadow = this.target(2048, true); this.top = this.target(1024, false);
    this.empty = gl.createVertexArray();
    this.L = norm([-0.5, 0.95, 0.62]);
    this.rug = [1, 1]; this.lamp = 34; this.shadowsDirty = true;
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
  }
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x));
      gl.attachShader(p, x);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'shader link failed');
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  }
  target(size, compare) {
    const gl = this.gl, tex = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, compare ? gl.LINEAR : gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    if (compare) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, size };
  }
  mesh(b, o = {}) {
    const gl = this.gl, vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.v), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(b.i), gl.STATIC_DRAW);
    [3, 3, 2, 4, 4].reduce((off, n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 64, off); return off + n * 4; }, 0);
    gl.bindVertexArray(null);
    return { vao, n: b.i.length, tint: [1, 1, 1], glow: 1, cast: true, tex: null, free: () => { gl.deleteVertexArray(vao); gl.deleteBuffer(vb); gl.deleteBuffer(ib); }, ...o };
  }
  texture(canvas, old) {
    const gl = this.gl, t = old || gl.createTexture(), ext = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }
  // glows: [{ p:[x,y,z], c:[r,g,b], s:size }]
  render(root, cam, glows = []) {
    const gl = this.gl, { width, height } = this.canvas, list = [];
    root.update(); root.each((m, w) => list.push([m, w]));
    const lvp = mul(ortho(10.5, 1, 50), look([this.L[0] * 25, this.L[1] * 25, this.L[2] * 25 - 1], [0, 0, -1])), H = 14;
    const tvp = mul(ortho(12, 0, H), look([0, H, -1], [0, 0, -1], [0, 0, -1]));
    if (this.shadowsDirty) {
      gl.useProgram(this.depth.p); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      for (const [t, m] of [[this.shadow, lvp], [this.top, tvp]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.size, t.size); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(this.depth.u.uVP, false, m);
        for (const [x, w] of list) if (x.cast) { gl.uniformMatrix4fv(this.depth.u.uW, false, w); gl.bindVertexArray(x.vao); gl.drawElements(gl.TRIANGLES, x.n, gl.UNSIGNED_INT, 0); }
      }
      gl.disable(gl.POLYGON_OFFSET_FILL); this.shadowsDirty = false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, width, height); gl.clearColor(0.8, 0.83, 0.82, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const view = look(cam.eye, cam.at), vp = this.vp = mul(persp(cam.fov, width / height, 0.3, 120, cam.shift), view), { p, u } = this.main;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniformMatrix4fv(u.uLVP, false, lvp); gl.uniformMatrix4fv(u.uTVP, false, tvp);
    gl.uniform3fv(u.uEye, cam.eye); gl.uniform3fv(u.uL, this.L); gl.uniform4f(u.uTopInfo, H, H, ...this.rug); gl.uniform1f(u.uLamp, this.lamp);
    gl.uniform1i(u.uTex, 0); gl.uniform1i(u.uSh, 1); gl.uniform1i(u.uTop, 2);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.top.tex); gl.activeTexture(gl.TEXTURE0);
    for (const [m, w] of list) {
      gl.uniformMatrix4fv(u.uW, false, w); gl.uniform1f(u.uHasTex, m.tex ? 1 : 0); gl.bindTexture(gl.TEXTURE_2D, m.tex || this.white);
      gl.uniform3fv(u.uTint, m.tint); gl.uniform1f(u.uGlow, m.glow); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
    }
    if (glows.length) {
      const g = this.glow; gl.useProgram(g.p); gl.bindVertexArray(this.empty); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.disable(gl.CULL_FACE);
      gl.uniformMatrix4fv(g.u.uVP, false, vp); gl.uniform3f(g.u.uR, view[0], view[4], view[8]); gl.uniform3f(g.u.uT, view[1], view[5], view[9]);
      for (const q of glows) { gl.uniform3fv(g.u.uC, q.p); gl.uniform3fv(g.u.uI, q.c); gl.uniform1f(g.u.uS, q.s); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.CULL_FACE);
    }
    gl.bindVertexArray(null);
  }
  // World point to a 0..1 position in the picture (y down), or null when behind the camera.
  project(p) {
    const m = this.vp; if (!m) return null;
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; if (w <= 0) return null;
    return [0.5 + (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w / 2, 0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w / 2];
  }
}
