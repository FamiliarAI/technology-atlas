// GLSL for the flight. Colours are the site's own: void, structure blue, amber for in progress,
// white-gold for met; ink, amber and grey on paper.

const COMMON = `
const vec3 VOID = vec3(0.016, 0.023, 0.045);
const vec3 BLUE = vec3(0.50, 0.70, 1.0);
const vec3 AMBER = vec3(1.0, 0.706, 0.33);
const vec3 GOLD = vec3(1.0, 0.945, 0.79);
const vec3 PAPER = vec3(0.984, 0.980, 0.969);
const float TAU = 6.2831853;
float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
vec3 h33(vec3 p){ p = fract(p*vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a*vnoise(p); p = p*2.03 + vec2(17.1, 9.3); a *= 0.5; }
  return s;
}
`;

export const TRI_VS = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos*0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// The sky, the ground it leaves, and what waits at the zenith.
export const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec2 uRes, uShake;
uniform float uTime, uPitch, uTanHalf, uH, uTravel;
uniform float uThrust, uWarp, uHeat, uCore, uHorizon, uGrid, uLimb;
${COMMON}
const float R = 3000.0;

float starLayer(vec3 d, float scale, float px){
  vec3 p = d*scale;
  vec3 id = floor(p);
  vec3 h = h33(id);
  float r = max(0.03, px*scale*1.15);
  float dist = length(fract(p) - (0.2 + 0.6*h));
  float bright = pow(h.z, 5.0)*1.9 + 0.07;
  float tw = 0.82 + 0.18*sin(uTime*(0.6 + h.x*2.4) + h.y*40.0);
  return (1.0 - smoothstep(r*0.3, r, dist))*bright*tw*step(0.3, h.y);
}

float gridLine(vec2 p, vec2 w){
  vec2 a = abs(fract(p - 0.5) - 0.5)/max(w, vec2(1e-6));
  float l = 1.0 - min(min(a.x, a.y), 1.0);
  return l*(1.0 - smoothstep(0.2, 0.55, max(w.x, w.y)));
}

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5*uRes)/uRes.y*2.0 + uShake;
  float sp = sin(uPitch), cp = cos(uPitch);
  vec3 dir = normalize(vec3(uv.x*uTanHalf, sp + uv.y*uTanHalf*cp, -cp + uv.y*uTanHalf*sp));
  float px = 2.0*uTanHalf/uRes.y;

  // The plane tangent to the zenith: screen-aligned when the camera looks straight up.
  float dy = max(dir.y, 1e-3);
  vec2 q = dir.xz/dy;
  float rq = length(q);
  float ang = atan(q.y, q.x);

  // Light bends round the horizon.
  vec3 sd = dir;
  if (uHorizon > 0.0 && dir.y > 0.02) {
    float te = uHorizon*1.7;
    float rs = rq - te*te/max(rq, 1e-4);
    vec2 qs = q*(rs/max(rq, 1e-4));
    sd = normalize(vec3(qs.x, 1.0, qs.y));
  }

  // The planet below.
  float b = (uH + R)*dir.y;
  float c = uH*(uH + 2.0*R);
  float disc = b*b - c;
  bool hit = disc > 0.0 && b < 0.0;
  float dcen = sqrt(max((uH + R)*(uH + R) - b*b, 0.0));
  float flat_ = max(length(dir.xz), 1e-3);
  float dawn = smoothstep(-0.7, 1.0, -dir.z/flat_);
  vec3 limbCol = mix(vec3(0.16, 0.28, 0.60), AMBER*vec3(1.0, 0.86, 0.72), dawn*0.85);
  // Air: thick along the horizon from inside, a thin bright limb from above.
  float air = b < 0.0
    ? exp(-max(-disc, 0.0)/((dcen + R)*90.0))
    : exp(-uH/90.0)*exp(-dir.y*11.0);

  vec3 col = VOID;
  float flick = 0.82 + 0.18*vnoise(vec2(uTime*13.0, 2.0));

  if (hit) {
    float t = c/(-b + sqrt(disc));
    vec3 hp = vec3(0.0, uH, 0.0) + dir*t;
    vec3 n = normalize(hp + vec3(0.0, R, 0.0));
    float graze = 1.0 - max(dot(n, -dir), 0.0);
    vec2 g = hp.xz;
    vec2 dg = fwidth(g);
    // A survey grid at every scale: decades fade in and out as the ground falls away.
    float lg = log(max(t, 1e-3))/2.302585 - 0.95;
    float s0 = floor(lg), fr = lg - s0;
    float c0 = pow(10.0, s0);
    float lines = gridLine(g/c0, dg/c0)*(1.0 - fr)
      + gridLine(g/(c0*10.0), dg/(c0*10.0))
      + gridLine(g/(c0*100.0), dg/(c0*100.0))*fr;
    vec3 gc = vec3(0.008, 0.012, 0.024);
    gc += BLUE*lines*0.13*uGrid*(1.0 - pow(graze, 3.0));
    // The engine lights the ground it is leaving.
    float pad = length(hp.xz)/(uH*1.4 + 4.0);
    gc += AMBER*uThrust*flick*(1.5*exp(-pad*0.75) + 0.10*exp(-pad*0.1))*(0.45 + 0.9*lines*uGrid);
    gc += limbCol*pow(graze, uLimb)*0.9;
    col = gc;
  } else {
    // Sky.
    float seen = 1.0 - clamp(air*0.9, 0.0, 1.0);
    // A band of denser sky, like the plane of a galaxy.
    float band = exp(-pow(dot(sd, normalize(vec3(0.62, 0.30, 0.72))), 2.0)*14.0);
    float st = starLayer(sd, 64.0, px) + starLayer(sd, 131.0, px)*(0.5 + 0.7*band)
      + starLayer(sd, 233.0, px)*0.8*band + starLayer(sd, 27.0, px*1.6)*0.9;
    col += vec3(0.86, 0.91, 1.0)*st*seen;
    float neb = fbm(sd.xz*2.1 + vec2(sd.y*1.7, uTime*0.004));
    float dustLane = fbm(sd.zx*5.3 + 3.1);
    col += vec3(0.022, 0.040, 0.095)*pow(neb, 2.2)*3.0*seen;
    col += mix(vec3(0.05, 0.07, 0.13), vec3(0.11, 0.09, 0.08), neb)*band*(0.35 + 0.9*dustLane*dustLane)*seen;
    col += AMBER*0.05*uHeat*neb*seen;
    col += limbCol*air*0.82;
    // The sun, just under the edge of the world.
    float sun = max(dot(dir, normalize(vec3(0.0, -0.035, -1.0))), 0.0);
    col += AMBER*(pow(sun, 60.0)*0.55 + pow(sun, 9.0)*0.10)*(0.35 + 0.65*air);

    if (dir.y > 0.0) {
      float zen = smoothstep(0.0, 0.22, dir.y);
      // The sky warms as stars are lit.
      col += mix(vec3(1.0, 0.50, 0.14), GOLD, uHeat*uHeat)*uHeat*(0.10 + 0.22*uHeat)*exp(-rq*1.1)*zen;

      // Rings: the atlas's own mark for a breakthrough, one segment per milestone, as a tunnel.
      if (uWarp > 0.001) {
        float lr = log(max(rq, 1e-4))*2.6 - uTravel;
        float idx = floor(lr), f = fract(lr);
        float ha = h11(idx), hb = h11(idx + 17.3);
        float nseg = 3.0 + floor(ha*6.0);
        float aa = ang/TAU + 0.5 + hb + uTime*0.03*(hb - 0.5);
        float sa = fract(aa*nseg);
        float gap = smoothstep(0.0, 0.035, sa)*smoothstep(1.0, 0.965, sa);
        float w = fwidth(lr)*1.2 + 0.012;
        float line = 1.0 - smoothstep(w*0.4, w, abs(f - 0.5));
        float soft = exp(-abs(f - 0.5)*22.0)*0.10;
        float stt = h11(idx*7.1 + floor(aa*nseg));
        vec3 rc = stt < 0.15 + uHeat*0.85 ? GOLD : vec3(1.0, 0.56, 0.16);
        float fade = smoothstep(0.02, 0.16, rq)*(1.0 - smoothstep(1.4, 3.5, rq));
        col += rc*(line + soft)*gap*uWarp*fade*zen*(0.55 + 0.6*ha);
      }

      // The brightest thing in the sky is not on the chart.
      float coreL = uCore*(0.0009/(rq*rq + 0.00006) + exp(-rq*5.0)*0.30);
      float rays = pow(fbm(vec2(cos(ang), sin(ang))*3.0 + uTime*0.25), 3.0)*exp(-rq*1.8)*uCore*uWarp*1.4;
      col += GOLD*(min(coreL, 6.0) + rays)*zen;

      // The horizon: light piles up on its edge, and nothing comes back from inside.
      if (uHorizon > 0.0) {
        float rh = uHorizon;
        float d = rq - rh;
        float w = rh*0.02 + 0.0012;
        float lrr = log(max(rq/rh, 1e-3));
        float a2 = ang + lrr*2.2 - uTime*0.35;
        float sw = fbm(vec2(cos(a2), sin(a2))*2.6 + lrr*5.0);
        float dop = 0.62 + 0.38*sin(ang + uTime*0.22);
        vec3 disk = mix(vec3(1.0, 0.46, 0.12), GOLD, sw*sw)*exp(-max(d, 0.0)/(rh*0.85))*sw*sw*2.8*dop;
        vec3 ring = GOLD*exp(-abs(d)/w)*3.6*dop;
        float outside = smoothstep(-w, w*0.5, d);
        col = (col + disk)*outside + ring;
      }
    }
  }
  // Engine light from below.
  col += AMBER*uThrust*flick*0.085*pow(clamp(0.5 - uv.y*0.5, 0.0, 1.0), 2.6);
  o = vec4(col, 1.0);
}
`;

// One breakthrough: a point of light far off, a ring of milestones close to; a pie on paper.
export const STAR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aA; // u, v, log10 height, rho at which it is lit
layout(location=2) in vec4 aB; // glow, milestones, statuses in base 3, seed (+2 when complete)
uniform float uL, uPitch, uTanHalf, uAspect, uS, uPxNdc, uWarp, uFlat, uSize, uLoupe, uFlatSize;
uniform vec2 uShake, uFlatScale, uFlatOff, uPointer;
out vec2 vC;
out vec4 vB;
out float vE;
out float vPx;
out float vFade;
out float vStretch;
void main(){
  vec2 ndc;
  float e = 0.0, sizePx, fade = 1.0, stretch = 1.0;
  vec2 axis = vec2(0.0, 1.0);
  float n = aB.y;
  if (uFlat > 0.5) {
    ndc = aA.xy*uFlatScale + uFlatOff;
    sizePx = uSize*uFlatSize*(1.08 + 0.03*n);
  } else {
    float rho = pow(10.0, uL - aA.z);
    vec3 rel = vec3(aA.x*uS, 1.0 - rho, -aA.y*uS);
    float sp = sin(uPitch), cp = cos(uPitch);
    float yc = rel.y*cp + rel.z*sp;
    float zc = rel.y*sp - rel.z*cp;
    if (zc < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    ndc = vec2(rel.x/uAspect, yc)/(zc*uTanHalf) - vec2(uShake.x/uAspect, uShake.y);
    e = smoothstep(0.3*aA.w, aA.w, rho);
    float g = min(1.0/max(1.0 - rho, 0.04), 16.0);
    sizePx = uSize*(4.3 + 0.4*n)*(1.0 + (g - 1.0)*0.9)*(1.0 + (1.5 - 0.8*uWarp)*e);
    fade = 1.0 - smoothstep(0.9, 0.995, rho);
    vec2 rad = vec2(ndc.x*uAspect, ndc.y);
    float rl = length(rad);
    if (rl > 1e-4) axis = rad/rl;
    stretch = 1.0 + uWarp*e*4.5;
  }
  // A loupe under the pointer.
  vec2 dp = (ndc - uPointer)*vec2(uAspect, 1.0);
  sizePx *= 1.0 + (uFlat > 0.5 ? 4.0 : 2.6)*uLoupe*exp(-dot(dp, dp)/(uFlat > 0.5 ? 0.0035 : 0.0045));
  vec2 tang = vec2(-axis.y, axis.x);
  vec2 off = (tang*aCorner.x/sqrt(stretch) + axis*aCorner.y*stretch)*sizePx*uPxNdc;
  off.x /= uAspect;
  gl_Position = vec4(ndc + off, 0.0, 1.0);
  vC = aCorner; vB = aB; vE = e; vPx = sizePx; vFade = fade; vStretch = stretch;
}
`;

export const STAR_FS = `#version 300 es
precision highp float;
in vec2 vC;
in vec4 vB;
in float vE;
in float vPx;
in float vFade;
in float vStretch;
uniform float uFlat, uAlpha, uTime;
out vec4 o;
${COMMON}
const vec3 INK = vec3(0.114, 0.125, 0.153);
const vec3 P_AMBER = vec3(0.72, 0.44, 0.05);
const vec3 P_GREY = vec3(0.80, 0.79, 0.76);
float statusAt(float code, int i){
  int c = int(code + 0.5);
  for (int k = 0; k < 11; k++) { if (k >= i) break; c /= 3; }
  return float(c - (c/3)*3);
}
void main(){
  float r = length(vC);
  float n = max(vB.y, 1.0);
  float a = fract(atan(vC.x, vC.y)/TAU + 1.0);
  float seg = floor(a*n);
  float st = statusAt(vB.z, int(seg));
  float sa = fract(a*n);
  float gapPx = (min(sa, 1.0 - sa)/n)*TAU*r*vPx;
  float solid = step(1.5, vB.w);
  float aa = 1.4/vPx;
  if (uFlat > 0.5) {
    float alpha = 1.0 - smoothstep(0.84 - aa, 0.84 + aa, r);
    vec3 c = st > 1.5 ? INK : (st > 0.5 ? P_AMBER : P_GREY);
    float open = smoothstep(9.0, 15.0, vPx)*(1.0 - solid);
    alpha *= mix(1.0, smoothstep(0.46 - aa, 0.46 + aa, r), open);
    if (n > 1.5) alpha *= mix(1.0, smoothstep(0.5, 1.4, gapPx), open);
    o = vec4(c, alpha*uAlpha);
    return;
  }
  float glow = vB.x;
  float seed = fract(vB.w);
  vec3 base = mix(vec3(0.52, 0.60, 0.78), AMBER, smoothstep(0.0, 0.5, glow));
  base = mix(base, GOLD, smoothstep(0.5, 1.0, glow));
  vec3 hot = mix(base, GOLD, vE);
  float tw = 0.86 + 0.14*sin(uTime*(1.0 + seed*2.0) + seed*40.0);
  float inten = (0.5 + 0.6*glow)*tw*(1.0 + 4.0*vE);
  float ringVis = smoothstep(15.0, 32.0, vPx)*(1.0 - smoothstep(1.15, 1.9, vStretch));
  float core = exp(-r*r*mix(26.0, 60.0, ringVis));
  float halo = exp(-r*3.4)*0.2;
  // The ring keeps a fine line however near the star comes.
  float rw = clamp(2.6/vPx, 0.012, 0.055);
  float ring = 1.0 - smoothstep(rw - aa, rw + aa, abs(r - 0.56));
  float near = min(1.0, 64.0/vPx);
  if (n > 1.5 && solid < 0.5) ring *= smoothstep(0.8, 2.2, gapPx);
  // Milestones are met in turn as the star is reached.
  float now = (seg + 0.5)/n < vE*1.08 ? 2.0 : st;
  vec3 rc = now > 1.5 ? GOLD : (now > 0.5 ? AMBER : vec3(0.34, 0.42, 0.60));
  float ri = now > 1.5 ? 1.7 : (now > 0.5 ? 1.15 : 0.6);
  vec3 col = hot*(core*1.6 + halo)*inten*near*near + rc*ring*ri*ringVis*(0.55 + 0.45*near);
  col *= smoothstep(1.0, 0.78, r);
  o = vec4(col*uAlpha*vFade, 1.0);
}
`;

// Figure lines: stars of one field. They mean "same field" and nothing more.
export const LINE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aA;
uniform float uL, uPitch, uTanHalf, uAspect, uS, uFlat;
uniform vec2 uShake, uFlatScale, uFlatOff;
out float vE;
void main(){
  if (uFlat > 0.5) {
    gl_Position = vec4(aA.xy*uFlatScale + uFlatOff, 0.0, 1.0);
    vE = 0.0;
    return;
  }
  float rho = pow(10.0, uL - aA.z);
  vec3 rel = vec3(aA.x*uS, 1.0 - rho, -aA.y*uS);
  float sp = sin(uPitch), cp = cos(uPitch);
  float yc = rel.y*cp + rel.z*sp;
  float zc = rel.y*sp - rel.z*cp;
  vec2 xy = vec2(rel.x/(uAspect*uTanHalf), yc/uTanHalf) - vec2(uShake.x/uAspect, uShake.y)*zc;
  gl_Position = vec4(xy, 0.0, zc);
  vE = smoothstep(0.3*aA.w, aA.w, rho);
}
`;

export const LINE_FS = `#version 300 es
precision highp float;
in float vE;
uniform float uFlat, uAlpha;
out vec4 o;
void main(){
  if (uFlat > 0.5) { o = vec4(0.114, 0.125, 0.153, 0.2*uAlpha); return; }
  o = vec4(vec3(0.50, 0.70, 1.0)*0.16*uAlpha*(1.0 - vE), 1.0);
}
`;

// Dust near the camera: nothing at rest, streaks at speed.
export const DUST_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aS;
uniform float uTravel, uStreak, uTanHalf, uAspect, uPxNdc, uSize;
uniform vec2 uShake;
out float vA;
out vec2 vC;
out float vTone;
void main(){
  float z = fract(aS.z - uTravel*(0.5 + 0.9*aS.w));
  float depth = mix(0.5, 30.0, z);
  float ang = aS.x*6.2831853;
  float rad = 0.7 + aS.y*9.0;
  vec2 xy = vec2(cos(ang), sin(ang))*rad;
  vec2 p0 = xy/(depth*uTanHalf);
  vec2 p1 = xy/((depth + uStreak*(0.5 + depth*0.3))*uTanHalf);
  vec2 d = p0 - p1;
  float len = length(d);
  vec2 ax = len > 1e-5 ? d/len : vec2(0.0, 1.0);
  vec2 tg = vec2(-ax.y, ax.x);
  float w = uSize*(0.5 + 0.9*(1.0 - z))*uPxNdc;
  vec2 p = mix(p1, p0, aCorner.y*0.5 + 0.5) + tg*aCorner.x*w + ax*aCorner.y*w;
  p.x /= uAspect;
  p -= vec2(uShake.x/uAspect, uShake.y);
  gl_Position = vec4(p, 0.0, 1.0);
  vA = smoothstep(1.0, 0.7, z)*smoothstep(0.0, 0.1, z);
  vC = aCorner;
  vTone = aS.w;
}
`;

export const DUST_FS = `#version 300 es
precision highp float;
in float vA;
in vec2 vC;
in float vTone;
uniform float uAlpha;
out vec4 o;
void main(){
  float s = exp(-vC.x*vC.x*3.5)*smoothstep(-1.0, 0.9, vC.y);
  vec3 c = mix(vec3(1.0, 0.58, 0.20), vec3(1.0, 0.92, 0.72), vTone*vTone);
  o = vec4(c*s*vA*uAlpha, 1.0);
}
`;

// Bloom: halve and blur on the way down, add back on the way up.
export const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThreshold;
void main(){
  vec3 s = texture(uTex, vUv).rgb*4.0;
  s += texture(uTex, vUv + uTexel*vec2(-1.0, -1.0)).rgb;
  s += texture(uTex, vUv + uTexel*vec2(1.0, -1.0)).rgb;
  s += texture(uTex, vUv + uTexel*vec2(-1.0, 1.0)).rgb;
  s += texture(uTex, vUv + uTexel*vec2(1.0, 1.0)).rgb;
  s /= 8.0;
  if (uThreshold > 0.0) {
    float br = max(s.r, max(s.g, s.b));
    s *= max(br - uThreshold, 0.0)/max(br, 1e-4);
  }
  o = vec4(s, 1.0);
}
`;

export const UP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uGain;
void main(){
  vec3 s = texture(uTex, vUv + uTexel*vec2(-2.0, 0.0)).rgb;
  s += texture(uTex, vUv + uTexel*vec2(2.0, 0.0)).rgb;
  s += texture(uTex, vUv + uTexel*vec2(0.0, -2.0)).rgb;
  s += texture(uTex, vUv + uTexel*vec2(0.0, 2.0)).rgb;
  s += texture(uTex, vUv + uTexel*vec2(-1.0, 1.0)).rgb*2.0;
  s += texture(uTex, vUv + uTexel*vec2(1.0, 1.0)).rgb*2.0;
  s += texture(uTex, vUv + uTexel*vec2(-1.0, -1.0)).rgb*2.0;
  s += texture(uTex, vUv + uTexel*vec2(1.0, -1.0)).rgb*2.0;
  o = vec4(s/12.0*uGain, 1.0);
}
`;

// The lens: bloom, colour fringes at speed, a soft shoulder, grain, and at the end, the page.
export const FINAL_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uScene, uBloom;
uniform vec2 uRes;
uniform float uBloomAmt, uAberr, uTime, uFlood, uGrain, uHaze;
${COMMON}
void main(){
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec2 off = c*r2*uAberr*4.0;
  // Hot air off the engine: the lower part of the view shimmers.
  vec2 uv = vUv;
  if (uHaze > 0.0) {
    float low = pow(1.0 - vUv.y, 2.2);
    uv.x += (vnoise(vUv*vec2(46.0, 15.0) + vec2(0.0, -uTime*7.0)) - 0.5)*0.0075*uHaze*low;
    uv.y += (vnoise(vUv*vec2(31.0, 22.0) + vec2(4.0, -uTime*9.0)) - 0.5)*0.004*uHaze*low;
  }
  vec3 col = vec3(texture(uScene, uv + off).r, texture(uScene, uv).g, texture(uScene, uv - off).b);
  vec3 bl = vec3(texture(uBloom, vUv + off*1.5).r, texture(uBloom, vUv).g, texture(uBloom, vUv - off*1.5).b);
  col += bl*uBloomAmt;
  col = 1.0 - exp(-col*1.2);
  col *= 1.0 - 0.42*smoothstep(0.12, 0.55, r2);
  col += (h21(gl_FragCoord.xy + fract(uTime)*vec2(113.0, 71.0)) - 0.5)*uGrain;
  if (uFlood > 0.0) {
    float len = length(c*vec2(uRes.x/uRes.y, 1.0));
    float rf = uFlood*1.5;
    float f = 1.0 - smoothstep(rf - 0.3, rf, len);
    col += GOLD*exp(-abs(len - rf)*9.0)*1.2*(1.0 - uFlood);
    col = mix(col, PAPER, f);
  }
  o = vec4(col, 1.0);
}
`;
