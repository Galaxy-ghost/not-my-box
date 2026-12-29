#version 300 es
precision highp float;
precision highp int;
uniform vec2 uViewport;           // css px of the view
uniform float uPixelRatio;        // device px per css px
uniform float uTime, uSky;        // uSky = horizon height above the waterline
uniform float uLayerTop[10];      // uLayerTop[i] = top of layer i, page px, y down
uniform float uSurfaceDepth[10];  // how far back the top of layer i is visible, px
uniform sampler2D uWave;          // row i = displacement of interface i across the width
uniform float uSun, uTextRight;
const float projection = .25;  // how much depth lifts a point on screen

float hashValue(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p * 8. + .5)));
  uint n = q.x * 1597334677u ^ q.y * 3812015801u;
  n = (n ^ (n >> 16)) * 2654435769u;
  n ^= n >> 15;
  n *= 2246822519u;
  return float((n ^ (n >> 13)) >> 8) / 16777215.;
}
vec2 hashPair(vec2 p) { return vec2(hashValue(p), hashValue(p + 17.7)); }
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hashValue(i), hashValue(i + vec2(1, 0)), f.x),
             mix(hashValue(i + vec2(0, 1)), hashValue(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) {
    s += a * valueNoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1;
    a *= .5;
  }
  return s;
}
float wave(int i, float x) { return texture(uWave, vec2(x / uViewport.x, (float(i) + .5) / 10.)).r; }
vec3 cells(vec2 p) {  // F1, F2, id
  vec2 i = floor(p), f = fract(p);
  float a = 9., b = 9., id = 0.;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), o = hashPair(i + g);
      float d = length(g + o - f);
      if (d < a) {
        b = a;
        a = d;
        id = hashValue(i + g + 9.1);
      } else if (d < b)
        b = d;
    }
  return vec3(a, b, id);
}

vec3 sky(float up, float x) {  // up: 0 at horizon, 1 at the top
  vec3 c = mix(vec3(.93, .80, .60), vec3(.62, .74, .75), smoothstep(0., .55, up));
  c = mix(c, vec3(.44, .60, .66), smoothstep(.4, 1.4, up));
  float g = exp(-pow(abs(x - uSun) / (uViewport.x * .34), 2.) - up * 3.2);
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

vec3 material(int i, vec2 p, float t) {  // p.y = depth below the top of the layer
  if (i == 1) {
    float d = max(p.y, 0.);
    vec3 c = mix(vec3(.010, .150, .150), vec3(.0015, .026, .034), 1. - exp(-d / 210.));
    float a = p.x + p.y * .42;
    float r = valueNoise(vec2(a * .011, t * .11)) * valueNoise(vec2(a * .027 + 7., t * .16));
    float r2 = valueNoise(vec2((p.x + p.y * .3) * .05, t * .3));
    c += vec3(.05, .30, .24) * r * (.55 + .45 * r2) * exp(-d / 190.);
    return c;
  }
  if (i == 2) {
    float s = fbm(p * vec2(.008, .03) + vec2(t * .01, 0.));
    vec3 c = mix(vec3(.98, .50, .035), vec3(.62, .20, .004), smoothstep(0., 80., p.y + s * 40. - 10.));
    vec2 g = p / 27.;
    vec2 id = floor(g);
    vec2 o = hashPair(id) * .6 + .2;
    float r = mix(.03, .12, hashValue(id + 3.));
    if (hashValue(id + 8.) > .55) {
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
    c *= .72 + .5 * valueNoise(p * .35);
    c = mix(c, vec3(.050, .038, .034), .80 * smoothstep(330., 150., p.x));
    return c * (1. + .35 * smoothstep(26., 0., p.y));
  }
  if (i == 4) {
    vec2 g = vec2(p.x + p.y * .55, p.y * 1.15) / 38.;
    vec2 id = floor(g), f = fract(g);
    float tri = step(1., f.x + f.y);
    float k = hashValue(id + tri * 51.);
    vec2 g2 = vec2(p.x - p.y * .8, p.y * .9 + p.x * .2) / 21.;
    vec2 f2 = fract(g2);
    float k2 = hashValue(floor(g2) + step(1., f2.x + f2.y) * 13. + 4.);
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
    float b = valueNoise(vec2(p.x * .006, p.y * 1.7)) * .6 + valueNoise(vec2(p.x * .02 + 9., p.y * .8)) * .4;
    float s = .5 + .5 * sin(p.x * .0033 + 1.2 + fbm(p * vec2(.002, .006)) * 3.);
    vec3 c = vec3(.050, .060, .070) * (.62 + .8 * b);
    c += vec3(.060, .072, .082) * pow(s, 3.) * (.5 + b);
    return c * (1. + 1.1 * exp(-p.y / 9.));
  }
  if (i == 6)
    return mix(liquid(p, vec3(.20, .034, .012), vec3(.80, .235, .100), vec3(1., .72, .54), t), vec3(.86, .33, .17),
               .62 * smoothstep(330., 120., p.x));
  if (i == 7) {
    float b = fbm(p * .02), n = valueNoise(p * .8);
    return vec3(.105, .115, .135) * (.55 + .8 * b) * (.85 + .3 * n);
  }
  if (i == 8) return liquid(p, vec3(.28, .115, .006), vec3(.95, .56, .09), vec3(1., .90, .55), t);
  vec3 a = cells(p / vec2(26., 15.));
  return vec3(.020, .030, .055) * (.5 + 2.2 * a.z) + vec3(.05, .08, .13) * smoothstep(.08, 0., a.y - a.x);
}

vec3 cutEdge(int layer, vec3 p) {
  return material(layer, vec2(p.x, 3.), p.z) * .9 * (1. - smoothstep(.4, 2.4, p.y));
}

vec3 displayColor(vec3 color) {
  color /= 1. + max(max(color.r, max(color.g, color.b)) - .82, 0.) * .55;
  return pow(max(color, 0.), vec3(.4545));
}

vec3 legible(vec3 display, int layer) {
  return layer % 2 == 1 ? min(display, vec3(.43)) : max(display, vec3(.80, .59, .20));
}

vec3 waterSurface(vec2 xy, float d, float s, out float fr) {
  float far = clamp(d / uSky, 0., 1.);
  float lod = 1. - far;
  vec2 w = vec2(xy.x, s);
  float n = valueNoise(vec2(w.x * .018 + uTime * .25, w.y * .05 - uTime * .35)) +
            .5 * valueNoise(vec2(w.x * .05 - uTime * .3, w.y * .11 + uTime * .4)) +
            .25 * valueNoise(vec2(w.x * .13, w.y * .2 - uTime * .6));
  float sl = (n - .85) * mix(.9, .35, far);
  fr = clamp(mix(.34, .97, pow(far, .55)) + sl * .75, 0., 1.);
  vec3 body = vec3(.012, .155, .150);
  vec3 c = mix(body, sky(.05 + max(sl, 0.) * .5 + .45 * (1. - far), xy.x), fr * fr * .92);
  float gl = smoothstep(.98, 1.32, n + .42 * exp(-pow(abs(xy.x - uSun) / (uViewport.x * .16), 2.)) * (.4 + far));
  c += vec3(1., .82, .52) * gl * .55 * lod;
  return c;
}

