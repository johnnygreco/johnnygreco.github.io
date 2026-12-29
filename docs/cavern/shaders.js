// What the graphics chip is told. Everything is drawn in the light's own units and only turned into colours at the very end.
const HEAD =
  "#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler2DShadow; precision highp samplerCubeShadow; precision highp samplerCube; precision highp sampler3D;\n";
/// How many lights and how many mirrors a room can have.
export const NL = 8;
const NP = 8;
const COMMON = `
const float PI = 3.14159265;
float sat(float x) { return clamp(x, 0., 1.); }
float grey(vec3 c) { return dot(c, vec3(.3, .52, .18)); }
float ggx(float a, float nh) {
  float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  return a2 / (PI * d * d);
}
float hash(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
      mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) { return noise(p) * .55 + noise(p * 2.13 + 7.1) * .28 + noise(p * 4.41 + 3.7) * .17; }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec2 octa(vec3 d) {
  d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 p = d.xy;
  if (d.z < 0.) p = (1. - abs(p.yx)) * vec2(p.x < 0. ? -1. : 1., p.y < 0. ? -1. : 1.);
  return p * .5 + .5;
}
vec3 unocta(vec2 e) {
  e = e * 2. - 1.;
  vec3 v = vec3(e, 1. - abs(e.x) - abs(e.y));
  if (v.z < 0.) v.xy = (1. - abs(v.yx)) * vec2(v.x < 0. ? -1. : 1., v.y < 0. ? -1. : 1.);
  return normalize(v);
}
// brightness is squeezed below one while edges are smoothed, or a bright thing would have jagged ones
vec3 squeeze(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
vec3 unsqueeze(vec3 c) { return c / max(1. - max(c.r, max(c.g, c.b)), .002); }
`;
const LIGHTS = `
uniform vec3 uEye;
uniform float uTime, uGain, uHaze;
uniform int uLights;
uniform vec4 uLPos[${NL}], uLCol[${NL}], uLDir[${NL}], uLMore[${NL}];
uniform samplerCubeShadow uCube0, uCube1;
uniform sampler2DShadow uFlat0, uFlat1;
uniform sampler2D uRaw0, uRaw1;
uniform mat4 uFlatM[2];
uniform vec4 uFlatK[2];
const vec2 DISK[12] = vec2[12](vec2(-.840, -.074), vec2(.962, -.195), vec2(.185, -.893), vec2(.519, .767),
  vec2(-.696, .457), vec2(-.326, -.406), vec2(-.203, .621), vec2(.473, -.480), vec2(.507, .064), vec2(.896, .412),
  vec2(-.322, -.933), vec2(-.092, .120));
const float CN = .06, CF = 48.;
float cubed(samplerCubeShadow s, vec3 v, float soft, float turn) {
  vec3 a = abs(v);
  vec3 t = normalize(a.y > .9 * max(a.x, a.z) ? cross(v, vec3(1, 0, 0)) : cross(v, vec3(0, 1, 0))),
       b = normalize(cross(v, t));
  float c = cos(turn), n = sin(turn), sum = 0.;
  for (int i = 0; i < 12; i++) {
    if (i == 4 && (sum < .01 || sum > 3.99)) return sum / 4.;
    vec2 q = vec2(DISK[i].x * c - DISK[i].y * n, DISK[i].x * n + DISK[i].y * c) * soft;
    vec3 d = v + t * q.x + b * q.y, e = abs(d);
    float z = max(e.x, max(e.y, e.z)) - .012;
    sum += texture(s, vec4(d, ((CF + CN) - 2. * CF * CN / z) / (CF - CN) * .5 + .5));
  }
  return sum / 12.;
}
float flats(sampler2DShadow s, sampler2D raw, vec3 p, int k, float size, float turn) {
  vec4 q = uFlatM[k] * vec4(p, 1.);
  vec3 c = q.xyz / q.w * .5 + .5;
  if (q.w <= 0. || any(lessThan(c.xy, vec2(.002))) || any(greaterThan(c.xy, vec2(.998)))) return 1.;
  float n = uFlatK[k].x, f = uFlatK[k].y, wide = uFlatK[k].z, cs = cos(turn), sn = sin(turn);
  bool sun = uFlatK[k].w > 0.;
  float z = sun ? c.z * (f - n) + n : q.w, hold = 0., held = 0.;
  // how far off is what stands in the way? the further, the softer the edge
  for (int i = 0; i < 6; i++) {
    vec2 o = DISK[i * 2];
    o = vec2(o.x * cs - o.y * sn, o.x * sn + o.y * cs) * (sun ? .008 : min(size * 1.1 / (wide * z), .03));
    float d = texture(raw, c.xy + o).r, b = sun ? d * (f - n) + n : 2. * f * n / (f + n - (d * 2. - 1.) * (f - n));
    if (b < z - .05) {
      hold += b;
      held += 1.;
    }
  }
  if (held < .5) return 1.;
  hold /= held;
  float edge = sun ? clamp((z - hold) * .012 / wide, .0004, .01)
                   : clamp(size * (z - hold) / hold / (wide * z) * .6, .0006, .03),
        sum = 0.;
  for (int i = 0; i < 12; i++) {
    if (i == 4 && (sum < .01 || sum > 3.99)) return sum / 4.;
    vec2 o = vec2(DISK[i].x * cs - DISK[i].y * sn, DISK[i].x * sn + DISK[i].y * cs) * edge;
    sum += texture(s, vec3(c.xy + o, c.z));
  }
  return sum / 12.;
}
/// How much of light i arrives at p, and from where.
vec3 arrive(int i, vec3 p, vec3 g, float turn, out vec3 l, out float wide) {
  vec4 P = uLPos[i], C = uLCol[i], D = uLDir[i], M = uLMore[i];
  vec3 v = P.xyz - p;
  float q = dot(v, v), far = sqrt(q), k = M.w > .5 ? 0. : 1. / (q + .04);
  l = v / far;
  wide = C.w / far;
  if (P.w > 1.5) {
    l = -D.xyz;
    k = D.w < 0. && p.z > D.w ? 0. : 1.;
    wide = .01;
  } else if (P.w > .5)
    k *= smoothstep(D.w, M.x, -dot(l, D.xyz));
  if (k * max(C.r, max(C.g, C.b)) < .0004 || dot(g, l) < -.55) return vec3(0);
  int s = int(M.y);
  float e = 1.;
  float nl = dot(g, l);
  // the moon grazes the snow, and a mound of it is made of flat pieces: near where its light runs out they would shade themselves
  if (s >= 0 && nl > -.06) {
    vec3 a = p + g * .012, b = p + g * (P.w > 1.5 && D.w >= 0. ? .03 + .15 * smoothstep(.45, .02, nl) : .03);
    if (s == 0)
      e = cubed(uCube0, a - P.xyz, C.w * .35 + .004 * far, turn);
    else if (s == 1)
      e = cubed(uCube1, a - P.xyz, C.w * .35 + .004 * far, turn);
    else if (s == 2)
      e = flats(uFlat0, uRaw0, b, 0, C.w, turn);
    else
      e = flats(uFlat1, uRaw1, b, 1, C.w, turn);
    e = mix(.35, e, smoothstep(-.06, .04, nl));
  } else if (s >= 0)
    e = .35;
  return C.rgb * k * e;
}
/// Light caught by the air on the way here, from every lamp that has a halo.
vec3 halo(vec3 p) {
  vec3 d = p - uEye, sum = vec3(0);
  float T = length(d);
  d /= T;
  for (int i = 0; i < uLights; i++) {
    float a = uLMore[i].z;
    if (a <= 0. || uLPos[i].w > .5) continue;
    vec3 v = uLPos[i].xyz - uEye;
    float b = dot(v, d), h = sqrt(max(dot(v, v) - b * b, .0009)) + uLCol[i].w * .5;
    sum += uLCol[i].rgb * a * (atan((T - b) / h) + atan(b / h)) / h;
  }
  return sum * uHaze / (4. * PI);
}
`;
// ---- the room itself, and everything that moves in it -----------------------------------------------------------------
const SOLID_V = `
uniform mat4 uVP;
uniform vec3 uLo;
uniform float uSpan;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aNrm;
layout(location = 2) in vec4 aLit;
layout(location = 3) in vec3 aDir;
layout(location = 4) in vec2 aMore;
#ifdef MOVES
uniform mat4 uAt;
uniform vec4 uSix[6];
#endif
uniform mat4 uNow, uWas, uWasAt;
out vec3 vP, vN, vNow, vWas, vQ;
out vec4 vE, vD, vT;
void main() {
  vec3 p = uLo + aPos * uSpan, n = unocta(aNrm);
#ifdef MOVES
  p = (uAt * vec4(p, 1)).xyz;
  mat3 m = mat3(uAt);
  n = normalize(m * n / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])));
  vec3 q = n * n;
  vec4 e = q.x * (n.x > 0. ? uSix[0] : uSix[1]) + q.y * (n.y > 0. ? uSix[2] : uSix[3]) +
           q.z * (n.z > 0. ? uSix[4] : uSix[5]);
  vE = e;
  vec3 g = vec3(grey(uSix[0].rgb) - grey(uSix[1].rgb), grey(uSix[2].rgb) - grey(uSix[3].rgb),
    grey(uSix[4].rgb) - grey(uSix[5].rgb));
  vD = vec4(g / max(length(g), .001) * .5, aLit.a);
  vT = vec4(pow(aLit.rgb, vec3(2.2)), 1);
#else
  vE = vec4(aLit.rgb * exp2(aLit.a * 255. - 128.), aMore.x > 0. ? 8. * exp2((aMore.x * 255. - 255.) / 16.) : 0.);
  vD = vec4(aDir * 127. / 124., aMore.y);
  vT = vec4(1);
#endif
  vQ = uLo + aPos * uSpan;
  vP = p;
  vN = n;
  gl_Position = uVP * vec4(p, 1);
  vNow = (uNow * vec4(p, 1)).xyw;
#ifdef MOVES
  vWas = (uWas * uWasAt * vec4(uLo + aPos * uSpan, 1)).xyw;
#else
  vWas = (uWas * vec4(p, 1)).xyw;
#endif
}
`;
const SOLID_F = `
${LIGHTS}
in vec3 vP, vN, vNow, vWas, vQ;
in vec4 vE, vD, vT;
layout(location = 0) out vec4 oC;
#ifndef BARE
layout(location = 1) out vec2 oV;
#endif
uniform float uTurn;
uniform sampler3D uBump, uFbm;
uniform sampler2DArray uCol, uNrm;
uniform sampler2D uEnv;
uniform int uProbes;
uniform vec4 uProbe[${NP}];
uniform vec3 uBoxLo[${NP}], uBoxHi[${NP}];
uniform float uEnvK;
uniform vec4 uSkin, uMat, uTop, uWear, uGrime, uTint, uSheen;
uniform vec3 uEmit, uFlare;
uniform vec4 uPlain, uStain, uFade;
// where each roughness of a reflection is kept: left edge and size, in texels of a row 318 wide
vec3 envAt(int k, vec3 r, float rough) {
  float m = clamp(rough * 5., 0., 4.);
  int a = int(m);
  vec2 size = vec2(textureSize(uEnv, 0)), e = octa(r);
  vec3 c[2];
  for (int j = 0; j < 2; j++) {
    int q = min(a + j, 4);
    float w = q == 0 ? 128. : q == 1 ? 64. : 32., x = q == 0 ? 2. : q == 1 ? 134. : 202. + float(q - 2) * 36.;
    c[j] = texture(uEnv, (vec2(x, float(k) * 132. + 2.) + e * w) / size).rgb;
  }
  return mix(c[0], c[1], m - float(a));
}
/// Which way it lies from mirror k to what is seen in it from p along r: the walls round a mirror are taken for a box.
vec3 boxed(int k, vec3 p, vec3 r, vec3 inv) {
  vec3 t = max((uBoxHi[k] - p) * inv, (uBoxLo[k] - p) * inv);
  return normalize(p + r * max(min(t.x, min(t.y, t.z)), .2) - uProbe[k].xyz);
}
/// What is mirrored is mostly as dark as the place it is mirrored in: lum against what the probe itself got.
vec3 mirror(vec3 p, vec3 r, float rough, float lum) {
  int a = 0, b = 0;
  float da = 1e9, db = 1e9;
  for (int i = 0; i < uProbes; i++) {
    vec3 v = uProbe[i].xyz - p;
    float d = dot(v, v);
    if (d < da) {
      db = da;
      b = a;
      da = d;
      a = i;
    } else if (d < db) {
      db = d;
      b = i;
    }
  }
  vec3 inv = 1. / (r + vec3(1e-5));
  vec3 c = envAt(a, boxed(a, p, r, inv), rough) * mix(1., clamp(lum / max(uProbe[a].w, .003), 0., 1.7), .7);
  float k = db > 1e8 ? 0. : .5 * pow(da / db, 3.);
  if (k > .01)
    c = mix(c, envAt(b, boxed(b, p, r, inv), rough) * mix(1., clamp(lum / max(uProbe[b].w, .003), 0., 1.7), .7), k);
  return c;
}
// what a thing is made of goes where the thing goes: on what moves, everything is looked up as the thing itself knows it
#ifdef MOVES
uniform mat4 uAt;
uniform int uStitch;
mat3 M;
#define P vQ
#define INTO(v) ((v) * M)
#define BACK(v) (M * (v))
#else
uniform vec3 uWorld;
#define P (vP + uWorld)
#define INTO(v) (v)
#define BACK(v) (v)
#endif
struct Skin {
  vec3 a;
  float r;
  vec3 n;
  vec3 mask;
};
#ifdef MOVES
#ifndef ICE
/// The eyes on the wizard's robe and the moon on his hat, thread by thread, as film/evil/figures.blood has them.
void over(inout vec4 c, float d, vec3 ink, float px) {
  float k = smoothstep(px, -px, d);
  c = mix(c, vec4(ink, 1), k);
}
void stitched(inout Skin s, inout float metal, inout vec3 lit) {
  vec3 p = vQ;
  float px = max(length(fwidth(p.xy)) * .7, 1e-5), front = smoothstep(0., .03, p.z);
  vec4 c = vec4(0);
  if (uStitch == 1) {
    s.a *= mix(vec3(.022, .31, .34), vec3(.30, .55, .62), smoothstep(-.34, -.50, p.y) * .7);
    vec2 to = normalize(INTO(uEye - vP)).xy * vec2(.110, .062);
    float hot = max(uFlare.r - 1.6, 0.) * .42;
    for (int i = 0; i < 4; i++) {
      vec2 e = i == 0   ? vec2(-.172, .170)
               : i == 1 ? vec2(.158, .170)
               : i == 2 ? vec2(-.178, -.205)
                        : vec2(.166, -.205),
           q = p.xy - e;
      if (abs(q.x) > .19 || abs(q.y) > .19) continue;
      const vec3 ink = vec3(.010, .010, .016);
      over(c, max(abs(q.x + .005) - .150, abs(q.y - .112 + q.x * q.x * 2.5) / sqrt(1. + 25. * q.x * q.x) - .0085),
        ink, px);
      float w = q.x / .148, edge = (abs(q.y) - .071 * (1. - w * w)) / sqrt(1. + .92 * w * w), lid = edge + .0050;
      over(c, max(edge - .0085, abs(q.x) - .154), ink, px);
      over(c, lid, vec3(.82, .84, .84), px);
      // they follow whoever looks, and burn when the scepter does
      q -= to;
      over(c, max(length(q) - .060, lid), ink, px);
      float iris = max(length(q - vec2(-.019, .017)) - .021, lid);
      over(c, iris, vec3(.86, .22, .80), px);
      lit += vec3(1., .16, .86) * smoothstep(px, -px, iris) * front * hot;
      lit += vec3(.30, .03, .27) * exp(-max(length(q) - .02, 0.) * 34.) * step(lid, 0.) * front * hot;
    }
  } else {
    s.a *= mix(vec3(.020, .27, .30), vec3(.010, .09, .12), smoothstep(.622, .612, p.y - p.z * .10));
    vec2 q = p.xy - vec2(.016, .735);
    const vec3 tin = vec3(.62, .66, .72);
    over(c, max(length(q) - .036, .030 - length(q - vec2(.017, .010))), tin, px);
    over(c, (abs(q.x - .012) + abs(q.y - .012) - .013) * .707, tin, px);
    over(c, (abs(p.x + .020) + abs(p.y - .815) - .013) * .707, tin, px);
  }
  c.a *= front;
  if (c.a <= 0.) return;
  float far = length(vP - uEye), near = smoothstep(4., 1., far), t = p.x * .7 + p.y;
  vec3 thread = c.rgb;
  // satin stitches lie side by side and shine along their length
  s.a = mix(s.a, thread * (1. - .16 * near * (.5 + .5 * sin(t * 900. + 1.))), c.a);
  s.r = mix(s.r, .46, c.a);
  s.n = normalize(s.n + vec3(.57, .82, 0) * cos(t * 900.) * .30 * near * c.a);
  if (uStitch == 2) metal = max(metal, .8 * c.a);
}
#endif
#endif
vec4 pick(vec2 uv, vec2 dx, vec2 dy) { return textureGrad(uCol, vec3(uv, uSkin.x), dx, dy); }
Skin dressed(vec3 p, vec3 N) {
  Skin s;
  s.a = uTint.rgb * vT.rgb;
  s.r = uMat.x;
  s.n = N;
  s.mask = vec3(0);
  if (uSkin.x < 0.) return s;
  vec3 w = pow(abs(N), vec3(5.));
  w /= w.x + w.y + w.z;
  vec3 q = p * uSkin.y, dx = dFdx(q), dy = dFdy(q), a = vec3(0), t = vec3(0);
  float r = 0.;
  if (w.x > .02) {
    vec4 c = pick(q.zy, dx.zy, dy.zy);
    vec2 b = textureGrad(uNrm, vec3(q.zy, uSkin.x), dx.zy, dy.zy).rg * 2. - 1.;
    a += c.rgb * w.x;
    r += c.a * w.x;
    t += vec3(0, -b.y, b.x) * w.x;
  }
  if (w.y > .02) {
    vec4 c = pick(q.xz, dx.xz, dy.xz);
    vec2 b = textureGrad(uNrm, vec3(q.xz, uSkin.x), dx.xz, dy.xz).rg * 2. - 1.;
    a += c.rgb * w.y;
    r += c.a * w.y;
    t += vec3(b.x, 0, -b.y) * w.y;
  }
  if (w.z > .02) {
    vec4 c = pick(q.xy, dx.xy, dy.xy);
    vec2 b = textureGrad(uNrm, vec3(q.xy, uSkin.x), dx.xy, dy.xy).rg * 2. - 1.;
    a += c.rgb * w.z;
    r += c.a * w.z;
    t += vec3(b.x, -b.y, 0) * w.z;
  }
  // close to, the same picture again much smaller keeps the surface from going smooth
  float far = length(vP - uEye), near = smoothstep(3.2, .7, far) * uSkin.w;
  if (near > .01) {
    vec2 u = w.x > .5 ? q.zy : w.y > .5 ? q.xz : q.xy;
    vec3 b = texture(uNrm, vec3(u * 6.7, uSkin.x)).rgb;
    vec2 f = (b.rg * 2. - 1.) * near * .55;
    t += w.x > .5 ? vec3(0, -f.y, f.x) : w.y > .5 ? vec3(f.x, 0, -f.y) : vec3(f, 0);
    a *= 1. + (b.r - .5) * near * .22;
    r *= 1. + (b.g - .5) * near * .4;
  }
#ifdef ICE
  s.mask = sqrt(a);
#else
  if (uPlain.z > 0.) a = mix(a, textureLod(uCol, vec3(.5, .5, uSkin.x), 9.).rgb, uPlain.z);
  s.a *= a;
#endif
  s.r *= r;
  s.n = normalize(N + t * uSkin.z);
  return s;
}
float vis(float a, float nv, float nl) {
  float a2 = a * a;
  return .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2) + 1e-4);
}
vec2 brdf(float r, float nv) {
  vec4 q = r * vec4(-1, -.0275, -.572, .022) + vec4(1, .0425, 1.04, -.04);
  float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y;
  return vec2(-1.04, 1.04) * a + q.zw;
}
void main() {
  vec3 N = normalize(vN), V = uEye - vP;
  float far = length(V);
  V /= far;
  if (dot(N, V) < -.2) N = -N;
#ifdef MOVES
  M = mat3(normalize(uAt[0].xyz), normalize(uAt[1].xyz), normalize(uAt[2].xyz));
#endif
  vec3 Q = INTO(N);
  Skin s = dressed(P, Q);
  float open = vD.w, metal = uMat.y, turn = (grain(gl_FragCoord.xy) + uTurn) * 6.283;
  float n1 = uWear.z > 0. ? texture(uFbm, P * uWear.z / 12.).r : .5;
  s.a *= 1. + (n1 - .5) * uWear.x * 1.6;
  s.r *= 1. + (n1 - .5) * uWear.w;
#if defined(MOVES) && !defined(ICE)
  vec3 lit = vec3(0);
  if (uStitch > 0) stitched(s, metal, lit);
#endif
  s.n = BACK(s.n);
  if (uWear.y > 0.) {
    vec3 g = texture(uBump, P * uWear.z / 6.).rgb * 2. - 1.;
    s.n = normalize(s.n - BACK(g) * uWear.y * smoothstep(9., 1., far));
  }
#ifdef ICE
  // clear in some places and milky in others, and seen into: the same cracks again further down, fainter and bluer
  float clear = 1.;
  if (uSkin.x >= 0.) {
    float body = texture(uFbm, P * .083).r * .55 + texture(uFbm, P * .29 + .37).r * .45,
          milk = smoothstep(.47, .66, body + (n1 - .5) * .10);
    clear = 1. - milk;
    vec3 in_ = INTO(refract(-V, s.n, 1. / 1.31)), w = abs(Q);
    float deep = 0., deeper = 0.;
    if (clear > .02 && far < 14.) {
      for (int i = 0; i < 3; i++) {
        float d = i == 0 ? .035 : i == 1 ? .10 : .22;
        vec3 q = (P + in_ * d) * uSkin.y * (i == 0 ? 1. : i == 1 ? 1.31 : .83) + float(i) * .37;
        vec2 u = w.x > max(w.y, w.z) ? q.zy : w.y > w.z ? q.xz : q.xy;
        vec2 c = sqrt(texture(uCol, vec3(u, uSkin.x)).rg);
        if (i == 0)
          deep = c.r + c.g * .5;
        else
          deeper += (c.r + c.g * .4) * (i == 1 ? .6 : .35);
      }
    }
    vec3 a = mix(vec3(.085, .30, .42), vec3(.30, .58, .68), smoothstep(.28, .52, body));
    a += clear * (deep * vec3(.16, .30, .34) + deeper * vec3(.05, .17, .22));
    a = mix(a, vec3(.66, .82, .88), milk * .75);
    a = mix(a, vec3(.80, .91, .95), clamp(s.mask.r * .85 + s.mask.g * .35 + s.mask.b * .10, 0., .9));
    s.a = a * uTint.rgb * vT.rgb;
    s.r = clamp(s.r + s.mask.b * .25 + milk * .16, .05, 1.);
  }
#endif
  // rust, or soot, or whatever else gets onto a thing with time
  if (uStain.w > 0.) {
    float k = smoothstep(
                .50, .66, texture(uFbm, P * .47 + .2).r * .6 + texture(uFbm, P * 2.1).r * .4 + (1. - open) * .12) *
              uStain.w;
    s.a = mix(s.a, uStain.rgb, k);
    s.r = mix(s.r, .92, k);
    metal *= 1. - k * .85;
  }
  // grime where air does not get to, and frost or snow on whatever faces up
  s.a *= mix(uGrime.rgb * 2.2, vec3(1), mix(1., smoothstep(.05, .75, open), uGrime.w));
  float top = uTop.w <= 0. ? 0.
                           : uTop.w *
                               smoothstep(uPlain.x - .16, uPlain.x + .16,
                                 N.y + (texture(uFbm, P * .2583).r - .5) * .55 + (s.n.y - N.y) * .6) *
                               smoothstep(.12, .5, open);
  s.a = mix(s.a, uTop.rgb, top);
  s.r = mix(s.r, .95, top);
  s.n = normalize(mix(s.n, N, top * .55));
  metal *= 1. - top;
  float coat = uMat.z * (1. - top);
  vec3 n = s.n;
  float nv = max(dot(n, V), .02);
  // a surface that turns within one pixel is rough at that distance
  vec3 dn = fwidth(n);
  float rough = clamp(sqrt(s.r * s.r + min(dot(dn, dn) * .35, .30)), .045, 1.), a = rough * rough;
  vec3 dN = fwidth(mix(N, n, .8));
  float cr = clamp(sqrt(uMat.w * uMat.w + min(dot(dN, dN) * .30, .25)), .04, 1.), ca = cr * cr;
  vec3 f0 = mix(vec3(uPlain.y), s.a, metal), base = s.a * (1. - metal), nc = normalize(mix(N, n, .8));
  float ncv = max(dot(nc, V), .02), fc = coat * (.02 + .98 * pow(1. - ncv, 5.));
  // the light that has been about the room already
  float bend = max((1. + 1.15 * dot(vD.xyz, n)) / (1. + 1.15 * dot(vD.xyz, N)), .12);
  vec3 E = (vE.rgb + vE.a * uFlare) * bend, dif = E, spec = vec3(0), gloss = vec3(0);
#ifdef ICE
  float bk = max((1. - 1.0 * dot(vD.xyz, n)) / (1. + dot(vD.xyz, N)), 0.);
  dif = E * vec3(.80, .93, .97) + (vE.rgb + vE.a * uFlare) * bk * vec3(.05, .20, .27);
#endif
  for (int i = 0; i < uLights; i++) {
    vec3 l;
    float wide;
    vec3 c = arrive(i, vP, N, turn, l, wide);
    if (c.r + c.g + c.b <= 0.) continue;
    float nl = dot(n, l), gl = sat(dot(N, l) * 12. + .3);
#ifdef ICE
    vec3 wr = vec3(.10, .34, .46);
    dif += c * (clamp((nl + wr) / ((1. + wr) * (1. + wr)), 0., 1.) +
                 pow(sat(dot(V, -normalize(l + n * .35))), 3.) * vec3(.03, .16, .22) * (.4 + .6 * clear));
#else
    float wr = uSheen.w;
    dif += c * sat((nl + wr) / ((1. + wr) * (1. + wr)));
#endif
    nl = sat(nl) * gl;
    if (nl <= 0.) continue;
    vec3 h = normalize(l + V);
    float nh = sat(dot(n, h)), vh = sat(dot(V, h)), al = min(a + wide * .4, 1.);
    spec += c * nl * min(ggx(al, nh) * (a / al) * (a / al) * vis(a, nv, nl), 40.) *
            (f0 + (1. - f0) * pow(1. - vh, 5.));
    if (coat > 0.) {
      float cn = sat(dot(nc, l)), ch = sat(dot(nc, h)), cl = min(ca + wide * .4, 1.);
      gloss += c * cn * min(ggx(cl, ch) * (ca / cl) * (ca / cl) * vis(ca, ncv, cn), 60.) * coat *
               (.02 + .98 * pow(1. - vh, 5.));
    }
    spec += c * nl * uSheen.rgb * pow(1. - nh, 2.5) * .35;
  }
  vec3 c = base * dif / PI;
#ifndef BARE
  float so = sat(pow(nv + open, exp2(-16. * rough - 1.)) - 1. + open), lum = grey(E);
  vec2 ab = brdf(rough, nv);
  vec3 r = reflect(-V, n);
  c += mirror(vP, r, rough, lum) * (f0 * ab.x + ab.y) * so * uEnvK;
  if (coat > 0.) {
    vec3 q = reflect(-V, nc);
    q = normalize(mix(q, N, max(-dot(q, N), 0.)));
    c = c * (1. - fc) + mirror(vP, q, cr, lum) * fc * mix(1., sat(open * 1.3), .8) * uEnvK;
  }
  c += E * uSheen.rgb * pow(1. - nv, 3.) * .25;
#endif
  c += spec + gloss + uEmit;
#if defined(MOVES) && !defined(ICE)
  c += lit;
#endif
#ifdef SPARK
  {
    vec3 q = P * 210.;
    vec3 i = floor(q);
    float h = hash(i);
    if (h > .985) {
      vec3 d = normalize(vec3(hash(i + 3.1), hash(i + 5.7), hash(i + 9.2)) * 2. - 1.);
      float g = pow(sat(abs(dot(d, normalize(V + vec3(.2, .8, .3))))), 90.) * smoothstep(9., .8, far);
      c += g * (dif * 1.4 + .02);
    }
  }
#endif
  c = c * exp(-far * uHaze * 1.1) + halo(vP);
  if (uFade.w > 0.) c = mix(c, uFade.rgb, 1. - exp(-far * uFade.w));
#ifdef BARE
  oC = vec4(min(c, vec3(24)), 1);
#else
  oC = vec4(squeeze(c * uGain), 1);
  oV = (vNow.xy / vNow.z - vWas.xy / vWas.z) * .5;
#endif
}
`;
const DEPTH_V = `
uniform mat4 uVP;
uniform vec3 uLo;
uniform float uSpan;
layout(location = 0) in vec3 aPos;
#ifdef MOVES
uniform mat4 uAt;
#endif
void main() {
  vec3 p = uLo + aPos * uSpan;
#ifdef MOVES
  p = (uAt * vec4(p, 1)).xyz;
#endif
  gl_Position = uVP * vec4(p, 1);
}
`;
const FULL_V = `
out vec2 vU;
void main() {
  vU = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.;
  gl_Position = vec4(vU * 2. - 1., 0, 1);
}
`;
/// Reflections: what a cube saw, blurred as much as each roughness blurs it, laid out flat.
const BLUR_F = `
in vec2 vU;
out vec4 oC;
uniform samplerCube uFrom;
uniform float uRough, uSize;
void main() {
  vec2 e = (vU * (uSize + 4.) - 2.) / uSize; // a rim of two texels goes on round the corner
  if (e.x < 0. || e.x > 1.) {
    e.x = e.x < 0. ? -e.x : 2. - e.x;
    e.y = 1. - e.y;
  }
  if (e.y < 0. || e.y > 1.) {
    e.y = e.y < 0. ? -e.y : 2. - e.y;
    e.x = 1. - e.x;
  }
  vec3 n = unocta(e), sum = vec3(0);
  float w = 0.;
  if (uRough < .02) {
    oC = vec4(textureLod(uFrom, n, .5).rgb, 1);
    return;
  }
  vec3 u = normalize(abs(n.y) < .9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0))), v = cross(n, u);
  float a = uRough * uRough;
  for (int i = 0; i < 96; i++) {
    float x = (float(i) + .5) / 96., p = float(i) * 2.399963, c = sqrt((1. - x) / (1. + (a * a - 1.) * x)),
          s = sqrt(1. - c * c);
    vec3 h = u * cos(p) * s + v * sin(p) * s + n * c, l = 2. * dot(n, h) * h - n;
    float k = dot(n, l);
    if (k <= 0.) continue;
    float pdf = ggx(a, c) * .25, lod = .5 * log2(1. / (96. * pdf + 1e-4) / (4. * PI / (6. * 128. * 128.))) + .5;
    sum += min(textureLod(uFrom, l, clamp(lod, 0., 7.)).rgb, vec3(12)) * k;
    w += k;
  }
  oC = vec4(sum / w, 1);
}
`;
// ---- the sky ----------------------------------------------------------------------------------------------------------
const SKY = `
uniform float uHome;
float fb2(vec3 p) {
  float s = 0., a = .5;
  for (int i = 0; i < 6; i++) {
    s += a * noise(p);
    p = p * 2.03 + 1.7;
    a *= .5;
  }
  return s * 2. - 1.;
}
vec3 night(vec3 d) {
  float az = atan(d.x, -d.z), el = asin(clamp(d.y, -1., 1.));
  vec3 c = mix(vec3(.0045, .0110, .0210), vec3(.0110, .0330, .0450), smoothstep(.7, -.05, el)),
       ring = vec3(cos(az), .7, sin(az));
  if (el > -.02) {
    float wave = .34 + .16 * sin(az * 2. + 1.1) + .10 * fb2(ring * vec3(2.4, 1, 2.4) + 21.),
          band = smoothstep(wave - .015, wave + .035, el) * smoothstep(wave + .42, wave + .03, el),
          rays = .55 + .45 * (fb2(vec3(ring.x * 26., el * .8, ring.z * 26.)));
    c += mix(vec3(.012, .150, .135), vec3(.110, .020, .120), smoothstep(wave + .05, wave + .36, el)) * band * rays *
         1.15;
  }
  for (int i = 0; i < 2; i++) {
    float f = float(i),
          top = .105 - f * .055 + (.085 - f * .02) * fb2(ring * vec3(3. + f * 1.6, 1, 3. + f * 1.6) + 40. + f * 9.);
    if (el < top) {
      float snow = smoothstep(0., .05, top - el) * .4 + .6 * abs(fb2(vec3(ring.x * 22., el * 30., ring.z * 22.)));
      c = mix(vec3(.0090, .0240, .0370) * (1. - .35 * f), vec3(.030, .062, .085), snow * .55);
    }
  }
  if (uHome > .5) {
    if (el < .004) c = vec3(.012, .034, .048);
    return c;
  }
  if (el < .004) {
    float t = 520. / max(-d.y, .0035);
    vec2 g = d.xz * t;
    float snow = .5 + .5 * fb2(vec3(g * .004, 1.)), trees = smoothstep(.05, .22, fb2(vec3(g * .011 + 40., 2.))),
          haze = smoothstep(200., 7000., t);
    c = mix(mix(vec3(.026, .052, .070) * (.55 + snow * .8), vec3(.004, .010, .014), trees * .85),
      vec3(.012, .034, .048), haze);
    float bend = g.x - 260. * sin(g.y * .0016) - 60., river = smoothstep(26., 14., abs(bend));
    c = mix(c, vec3(.045, .110, .140), river * (1. - haze));
    float cell = 34.;
    vec2 id = floor(g / cell);
    for (int y = -1; y < 2; y++)
      for (int x = -1; x < 2; x++) {
        vec2 h = id + vec2(x, y), p = (h + .2 + .6 * vec2(hash2(h + 11.), hash2(h + 23.))) * cell;
        float near = abs(p.x - 260. * sin(p.y * .0016) - 60.),
              town = smoothstep(420., 60., near) * smoothstep(4200., 900., length(p));
        if (hash2(h + 700.) > town * .42 || near < 30.) continue;
        float r = length(g - p), wake = hash2(h + 77.), size = max(3.2, t * .0021),
              glow = exp(-r * r / (size * size)) + .05 * exp(-r * r / (size * size * 24.));
        if (wake < .30)
          c += vec3(5., 2.1, .62) * glow * (.6 + wake);
        else
          c = mix(c, vec3(.010, .016, .022), glow * .8);
      }
  }
  return c;
}
`;
const SKYBAKE_F = `
in vec2 vU;
out vec4 oC;
${SKY}
void main() {
  float p = (vU.x - .5) * 2. * PI, t = (1. - vU.y) * PI;
  oC = vec4(night(vec3(sin(p) * sin(t), cos(t), -cos(p) * sin(t))), 1);
}
`;
const SKY_F = `
in vec2 vU;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec2 oV;
uniform sampler2D uDome;
uniform mat4 uBack, uWas;
uniform vec2 uJit;
uniform float uStars, uGain, uTime;
void main() {
  vec4 q = uBack * vec4(vU * 2. - 1., 1, 1);
  vec3 d = normalize(q.xyz / q.w);
  float az = atan(d.x, -d.z), el = asin(clamp(d.y, -1., 1.));
  vec2 u = vec2(az / (2. * PI) + .5, 1. - acos(clamp(d.y, -1., 1.)) / PI);
  vec3 c = textureGrad(uDome, u, vec2(0), vec2(0)).rgb;
  if (uStars > 0. && el > .10) {
    for (int k = 0; k < 2; k++) {
      float m = k == 0 ? 60. : 150., cut = k == 0 ? .935 : .945, row = floor(el * m);
      vec2 g = vec2(az * cos((row + .5) / m), el) * m, i = floor(g);
      float h = hash2(i + float(k) * 71.);
      if (h > cut) {
        vec2 s = .2 + .6 * vec2(hash2(i + 91.), hash2(i + 57.));
        float r = length(g - i - s), q = (h - cut) / (1. - cut),
              b = k == 0 ? .16 + 1.9 * pow(q, 7.) : .035 + .16 * q * q,
              tw = .82 + .18 * sin(uTime * (1.3 + 3.5 * hash2(i + 13.)) + h * 90.), px = fwidth(g.y) * .8,
              w = max(m * (.00042 + .00030 * b), px), a = smoothstep(w * 2., 0., r) * min(1., .6 + b);
        c += mix(vec3(.72, .88, 1.), vec3(1., .90, .76), step(.72, hash2(i + 7.)) * .8) * b * tw * a *
             smoothstep(.20, .42, el + b * .05);
      }
    }
  }
  oC = vec4(squeeze(c * uGain), 1);
  vec4 w = uWas * vec4(d, 0);
  oV = vU - uJit - (w.xy / w.w * .5 + .5);
}
`;
// ---- after it is drawn ----------------------------------------------------------------------------------------------------
/// Shafts of light: the air between here and there, looked at in many places for whether the moon gets to it.
const SHAFT_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uDepth;
uniform sampler3D uFbm;
uniform float uTurn;
uniform mat4 uBack;
${LIGHTS}

void main() {
  float z = texture(uDepth, vU).r;
  vec4 q = uBack * vec4(vec3(vU, z) * 2. - 1., 1);
  vec3 p = q.xyz / q.w, d = p - uEye, sum = vec3(0);
  float T = min(length(d), 26.);
  d = normalize(d);
  float j = fract(grain(gl_FragCoord.xy) + uTurn);
  for (int i = 0; i < uLights; i++) {
    if (uLPos[i].w < .5 || uLMore[i].z <= 0.) continue;
    bool sun = uLPos[i].w > 1.5;
    int s = int(uLMore[i].y) - 2;
    if (s < 0) continue;
    float a = 0., b = T;
    if (!sun) { // only the piece of the way that is inside the cone
      vec3 o = uEye - uLPos[i].xyz, D = uLDir[i].xyz;
      float c2 = uLDir[i].w * uLDir[i].w, dd = dot(d, D), od = dot(o, D), A = dd * dd - c2,
            B = dd * od - c2 * dot(d, o), C = od * od - c2 * dot(o, o), H = B * B - A * C;
      if (H < 0.) continue;
      H = sqrt(H);
      float t0 = (-B - H) / A, t1 = (-B + H) / A;
      if (t0 > t1) {
        float t = t0;
        t0 = t1;
        t1 = t;
      }
      bool in0 = od + dd * t0 > 0., in1 = od + dd * t1 > 0.;
      if (A > 0.) {
        if (dd > 0.) {
          t0 = t1;
          t1 = 1e9;
        } else {
          t1 = t0;
          t0 = -1e9;
        }
      } else if (!in0 && !in1)
        continue;
      a = max(t0, 0.);
      b = min(t1, T);
      if (b <= a) continue;
    }
    int N = uLMore[i].z < .5 ? 9 : 18;
    float st = (b - a) / float(N);
    for (int k = 0; k < N; k++) {
      vec3 x = uEye + d * (a + (float(k) + j) * st);
      vec4 h = uFlatM[s] * vec4(x, 1);
      vec3 c = h.xyz / h.w * .5 + .5;
      float e = s == 0 ? texture(uFlat0, c) : texture(uFlat1, c);
      if (e <= 0.) continue;
      vec3 v = uLPos[i].xyz - x;
      float r2 = dot(v, v),
            f = sun ? 1. : smoothstep(uLDir[i].w, uLMore[i].x, -dot(v / sqrt(r2), uLDir[i].xyz)) / (r2 + .04),
            dust = .65 + .7 * texture(uFbm, (x * 1.1 + vec3(0, uTime * .05, uTime * .03)) / 12.).r;
      sum += uLCol[i].rgb * e * f * dust * uLMore[i].z * st;
    }
  }
  float ph = 1. / (4. * PI);
  oC = vec4(sum * uHaze * ph, 1. / (1.0005 - z));
}
`;
const GATHER_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uFrom, uDepth, uVel, uPast, uHid;
uniform vec2 uSize, uBig, uJit, uNF;
uniform float uFresh;
uniform mat4 uStep;
float deep(float z) { return 2. * uNF.x * uNF.y / (uNF.y + uNF.x - (z * 2. - 1.) * (uNF.y - uNF.x)); }
vec3 ycc(vec3 c) {
  return vec3(c.r * .25 + c.g * .5 + c.b * .25, c.r * .5 - c.b * .5, -c.r * .25 + c.g * .5 - c.b * .25);
}
vec3 rgb(vec3 y) {
  float t = y.x - y.z;
  return vec3(t + y.y, y.x + y.z, t - y.y);
}
vec4 curve(sampler2D t, vec2 u, vec2 size) {
  vec2 p = u * size, c = floor(p - .5) + .5, f = p - c, a = f * (-.5 + f * (1. - .5 * f)),
       b = 1. + f * f * (-2.5 + 1.5 * f), d = f * (.5 + f * (2. - 1.5 * f)), e = f * f * (-.5 + .5 * f), m = b + d,
       q = (c + d / m) / size, l = (c - 1.) / size, h = (c + 2.) / size;
  vec4 s = texture(t, vec2(q.x, l.y)) * (m.x * a.y) + texture(t, vec2(l.x, q.y)) * (a.x * m.y) +
           texture(t, q) * (m.x * m.y) + texture(t, vec2(h.x, q.y)) * (e.x * m.y) +
           texture(t, vec2(q.x, h.y)) * (m.x * e.y);
  return s / (m.x * a.y + a.x * m.y + m.x * m.y + e.x * m.y + m.x * e.y);
}
void main() {
  vec2 p = vU * uSize;
  ivec2 b = ivec2(floor(p + uJit)), far = ivec2(uSize) - 1, at = b;
  vec3 m = vec3(0), m2 = vec3(0), sum = vec3(0), lo = vec3(9), hi = vec3(-9);
  float w = 0., top = 0., near = 2., tight = min(uBig.x / uSize.x, 2.);
  for (int y = -1; y < 2; y++)
    for (int x = -1; x < 2; x++) {
      ivec2 q = clamp(b + ivec2(x, y), ivec2(0), far);
      vec3 c = ycc(texelFetch(uFrom, q, 0).rgb);
      vec2 d = (vec2(q) + .5 - uJit - p) * tight;
      float k = exp(-1.9 * dot(d, d));
      sum += c * k;
      w += k;
      top = max(top, k);
      m += c;
      m2 += c * c;
      lo = min(lo, c);
      hi = max(hi, c);
      if ((x + y & 1) == 0) {
        float z = texelFetch(uDepth, q, 0).r;
        if (z < near) {
          near = z;
          at = q;
        }
      }
    }
  vec3 now = sum / max(w, 1e-4);
  vec2 v = texelFetch(uVel, at, 0).xy, u = vU - v;
  if (uFresh > .5 || any(lessThan(u, vec2(0))) || any(greaterThan(u, vec2(1)))) {
    oC = vec4(max(rgb(now), 0.), .6);
    return;
  }
  vec4 h = curve(uPast, u, uBig);
  float n = texture(uPast, u).a, speed = length(v * uBig);
  vec3 past = ycc(max(h.rgb, 0.));
  m /= 9.;
  vec3 s = sqrt(max(m2 / 9. - m * m, 0.)) * mix(1.7, 1.05, clamp(speed * .12, 0., 1.)) + .002;
  lo = max(lo - .004, m - s);
  hi = min(hi + .004, m + s);
  vec3 mid = (lo + hi) * .5, half_ = (hi - lo) * .5 + 1e-4, e = past - mid, a = abs(e) / half_;
  float t = max(a.x, max(a.y, a.z));
  if (t > 1.) {
    past = mid + e / t;
    n = min(n, mix(9., 3., clamp((t - 1.) * .7, 0., 1.)));
  }
  // was something else in the way here a moment ago? then there is nothing to go on from
  if (speed > .5) {
    float z = deep(near) * (uStep * vec4(vec3(vU, near) * 2. - 1., 1.)).w, hid = 1e9;
    ivec2 o = ivec2(floor(u * uSize));
    for (int i = 0; i < 5; i++)
      hid = min(hid, deep(texelFetch(uHid,
                       clamp(o + (i == 0 ? ivec2(0) : ivec2((i & 1) * 2 - 1, (i > 2 ? 1 : -1))), ivec2(0), far), 0)
                         .r));
    if (hid < z * .86) n = 0.;
  }
  float take = max(top, .04), all = min(n + take, mix(18., 7., clamp(speed * .08, 0., 1.)));
  oC = vec4(max(rgb(mix(past, now, clamp(take / all, .015, 1.))), 0.), all);
}
`;
/// What a lens does to whatever is nearer or further than it is set for. Golden steps outwards; what is behind does not spill over what is sharp.
const SOFT_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uFrom, uDepth;
uniform vec4 uLens;
uniform vec2 uSize;
uniform float uTurn, uWide;
float far(float z) {
  return z < .0401 ? uLens.y : 2. * uLens.z * uLens.w / (uLens.w + uLens.z - (z * 2. - 1.) * (uLens.w - uLens.z));
}
float coc(float d) { return min(uLens.x * abs(1. / uLens.y - 1. / d), uWide); }
void main() {
  float d0 = far(texture(uDepth, vU).r), c0 = coc(d0), reach = max(c0, coc(max(uLens.y * .4, .25))), n = 1.,
        a = grain(gl_FragCoord.xy) * 6.283 + uTurn * 2.4, r = .7, most = c0;
  vec3 sum = unsqueeze(texture(uFrom, vU).rgb);
  for (int i = 0; i < 90; i++) {
    if (r > reach + .7) break;
    vec2 u = vU + vec2(cos(a), sin(a)) * r / uSize;
    float d = far(texture(uDepth, u).r), c = coc(d);
    if (d > d0 + .02) c = min(c, c0 * 2.);
    float m = smoothstep(r - .7, r + .7, c);
    if (d < d0 - .02) most = max(most, c * m);
    sum += mix(sum / n, min(unsqueeze(texture(uFrom, u).rgb), vec3(30)), m);
    n += 1.;
    a += 2.39996;
    r += 1.1 / r + .06;
  }
  oC = vec4(squeeze(sum / n), clamp(most * 3.75 / uWide, 0., 1.));
}
`;
/// Where in the last picture there was something in his hands.
const HOLD_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uDepth;
void main() { oC = vec4(texture(uDepth, vU).r < .04 ? 1. : 0.); }
`;
const DOWN_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uFrom, uFx;
uniform vec2 uStep;
uniform float uFirst, uFxK;
vec3 at(vec2 o) {
  vec3 c = texture(uFrom, vU + o * uStep).rgb;
  if (uFirst > .5) {
    vec4 f = texture(uFx, vU + o * uStep) * uFxK;
    c = unsqueeze(min(c, vec3(.985))) * (1. - f.a) + f.rgb;
    c *= smoothstep(.7, 1.9, max(c.r, max(c.g, c.b)));
    c = min(c, vec3(24));
  }
  return c;
}
void main() {
  if (uFirst > .5) {
    oC = vec4((at(vec2(-1, -1)) + at(vec2(1, -1)) + at(vec2(-1, 1)) + at(vec2(1, 1))) * .25, 1);
    return;
  }
  vec3 c = at(vec2(0)) * .125 + (at(vec2(-2, -2)) + at(vec2(2, -2)) + at(vec2(-2, 2)) + at(vec2(2, 2))) * .03125 +
           (at(vec2(0, -2)) + at(vec2(0, 2)) + at(vec2(-2, 0)) + at(vec2(2, 0))) * .0625 +
           (at(vec2(-1, -1)) + at(vec2(1, -1)) + at(vec2(-1, 1)) + at(vec2(1, 1))) * .125;
  oC = vec4(c, 1);
}
`;
const UP_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uFrom;
uniform vec2 uStep;
uniform float uK;
void main() {
  vec3 c = texture(uFrom, vU).rgb * 4.;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2. - 1.;
    c += texture(uFrom, vU + o * uStep).rgb +
         (texture(uFrom, vU + vec2(o.x, 0) * uStep * float(1 - (i >> 1)) * 1.4).rgb +
           texture(uFrom, vU + vec2(0, o.y) * uStep * float(i & 1) * 1.4).rgb);
  }
  oC = vec4(c / 16. * uK, uK);
}
`;
/// Eyes get used to the dark, and to the light. One dot that remembers how bright the picture has been: now, and in the place before.
const METER_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uFrom, uMeter;
uniform float uSlow, uCut;
void main() {
  float s = 0., n = 0.;
  for (int y = 0; y < 9; y++)
    for (int x = 0; x < 14; x++) {
      vec2 u = (vec2(x, y) + .5) / vec2(14, 9), q = u * 2. - 1.;
      float k = 1.2 - .7 * dot(q, q) * .5;
      s += log(clamp(grey(unsqueeze(min(textureLod(uFrom, u, 0.).rgb, vec3(.985)))), .004, 1.5)) * k;
      n += k;
    }
  vec4 was = texelFetch(uMeter, ivec2(0), 0);
  float lum = exp(s / n);
  oC = uCut > .5 ? vec4(lum, was.r > 0. ? was.r : lum, 0, 1)
                 : vec4(exp(mix(log(max(was.r, .001)), s / n, uSlow)), was.g, 0, 1);
}
`;
const LAST_F = `
in vec2 vU;
out vec4 oC;
uniform sampler2D uFrom, uBloom, uShaft, uDepth, uFrost, uOld, uFx, uMeter, uSoft, uKept;
uniform float uLensK, uGrain, uFxK, uCrisp, uGain, uFlash, uBloomK, uIced, uSeed, uGone, uGlass;
uniform vec2 uSize, uSmall;
uniform vec4 uWas;
vec3 film(vec3 c) { return clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.); }
// drawn smaller than the screen it is enlarged with a curve that keeps edges, not with one that smears them
vec3 seen(sampler2D t, vec2 u) {
#ifdef LARGER
  vec2 p = u * uSize, c = floor(p - .5) + .5, f = p - c, a = f * (-.5 + f * (1. - .5 * f)),
       b = 1. + f * f * (-2.5 + 1.5 * f), d = f * (.5 + f * (2. - 1.5 * f)), e = f * f * (-.5 + .5 * f), m = b + d,
       q = (c + d / m) / uSize, l = (c - 1.) / uSize, h = (c + 2.) / uSize;
  vec3 k = texture(t, q).rgb, o = texture(t, vec2(q.x, l.y)).rgb, w = texture(t, vec2(l.x, q.y)).rgb,
       r = texture(t, vec2(h.x, q.y)).rgb, z = texture(t, vec2(q.x, h.y)).rgb,
       s = o * (m.x * a.y) + w * (a.x * m.y) + k * (m.x * m.y) + r * (e.x * m.y) + z * (m.x * e.y);
  float n = m.x * a.y + a.x * m.y + m.x * m.y + e.x * m.y + m.x * e.y;
  return clamp(s / n, min(k, min(min(o, w), min(r, z))) * .9, max(k, max(max(o, w), max(r, z))));
#else
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 c = texelFetch(t, p, 0).rgb;
  if (uCrisp <= 0.) return c;
  vec3 a = texelFetch(t, p + ivec2(0, 1), 0).rgb, b = texelFetch(t, p - ivec2(0, 1), 0).rgb,
       d = texelFetch(t, p + ivec2(1, 0), 0).rgb, e = texelFetch(t, p - ivec2(1, 0), 0).rgb,
       lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
  return clamp(c + (c - (a + b + d + e) * .25) * uCrisp, lo, hi);
#endif
}
void main() {
  vec3 c = unsqueeze(seen(uFrom, vU));
  if (uLensK > 0.) {
    vec4 s = texture(uSoft, vU);
    c = mix(c, unsqueeze(s.rgb), smoothstep(.10, .55, s.a));
  }
  {
    vec4 f = texture(uFx, vU) * uFxK;
    c = c * (1. - f.a) + f.rgb;
  }
  // the shafts were worked out coarsely: smooth them, but not across an edge
  if (uSmall.x > 0.) {
    float l = 1. / (1.0005 - texture(uDepth, vU).r), w = 0.;
    vec3 s = vec3(0);
    vec2 e = 1. / uSmall;
    for (int i = 0; i < 5; i++) {
      vec4 t = texture(uShaft, vU + e * (i == 0    ? vec2(0)
                                          : i == 1 ? vec2(1.1, .5)
                                          : i == 2 ? vec2(-.5, 1.1)
                                          : i == 3 ? vec2(-1.1, -.5)
                                                   : vec2(.5, -1.1)));
      float k = exp(-abs(t.a - l) / l * 14.) * (i == 0 ? 1.4 : 1.) + 1e-4;
      s += t.rgb * k;
      w += k;
    }
    c += s / w * uGain * uGlass;
  }
  c += texture(uBloom, vU).rgb * uBloomK;
  // a dark corner is opened up a little, and a bright one held back: never so much that night stops being night
  vec2 used = pow(clamp(pow(vec2(.085) / texelFetch(uMeter, ivec2(0), 0).rg, vec2(.42)), .84, 1.75), vec2(uGlass));
  c *= used.x;
  // the place he has just left goes on for a moment, still coming towards him. What he holds he brings along: that does not move, and the old picture of it is not to show beside it
  if (uGone > 0.) {
    bool his = texture(uDepth, vU).r < .04;
    vec2 u = (vU - .5) * uWas.x + .5;
    if (texture(uKept, vec2(.86, .14)).r > .5)
      u = mix(vU, u, smoothstep(.45, .95, length((vU - vec2(1, 0)) * vec2(1, .8))));
    if (his) u = vU;
    vec3 o = unsqueeze(texture(uOld, u).rgb) * used.y;
    float g = grey(film(o)), k = smoothstep(0., 1., clamp(uGone * 1.35 - (1. - g) * .3, 0., 1.)),
          was = texture(uKept, u).r;
    k *= his ? smoothstep(0., .4, was) : 1. - smoothstep(.6, 1., was);
    // mixed as the eye sees it, or whatever shines would outlast everything around it
    vec3 a = pow(c / (1. + c), vec3(.4545)), b = pow(o / (1. + o), vec3(.4545));
    a = min(pow(mix(a, b, k), vec3(2.2)), vec3(.995));
    c = a / (1. - a);
  }
  c += uFlash * vec3(.85, .90, 1.25);
  if (uIced > 0.) {
    vec4 f = texture(uFrost, uSize.y > uSize.x ? vU.yx : vec2(vU.x, 1. - vU.y));
    float t = uIced * 1.2, m = clamp((t - f.b) * 2.5, 0., .62), ice = f.r * smoothstep(0., .012, t - f.g),
          tip = smoothstep(.045, 0., t - f.g);
    c = mix(c, vec3(.17, .34, .50) * .7, m);
    c = mix(c, vec3(.72, .92, 1.08) * (.62 + .5 * tip), ice * .86);
  }
  vec2 q = vU * 2. - 1.;
  c *= 1. - .16 * dot(q, q) * .5 * uGlass;
  c = film(c);
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  oC = vec4(c + (hash2(gl_FragCoord.xy + uSeed) - .5) * mix(.0059, .024, uGrain), 1);
}
`;
// ---- small bright things ------------------------------------------------------------------------------------------------
const MOTE_V = `
uniform mat4 uVP;
uniform vec3 uEye, uRight, uUp;
uniform float uTime, uKind, uPx;
uniform vec4 uBox;
out vec2 vQ;
out vec4 vC;
uniform vec3 uTone, uWorld;
uniform vec2 uOnly;
float h1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
void main() {
  float i = float(gl_InstanceID);
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec3 r = vec3(h1(i), h1(i + 1e3), h1(i + 2e3));
  float size, k;
  vec3 drift = uKind > .5 ? vec3(.22 * sin(uTime * .5 + i), -(.45 + .5 * r.x), .16 * cos(uTime * .4 + i * 1.7) + .18)
                          : vec3(.05 * sin(uTime * .3 + i), .012 + .02 * sin(i), .05 * cos(uTime * .23 + i * 1.7));
  vec3 b = uBox.xyz,
       p = r * b + (uKind > .5 ? vec3(.20 * sin(uTime * .5 + i), -(.45 + .5 * r.x) * uTime,
                                   .18 * uTime + .15 * cos(uTime * .4 + i))
                               : vec3(.10 * sin(uTime * .21 + i), .015 * uTime, .10 * cos(uTime * .17 + i * 1.7)));
  vec3 e = uEye + uWorld;
  p = uEye + mod(p - e, b) - b * .5;
  float far = length(p - uEye);
  size = uKind > .5 ? .0035 + .004 * r.y : .0011 + .0012 * r.y;
  float px = far * uPx, s = max(size, px * .9);
  k = min(size * size / (s * s), 1.) * smoothstep(.15, .6, far) * smoothstep(b.x * .5, b.x * .3, far) *
      (uOnly.x == 0. ? 1. : smoothstep(-.6, .6, (p.z - uOnly.y) * uOnly.x));
  vC = vec4(uTone * k * (uKind > .5 ? 1. : .5 + .5 * sin(uTime * (.4 + r.z) + i)), 1);
  vQ = q;
  gl_Position = uVP * vec4(p + (uRight * q.x + uUp * q.y) * s, 1);
}
`;
const MOTE_F = `
in vec2 vQ;
in vec4 vC;
layout(location = 0) out vec4 oC;
uniform float uGain;
void main() {
  float d = dot(vQ, vQ);
  if (d > 1.) discard;
  oC = vec4(vC.rgb * uGain * (1. - d) * (1. - d), 0);
}
`;
/// Flames, halos, puffs and sparks: pictures that always face the eye.
const CARD_V = `
uniform mat4 uVP;
uniform vec3 uRight, uUp;
layout(location = 0) in vec4 iAt;
layout(location = 1) in vec4 iTint;
layout(location = 2) in vec4 iMore;
out vec2 vQ;
out vec4 vC, vM;
out float vW;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  float c = cos(iMore.z), s = sin(iMore.z);
  vec2 e = q * vec2(1, iMore.y);
  e = vec2(e.x * c - e.y * s, e.x * s + e.y * c);
  vec3 up = iMore.x > .5 && iMore.x < 1.5 ? vec3(0, 1, 0) : uUp;
  vQ = q;
  vC = iTint;
  vM = iMore;
  gl_Position = uVP * vec4(iAt.xyz + (uRight * e.x + up * e.y) * iAt.w, 1);
  vW = gl_Position.w;
}
`;
const CARD_F = `
in vec2 vQ;
in vec4 vC, vM;
in float vW;
layout(location = 0) out vec4 oC;
uniform float uGain, uTime;
void main() {
  float d = dot(vQ, vQ);
  vec3 c;
  float a = 0.;
  if (vM.x < .5) {
    if (d > 1.) discard;
    float g = 1. - d;
    c = vC.rgb * (g * g * .35 + .65 * g * g * g * g * g * g);
  } else if (vM.x < 1.5) { // a flame
    float y = vQ.y * .5 + .5, sway = (noise(vec3(uTime * 2.3 + vM.w, y * 2. - uTime * 3.1, 1.)) - .5) * .7 * y * y,
          x = vQ.x + sway, w = .60 * pow(sat(y * 1.02), .42) * pow(sat(1. - y), .62) * 1.25,
          e = 1. - abs(x) / max(w, .001), b = smoothstep(0., .5, e);
    if (b <= 0.) discard;
    c = mix(vec3(1.5, .34, .05), vec3(1.4, .92, .42), smoothstep(.1, .8, e) * smoothstep(.95, .35, y)) * b *
        smoothstep(1., .75, y);
    c = mix(c, vec3(.05, .12, .5) * b, smoothstep(.20, .02, y));
    c *= vC.rgb * (.65 + .55 * smoothstep(.02, .35, y));
  } else { // a puff
    float n = fbm(vec3(vQ * 1.7 + vM.w * 13., vM.w * 7. + uTime * .25)),
          k = sat((1. - d) * 1.4) * sat(n * 2.6 - .78 + (1. - d) * .5);
    a = k * k * vC.a * smoothstep(.12, .5, vW);
    if (a < .002) discard;
    c = vC.rgb * (.55 + .75 * n) * a;
  }
  oC = vec4(vM.x > 1.5 ? squeeze(c / max(a, .001) * uGain) * a : c * uGain, a);
}
`;
const TILE_V = `
uniform mat4 uVP;
uniform vec3 uCorner, uAcross, uDown;
out vec2 vU;
out vec3 vP;
void main() {
  vU = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vP = uCorner + uAcross * vU.x + uDown * vU.y;
  gl_Position = uVP * vec4(vP, 1);
}
`;
const TILE_F = `
in vec2 vU;
in vec3 vP;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec2 oV;
uniform sampler2D uLeaf;
uniform vec3 uLight;
uniform float uGain, uStuck;
uniform mat4 uNow, uWas;
void main() {
  vec4 t = texture(uLeaf, vU);
  vec3 c = pow(t.rgb, vec3(2.2));
  float f = 1. - .16 * exp(-pow((vU.x - .5) * 60., 2.)) - .16 * exp(-pow((vU.y - .5) * 50., 2.)) +
            .05 * sin(vU.x * 7. + vU.y * 4.);
  float fib = noise(vec3(vU * vec2(420., 300.), 1.));
  c *= f * (.94 + .1 * fib);
  if (t.a < .5) discard;
  oC = vec4(squeeze(c * uLight * uGain), 1);
  vec4 a = uNow * vec4(vP, 1), b = uWas * vec4(vP, 1);
  oV = uStuck > .5 ? vec2(0) : (a.xy / a.w - b.xy / b.w) * .5;
}
`;
/// Lightning: a jagged ribbon, thin and white in the middle.
const BOLT_V = `
uniform mat4 uVP;
uniform vec3 uEye;
uniform float uPx;
layout(location = 0) in vec4 iA;
layout(location = 1) in vec4 iB;
out float vX;
out float vK;
void main() {
  float t = float(gl_VertexID >> 1), s = float(gl_VertexID & 1) * 2. - 1.;
  vec3 a = iA.xyz, b = iB.xyz, p = mix(a, b, t), d = normalize(b - a), side = normalize(cross(d, uEye - p));
  float least = 1.1 * uPx * length(uEye - p), w = max(iB.w, least);
  vX = s;
  vK = iA.w * mix(1., iB.w / w, .6);
  // where it comes straight at the eye it is thin, and not a row of tiles
  w *= 3.4 * mix(.28, 1., smoothstep(.05, .55, length(cross(d, normalize(uEye - p)))));
  gl_Position = uVP * vec4(p + side * s * w + d * (t * 2. - 1.) * w * .12, 1);
}
`;
const BOLT_F = `
in float vX;
in float vK;
layout(location = 0) out vec4 oC;
uniform float uGain;
void main() {
  float a = abs(vX);
  oC = vec4(
    (vec3(.45, .80, 1.35) * exp(-a * a * 7.) * (1. - a) * .75 + vec3(4.2, 4.6, 5.4) * smoothstep(.30, .12, a)) * vK *
      uGain,
    0);
}
`;
/// Colours as they are to look on the screen, turned back into light, so that they come out of the film curve as they went in.
const INKS = `
vec3 unfilm(vec3 c) {
  c = min(mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)), vec3(.985));
  vec3 b = .59 * c - .03, a = 2.43 * c - 2.51;
  return (-b - sqrt(max(b * b - 4. * a * .14 * c, 0.))) / (2. * a);
}
vec3 ink(int k) { return k == 1 ? vec3(.333, 1, 1) : k == 2 ? vec3(1, .333, 1) : k == 3 ? vec3(1) : vec3(0); }
`;
/// The terminal's picture as cubes, each at the true distance of what it shows. The wave of the real thing takes them as it
/// comes: they catch its colour, turn over, lift off and are gone.
const CUBE_V =
  INKS +
  `
uniform mat4 uVP;
uniform vec3 uEye, uHead;
uniform vec4 uGo;
uniform float uBand;
uniform sampler2D uPage, uSeen;
uniform vec4 uPic;
flat out vec3 vC;
out vec3 vN;
flat out float vShut;
float n1(uint k) {
  k = k * 2654435761u + 1013904223u;
  k = (k ^ (k >> 15)) * 2246822519u;
  return float((k ^ (k >> 13)) & 65535u) / 65535.;
}
void main() {
  gl_Position = vec4(2, 2, 2, 1);
  vC = vN = vec3(0);
  vShut = 0.;
  uint id = uint(gl_InstanceID);
  int x = gl_InstanceID % 318, y = gl_InstanceID / 318;
  vec2 t = texelFetch(uPage, ivec2(x, y), 0).rg;
  int k = int(t.r + .5) & 3, who = int(t.r + .5) >> 2;
  if (k == 0 || x > 316 || y > 129) return;
  float reach = uGo.x, loose = uGo.y, burst = uGo.z, time = uGo.w, z = t.g > .012 ? 1. / t.g : 80., r = n1(id),
        size = z / uPic.z, tall = 1.2;
  vec3 p = vec3((float(x) + .5 - uPic.x) * size, 1.6 - (float(y) + .5 - uPic.y) * size * tall, -z);
  p += loose * size * .9 * vec3(cos(time * 2.3 + r * 9.), sin(time * 3. + r * 6.2832), 0);
  if (burst > 0. && who == 1) {
    vec3 d = p - uHead;
    float m = burst * (1. + r * 3.);
    p += d * m + burst * vec3((r - .5) * .8, .3 * (n1(id + 7u) - .4), .5 - n1(id + 3u));
  }
  float far = length(p - uEye), q = (reach - min(far, 40.) * (.82 + .36 * r)) / uBand;
  if (q > 1.5) return;
  float go = clamp(q, 0., 1.5), shrink = 1. - smoothstep(.30, 1.45, go),
        shy = mix(1., smoothstep(.30, 1.30, far), loose);
  vec3 h = vec3(size, size * tall, 0) * (.5 - .11 * loose);
  h.z = size * .7 * loose;
  h *= shrink * shy;
  if (shy < .02) return;
  int f = gl_VertexID / 6, v = gl_VertexID % 6;
  vec2 c = vec2(v == 1 || v == 2 || v == 4 ? 1 : -1, v == 2 || v == 4 || v == 5 ? 1 : -1);
  float s = (f & 1) == 0 ? 1. : -1.;
  vec3 o, n;
  if (f < 2) {
    o = vec3(c, s);
    n = vec3(0, 0, s);
  } else if (f < 4) {
    o = vec3(c.x, s, c.y);
    n = vec3(0, s, 0);
  } else {
    o = vec3(s, c);
    n = vec3(s, 0, 0);
  }
  o *= h;
  if (go > 0.) {
    float a = go * go * (2.5 + 3. * r), ca = cos(a), sa = sin(a);
    vec3 e = normalize(vec3(r - .5, .6, n1(id + 11u) - .5));
    o = o * ca + cross(e, o) * sa + e * dot(e, o) * (1. - ca);
    n = n * ca + cross(e, n) * sa + e * dot(e, n) * (1. - ca);
    p += vec3((n1(id + 5u) - .5) * .30, .10 + .34 * r, (n1(id + 9u) - .5) * .30) * go * go;
  }
  p.z -= size * .7 * loose;
  gl_Position = uVP * vec4(p + o, 1);
  vec3 flat_ = unfilm(ink(k)) * mix(1., max(1. - far * .022, .35), loose);
  vec4 m = uVP * vec4(p, 1);
  vec2 u = m.xy / m.w * .5 + .5;
  vec3 real = go > 0. ? unsqueeze(textureLod(uSeen, clamp(u, .001, .999), 0.).rgb) : flat_;
  float hot = smoothstep(.0, .10, go) * smoothstep(.55, .12, go);
  vC = mix(flat_, real * 1.25, smoothstep(.10, .85, go)) + hot * flat_ * .9;
  vN = n;
  vShut = loose;
}
`;
const CUBE_F = `
flat in vec3 vC;
flat in float vShut;
in vec3 vN;
layout(location = 0) out vec4 oC;
void main() {
  vec3 n = normalize(vN);
  float front = max(n.z, 0.), k = mix(1., .16 + .84 * front * front + .20 * max(n.y, 0.), vShut);
  oC = vec4(squeeze(vC * k), 1);
}
`;
/// What is real shows only as far as the wave has got, and first of all in the terminal's own colours.
const VEIL_F =
  INKS +
  `
in vec2 vU;
layout(location = 0) out vec4 oC;
uniform sampler2D uFrom, uDepth;
uniform mat4 uBack;
uniform vec3 uEye;
uniform vec4 uGo;
uniform float uBand, uCell;
uniform vec2 uSize;
void main() {
  vec2 cell = floor(gl_FragCoord.xy / uCell), mid = (cell + .5) * uCell / uSize;
  float z = textureLod(uDepth, min(mid, .9995), 0.).r;
  vec4 p = uBack * vec4(mid * 2. - 1., z * 2. - 1., 1);
  float far = z > .99999 ? 40. : min(length(p.xyz / p.w - uEye), 40.), r = hash2(cell + 3.),
        q = (uGo.x - far * (.82 + .36 * r)) / uBand;
  gl_FragDepth = 1.;
  oC = vec4(0, 0, 0, 1);
  if (q <= 0.) return;
  vec3 real = texelFetch(uFrom, ivec2(gl_FragCoord.xy), 0).rgb;
  gl_FragDepth = textureLod(uDepth, vU, 0.).r;
  vec3 c = unsqueeze(textureLod(uFrom, mid, 0.).rgb), s = pow(clamp(c / (1. + c * .8), 0., 1.), vec3(.4545)) * 255.;
  ivec2 e = ivec2(cell) & 1;
  float lum = s.r * 2. + s.g * 5. + s.b, t = e.y == 0 ? (e.x == 0 ? 60. : 420.) : (e.x == 0 ? 620. : 260.);
  bool warm = s.r > s.g * 1.75 + 10. && s.r * 10. > s.b * 8.;
  int k = lum > 980. + t * .5 ? 3 : lum > t ? (warm ? 2 : 1) : 0;
  vec3 dot_ = unfilm(ink(k)) * .55;
  if (q < .10 + .10 * hash2(cell + floor(uGo.w * 60.))) dot_ = unfilm(ink(r > .5 ? 3 : 2));
  oC = vec4(squeeze(mix(dot_, unsqueeze(real), smoothstep(.55, 1.6, q))), 1);
}
`;
export const SOURCES = {
  room: [SOLID_V, SOLID_F, ""],
  ice: [SOLID_V, SOLID_F, "#define ICE\n"],
  snow: [SOLID_V, SOLID_F, "#define SPARK\n"],
  thing: [SOLID_V, SOLID_F, "#define MOVES\n"],
  icething: [SOLID_V, SOLID_F, "#define MOVES\n#define ICE\n"],
  roomp: [SOLID_V, SOLID_F, "#define BARE\n"],
  icep: [SOLID_V, SOLID_F, "#define ICE\n#define BARE\n"],
  shade: [DEPTH_V, "void main() {}", ""],
  shademoves: [DEPTH_V, "void main() {}", "#define MOVES\n"],
  blur: [FULL_V, BLUR_F, ""],
  dome: [FULL_V, SKYBAKE_F, ""],
  sky: [FULL_V.replace("0, 1)", ".999999, 1)"), SKY_F, ""],
  shaft: [FULL_V, SHAFT_F, ""],
  hold: [FULL_V, HOLD_F, ""],
  down: [FULL_V, DOWN_F, ""],
  gather: [FULL_V, GATHER_F, ""],
  soft: [FULL_V, SOFT_F, ""],
  up: [FULL_V, UP_F, ""],
  meter: [FULL_V, METER_F, ""],
  last: [FULL_V, LAST_F, ""],
  larger: [FULL_V, LAST_F, "#define LARGER\n"],
  mote: [MOTE_V, MOTE_F, ""],
  card: [CARD_V, CARD_F, ""],
  tile: [TILE_V, TILE_F, ""],
  bolt: [BOLT_V, BOLT_F, ""],
  cube: [CUBE_V, CUBE_F, ""],
  veil: [FULL_V, VEIL_F, ""]
};
export const text = ([v, f, d]) => [HEAD + d + COMMON + v, HEAD + d + COMMON + f];
