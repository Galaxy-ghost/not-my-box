#version 300 es
precision highp float;
precision highp int;
out vec4 O;
uniform vec2 uRes;        // css px of the view
uniform float uPx;        // device px per css px
uniform float uT, uSky;   // uSky = horizon height above the waterline
uniform float uY[10];     // uY[i] = top of layer i, page px, y down
uniform float uD[10];     // how far back the top of layer i is visible, px
uniform sampler2D uWave;  // row i = displacement of interface i across the width
uniform vec3 uC[3];       // box centres, x / y down / depth
uniform vec3 uH[3];       // box half sizes
uniform mat3 uR[3];       // world -> box
uniform vec3 uTape[2];
uniform float uIn[2];  // px per inch for tape width
uniform sampler2D uP0, uP1, uStick;
uniform float uShell, uSticker;
uniform vec4 uRope;      // x0, pitch px, beads shown, beads allowed
uniform float uRopeGap;  // bead index where length ends and girth begins
uniform float uSun, uCalm;
uniform vec2 uText;
uniform int uTall;    // the layer that carries the ruling is kept calm behind the words
const float K = .25;  // how much depth lifts a point on screen

float h1(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p * 8. + .5)));
  uint n = q.x * 1597334677u ^ q.y * 3812015801u;
  n = (n ^ (n >> 16)) * 2654435769u;
  n ^= n >> 15;
  n *= 2246822519u;
  return float((n ^ (n >> 13)) >> 8) / 16777215.;
}
vec2 h2(vec2 p) { return vec2(h1(p), h1(p + 17.7)); }
float ns(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) {
    s += a * ns(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1;
    a *= .5;
  }
  return s;
}
float wave(int i, float x) { return texture(uWave, vec2(x / uRes.x, (float(i) + .5) / 10.)).r; }
vec3 cells(vec2 p) {  // F1, F2, id
  vec2 i = floor(p), f = fract(p);
  float a = 9., b = 9., id = 0.;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), o = h2(i + g);
      float d = length(g + o - f);
      if (d < a) {
        b = a;
        a = d;
        id = h1(i + g + 9.1);
      } else if (d < b)
        b = d;
    }
  return vec3(a, b, id);
}

vec3 sky(float up, float x) {  // up: 0 at horizon, 1 at the top
  vec3 c = mix(vec3(.93, .80, .60), vec3(.62, .74, .75), smoothstep(0., .55, up));
  c = mix(c, vec3(.44, .60, .66), smoothstep(.4, 1.4, up));
  float g = exp(-pow(abs(x - uSun) / (uRes.x * .34), 2.) - up * 3.2);
  return c + vec3(.34, .20, .05) * g;
}

vec3 liquid(vec2 p, vec3 lo, vec3 mid, vec3 hi, float t) {
  vec2 q = p * vec2(.0042, .0105);
  float w = fbm(q + vec2(t * .02, 0.));
  float f = fbm(q + 2.2 * vec2(w, fbm(q + 5.2)) + vec2(0., t * .03));
  float v = .5 + .5 * sin(f * 17. + q.y * 2.);
  vec3 c = mix(lo, mid, smoothstep(.05, .75, v));
  return c + hi * pow(v, 9.) * .75;
}

vec3 mat(int i, vec2 p, float t) {  // p.y = depth below the top of the layer
  if (i == 1) {
    float d = max(p.y, 0.);
    vec3 c = mix(vec3(.010, .150, .150), vec3(.0015, .026, .034), 1. - exp(-d / 210.));
    float a = p.x + p.y * .42;
    float r = ns(vec2(a * .011, t * .11)) * ns(vec2(a * .027 + 7., t * .16));
    float r2 = ns(vec2((p.x + p.y * .3) * .05, t * .3));
    c += vec3(.05, .30, .24) * r * (.55 + .45 * r2) * exp(-d / 190.);
    return c;
  }
  if (i == 2) {
    float s = fbm(p * vec2(.008, .03) + vec2(t * .01, 0.));
    vec3 c = mix(vec3(.98, .50, .035), vec3(.62, .20, .004), smoothstep(0., 80., p.y + s * 40. - 10.));
    vec2 g = p / 27.;
    vec2 id = floor(g);
    vec2 o = h2(id) * .6 + .2;
    float r = mix(.03, .12, h1(id + 3.));
    if (h1(id + 8.) > .55) {
      float d = length(fract(g) - o);
      c += vec3(.6, .42, .12) * smoothstep(r, r - .04, d) * smoothstep(r - .09, r, d);
      c += vec3(1., .9, .5) * smoothstep(r * .4, 0., length(fract(g) - o + r * .35)) * .7;
    }
    return c;
  }
  if (i == 3) {
    vec3 a = cells(p / 8.5), b = cells(p / 3.6 + 31.);
    vec3 c = mix(vec3(.34, .20, .165), vec3(.27, .245, .23), step(.45, a.z));
    c = mix(c, vec3(.50, .45, .41), step(.78, a.z));
    c = mix(c, vec3(.022), step(.70, b.z) * step(b.x, .62));
    c *= .72 + .5 * ns(p * .35);
    c = mix(c, vec3(.050, .038, .034), .80 * smoothstep(330., 150., p.x));
    return c * (1. + .35 * smoothstep(26., 0., p.y));
  }
  if (i == 4) {
    vec2 g = vec2(p.x + p.y * .55, p.y * 1.15) / 38.;
    vec2 id = floor(g), f = fract(g);
    float tri = step(1., f.x + f.y);
    float k = h1(id + tri * 51.);
    vec2 g2 = vec2(p.x - p.y * .8, p.y * .9 + p.x * .2) / 21.;
    vec2 f2 = fract(g2);
    float k2 = h1(floor(g2) + step(1., f2.x + f2.y) * 13. + 4.);
    float v = .5 * k + .5 * k2;
    vec3 c = mix(vec3(.13, .27, .36), vec3(.90, .97, 1.), smoothstep(.15, .85, v));
    c += vec3(.16, -.02, -.08) * (k - .5) * step(.6, k2) + vec3(-.06, .05, .14) * (k2 - .5);
    float e = min(min(min(f.x, 1. - f.x), min(f.y, 1. - f.y)), abs(1. - f.x - f.y) * .7);
    c += vec3(.5) * smoothstep(.05, .0, e);
    c = mix(c, vec3(.62, .80, .88), .72 * smoothstep(330., 150., p.x));
    float gl = pow(.5 + .5 * sin(k * 40. + k2 * 23. + t * .7), 40.);
    return c + vec3(1.) * gl * step(.6, k) * smoothstep(150., 330., p.x);
  }
  if (i == 5) {
    float b = ns(vec2(p.x * .006, p.y * 1.7)) * .6 + ns(vec2(p.x * .02 + 9., p.y * .8)) * .4;
    float s = .5 + .5 * sin(p.x * .0033 + 1.2 + fbm(p * vec2(.002, .006)) * 3.);
    vec3 c = vec3(.050, .060, .070) * (.62 + .8 * b);
    c += vec3(.060, .072, .082) * pow(s, 3.) * (.5 + b);
    return c * (1. + 1.1 * exp(-p.y / 9.));
  }
  if (i == 6)
    return mix(liquid(p, vec3(.20, .034, .012), vec3(.80, .235, .100), vec3(1., .72, .54), t), vec3(.86, .33, .17),
               .62 * smoothstep(330., 120., p.x));
  if (i == 7) {
    float b = fbm(p * .02), n = ns(p * .8);
    return vec3(.105, .115, .135) * (.55 + .8 * b) * (.85 + .3 * n);
  }
  if (i == 8) return liquid(p, vec3(.28, .115, .006), vec3(.95, .56, .09), vec3(1., .90, .55), t);
  vec3 a = cells(p / vec2(26., 15.));
  return vec3(.020, .030, .055) * (.5 + 2.2 * a.z) + vec3(.05, .08, .13) * smoothstep(.08, 0., a.y - a.x);
}

struct Hit {
  float s;
  vec3 q;
  vec3 n;
  float s2;
};
Hit trace(int b, vec3 ro, vec3 rd) {
  vec3 o = uR[b] * (ro - uC[b]), d = uR[b] * rd;
  vec3 m = 1. / (d + vec3(1e-6)), n = m * o, k = abs(m) * uH[b];
  vec3 t1 = -n - k, t2 = -n + k;
  float tN = max(max(t1.x, t1.y), t1.z), tF = min(min(t2.x, t2.y), t2.z);
  Hit h;
  h.s = 1e6;
  h.s2 = tF;
  if (tN > tF || tF < 0. || uH[b].x < .5) return h;
  h.s = tN;
  h.q = o + d * tN;
  h.n = -sign(d) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
  return h;
}

vec3 card(int b, Hit h) {
  vec3 q = h.q, H = uH[b], n = h.n;
  float inch = uIn[min(b, 1)];
  vec3 wn = transpose(uR[b]) * n;
  float sun = max(dot(wn, normalize(vec3(-.42, -.80, -.55))), 0.);
  vec2 uv, ex;  // uv px on the face, ex half extents
  if (abs(n.y) > .5) {
    uv = q.xz;
    ex = H.xz;
  } else if (abs(n.z) > .5) {
    uv = q.xy;
    ex = H.xy;
  } else {
    uv = q.zy;
    ex = H.zy;
  }
  float seed = dot(abs(n), vec3(3., 7., 13.));
  float fib = ns(vec2(uv.x * .9 + seed, uv.y * .22)) * .5 + ns(uv * 2.1 + seed) * .3 + fbm(uv * .02 + seed) * .5;
  vec3 c = vec3(.610, .395, .205) * (.80 + .28 * fib);
  float flute = .5 + .5 * sin(uv.x * 6.2831 / (.17 * inch));
  c *= 1. - .045 * flute * smoothstep(1.2, 3., .17 * inch);
  vec2 e = ex - abs(uv);
  float ed = min(e.x, e.y);
  c *= mix(.62, 1., smoothstep(0., .07 * inch + 1., ed));
  c += vec3(.20, .14, .08) * smoothstep(.10 * inch + 1.5, .05 * inch, ed) * smoothstep(0., .05 * inch + .6, ed);
  // the seam and the tape over it
  float tw = min(inch * .95, ex.y * .55);
  if (n.y < -.5 || n.y > .5) {
    c *= mix(.35, 1., smoothstep(.0, 1.4, abs(uv.y)));
    float a = smoothstep(tw, tw - 1., abs(uv.y));
    vec3 tc = uTape[min(b, 1)] * (.86 + .22 * ns(vec2(uv.x * .02, uv.y * .35)));
    c = mix(c, tc, a * .93);
  } else if (abs(n.x) > .5) {
    float a = smoothstep(tw, tw - 1., abs(uv.x)) *
              smoothstep(-H.y + min(inch * 2., H.y * .9) + 1., -H.y + min(inch * 2., H.y * .9), uv.y);
    c = mix(c, uTape[min(b, 1)] * .9, a * .93);
  } else if (n.z < -.5) {
    vec2 t = vec2(uv.x / ex.x, uv.y / ex.y) * .5 + .5;
    float ink = b == 0 ? texture(uP0, t, -.8).a : texture(uP1, t, -.8).a;
    c = mix(c, vec3(.055, .030, .018), ink * (.86 + .14 * ns(uv * .9)));
  }
  if (b == 1 && uSticker > .5 && (n.z > .5 || n.y > .5)) {
    float r = min(ex.x, ex.y) * .86;
    vec2 t = (n.z > .5 ? vec2(uv.x, -uv.y) : vec2(uv.x, uv.y)) / r * .5 + .5;
    vec4 s = texture(uStick, clamp(t, 0., 1.));
    if (all(greaterThan(t, vec2(0.))) && all(lessThan(t, vec2(1.)))) c = mix(c, s.rgb * s.rgb * 1.75, s.a * .96);
  }
  float up = max(-wn.y, 0.);
  vec3 l =
      vec3(1.10, 1.02, .90) * sun * 1.02 + vec3(.40, .47, .50) * (.42 + .58 * up) + vec3(.12, .09, .05) * max(wn.y, 0.);
  return c * l;
}

vec3 seaTop(vec2 xy, float d, float s, out float fr) {
  float far = clamp(d / uSky, 0., 1.);
  float lod = 1. - far;
  vec2 w = vec2(xy.x, s);
  float n = ns(vec2(w.x * .018 + uT * .25, w.y * .05 - uT * .35)) +
            .5 * ns(vec2(w.x * .05 - uT * .3, w.y * .11 + uT * .4)) + .25 * ns(vec2(w.x * .13, w.y * .2 - uT * .6));
  float sl = (n - .85) * mix(.9, .35, far);
  fr = clamp(mix(.34, .97, pow(far, .55)) + sl * .75, 0., 1.);
  vec3 body = vec3(.012, .155, .150);
  vec3 c = mix(body, sky(.05 + max(sl, 0.) * .5 + .45 * (1. - far), xy.x), fr * fr * .92);
  float gl = smoothstep(.98, 1.32, n + .42 * exp(-pow(abs(xy.x - uSun) / (uRes.x * .16), 2.)) * (.4 + far));
  c += vec3(1., .82, .52) * gl * .55 * lod;
  return c;
}

vec3 shade(vec2 p) {
  float yy[10];
  int li = 0;
  for (int i = 1; i < 10; i++) {
    yy[i] = uY[i] + wave(i, p.x);
    if (p.y > yy[i]) li = i;
  }
  vec3 ro = vec3(p, 0.), rd = vec3(0., K, 1.);
  Hit h = trace(0, ro, rd);
  int b = 0;
  Hit g = trace(1, ro, rd);
  if (g.s < h.s) {
    h = g;
    b = 1;
  }
  bool hb = h.s < 1e5;
  vec3 col;
  float d = 1e6, sI = 1e6;
  int j = li + 1;
  if (j < 10) {
    d = yy[j] - p.y;
    sI = d / K;
  }
  if (li == 0) {
    float d0 = uY[1] - p.y;
    d = max(d0 + (d - d0) * (1. - smoothstep(0., uSky * .9, d0)), 0.);
    sI = d / K;  // the horizon stays level
    if (d < uSky)
      sI = sI / (1. - d / uSky);
    else
      sI = 1e6;
    if (hb && h.s < sI)
      col = card(b, h);
    else if (d < uSky) {
      float fr;
      col = seaTop(p, d, sI, fr);
      float wob = (ns(vec2(p.x * .05, sI * .09 - uT * .8)) - .5) * 10. + (ns(vec2(p.x * .15, sI * .2 - uT)) - .5) * 4.;
      vec3 r0 = vec3(p.x + wob, yy[1], sI), r1 = vec3(0., -K, 1.);
      Hit a = trace(0, r0, r1);
      int ab = 0;
      Hit c2 = trace(1, r0, r1);
      if (c2.s < a.s) {
        a = c2;
        ab = 1;
      }
      if (a.s < 1e5) col = mix(col, card(ab, a) * vec3(.62, .80, .76), .62 * smoothstep(260., 20., a.s));
      if (hb) col = mix(col, card(b, h) * vec3(.40, .72, .74), .42);  // the wet part, seen through the surface
    } else
      col = sky((d - uSky) / max(uY[1] - uSky, 1.), p.x);
  } else {
    float dep = p.y - yy[li];
    vec3 back = mat(li, vec2(p.x, dep), uT);
    if (li == uTall && li == 3)
      back = mix(back, vec3(.057,.042,.037), .90 * (1. - smoothstep(uCalm-80.,uCalm+310.,p.x)));
    if (li == uTall && li == 2)
      back = mix(back, vec3(.92,.43,.028), .60 * (1. - smoothstep(uCalm-80.,uCalm+310.,p.x)));
    if (li == uTall && (li == 4 || li == 6 || li == 8))
      back = mix(back,
                 li == 4   ? vec3(.60, .78, .86)
                 : li == 6 ? vec3(.86, .33, .17)
                           : vec3(.93, .60, .13),
                 .80 * smoothstep(uCalm + 240., uCalm - 60., p.x));
    if (hb && h.s < sI) {
      vec3 c = card(b, h);
      if (li == 1) {
        float ca =
            pow(ns(vec2(h.q.x * .05 + uT * .5, h.q.z * .05)) * ns(vec2(h.q.x * .07 - uT * .4, h.q.y * .06 + 3.)), 1.5);
        c *= vec3(.36, .74, .80);
        c += c * ca * 1.9;
      } else if (li == 2)
        c *= vec3(1., .66, .20);
      else if (li == 6)
        c = c * vec3(1.12, .66, .48) + vec3(.05, .012, .004);
      else if (li == 8)
        c = c * vec3(1.1, .84, .42);
      else
        c = c * vec3(.72, .78, .86);
      float len = li == 1 ? 520. : li == 2 ? 260. : 760.;
      col = mix(back, c, exp(-h.s / len));

      col *= mix(.6, 1., smoothstep(0., 7., dep + h.s * K));
    } else if (j < 10 && sI < uD[j]) {
      float f = sI / uD[j];
      float wob = (ns(vec2(p.x * .03, sI * .06 - uT * .25)) - .5) * 9.;
      vec3 own = mat(j, vec2(p.x + wob * 3., sI * 1.7 + 8.), uT);
      float fre = .26 + .5 * f;
      if (j == 3 || j == 7) fre *= .35;
      if (j == 2) fre *= .7;
      vec3 rf = mat(li, vec2(p.x + wob * 4., max(yy[j] - yy[li] - sI * .5, 2.)), uT) * 1.5 + .03;
      col = mix(own * 1.12, rf, fre * .6);
      if (j == 5 || j == 6 || j == 8 || j == 4) col += own * .35 * (1. - f);
      vec3 r0 = vec3(p.x + wob, yy[j], sI), r1 = vec3(0., -K, 1.);
      Hit a = trace(0, r0, r1);
      int ab = 0;
      Hit c2 = trace(1, r0, r1);
      if (c2.s < a.s) {
        a = c2;
        ab = 1;
      }
      if (a.s < 1e5) {
        float m = j == 3 || j == 7 ? .2 : .66;
        col = mix(col, card(ab, a) * mix(vec3(1.), own * 1.6, .5), m * smoothstep(240., 10., a.s));
      }
      if (hb) col = mix(col, card(b, h) * mix(vec3(1.), own * 1.5 + .25, .55), .62);
      col = mix(col, back, smoothstep(.55, 1., f) * (hb ? 0. : 1.));
    } else
      col = back;
    col += mat(li, vec2(p.x, 3.), uT) * .9 * smoothstep(2.4, .4, dep);  // the lit cut edge
    col *= 1. - .35 * smoothstep(3., 1., d) * step(d, 3.);
  }
  // a clear shell: the inch that rounding adds
  if (uShell > .01) {
    Hit s = trace(2, ro, rd);
    if (s.s < 1e5 && s.s < sI) {
      vec3 H = uH[2];
      vec3 a = H - abs(s.q);
      a = mix(a, vec3(1e3), abs(s.n));
      float e = min(a.x, min(a.y, a.z));
      vec3 o = uR[2] * (ro - uC[2]), dd = uR[2] * rd;
      vec3 q2 = o + dd * s.s2;
      vec3 a2 = H - abs(q2);
      float m0 = min(a2.x, min(a2.y, a2.z));
      vec3 a3 = a2 + vec3(1e3) * vec3(equal(a2, vec3(m0)));
      float e2 = min(a3.x, min(a3.y, a3.z));
      vec3 wn = transpose(uR[2]) * s.n;
      vec3 gc = mix(vec3(.80, .93, .95), vec3(1.), max(-wn.y, 0.));
      col = mix(col, gc, uShell * (.10 + .14 * max(-wn.y, 0.) + .10 * smoothstep(H.x * .9, 0., e)));
      col = mix(col, uTape[1], uShell * .45 * smoothstep(1.8, .6, e2));
      col = mix(col, uTape[1], uShell * .95 * smoothstep(2.6, 1.4, e));
    }
  }
  // length plus girth, laid out as floats on a line. One float is uRope unit inches.
  if (uRope.z > .01) {
    float u = (p.x - uRope.x) / uRope.y;
    float k = floor(u);
    if (k >= 0. && k < uRope.z) {
      float yb = uY[1] + wave(1, uRope.x + (k + .5) * uRope.y) + 1.;
      vec2 c = vec2(uRope.x + (k + .5) * uRope.y, yb);
      float r = min(uRope.y * .44, 8.);
      vec2 v = clamp((p - c) / r, -2., 2.);
      float l = length(v);
      float over = step(uRope.w, k + .5);
      vec3 bc = mix(vec3(.94, .92, .84), vec3(.80, .045, .02), over);
      if (abs(k - uRopeGap) < .5 && over < .5) bc = vec3(.02, .05, .05);
      if (abs(p.y - yb) < 1. && l >= 1.) col = mix(col, vec3(.05), .7);
      vec3 nn = vec3(v, -sqrt(max(1. - l * l, 0.)));
      float lt = max(dot(nn, normalize(vec3(-.4, -.8, -.5))), 0.);
      vec3 cc = bc * (.30 + .85 * lt) + pow(lt, 30.) * .5;
      if (p.y > yb + 2.) cc *= vec3(.55, .8, .78);
      col = mix(col, cc, smoothstep(1., 1. - 1.4 / r, l));
    }
  }
  col = col / (1. + max(max(col.r, max(col.g, col.b)) - .82, 0.) * .55);
  vec3 display = pow(max(col, 0.), vec3(.4545));
  // Quiet the layer only under the type, leaving the falling side intact.
  float strength = 1. - smoothstep(uCalm, uCalm + 140., p.x);
  strength *= smoothstep(uText.x - 22., uText.x, p.y) * (1. - smoothstep(uText.y, uText.y + 24., p.y));
  bool dark = uTall == 1 || uTall == 3 || uTall == 5 || uTall == 7 || uTall == 9;
  vec3 safe = dark ? min(display, vec3(.43)) : max(display, vec3(.79, .57, .17));
  return mix(display, safe, strength);
}
float face(vec2 p) {  // which surface is under this point, to find the edges that need smoothing
  vec3 ro = vec3(p, 0.), rd = vec3(0., K, 1.);
  Hit a = trace(0, ro, rd), b = trace(1, ro, rd);
  float f = 0.;
  if (b.s < a.s) {
    a = b;
    f = 20.;
  }
  f = a.s < 1e5 ? f + 1. + dot(abs(a.n), vec3(1., 3., 5.)) : 0.;
  if (uShell > .01) {
    Hit s = trace(2, ro, rd);
    if (s.s < 1e5) {
      vec3 e = uH[2] - abs(s.q);
      e = mix(e, vec3(1e3), abs(s.n));
      f += min(e.x, min(e.y, e.z)) < 4. ? 500. * p.x : 100.;
    }
  }
  return f;
}
void main() {
  vec2 fc = gl_FragCoord.xy / uPx, p = vec2(fc.x, uRes.y - fc.y);
  float o = .75 / uPx, a = face(p + vec2(-o, -o)), b = face(p + vec2(o, -o)), c = face(p + vec2(-o, o)),
        d = face(p + vec2(o, o));
  bool edge = a != b || b != c || c != d;
  int n = edge ? 4 : 1;
  vec3 col = vec3(0.);
  vec2 q = edge ? vec2(-.125, -.375) / uPx : vec2(0.);
  for (int i = 0; i < n; i++) {
    col += shade(p + q);
    q = vec2(-q.y, q.x);
  }
  col /= float(n);
  col += (h1(gl_FragCoord.xy + fract(uT)) - .5) / 200.;
  O = vec4(col, 1.);
}
