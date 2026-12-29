#version 300 es
precision highp float;
precision highp int;
out vec4 fragmentColor;
uniform vec2 uViewport;           // css px of the view
uniform float uPixelRatio;        // device px per css px
uniform float uTime, uSky;        // uSky = horizon height above the waterline
uniform float uLayerTop[10];      // uLayerTop[i] = top of layer i, page px, y down
uniform float uSurfaceDepth[10];  // how far back the top of layer i is visible, px
uniform sampler2D uWave;          // row i = displacement of interface i across the width
uniform vec3 uCenter[3];          // box centres, x / y down / depth
uniform vec3 uHalfSize[3];        // box half sizes
uniform mat3 uRotation[3];        // world -> box
uniform vec3 uTape[2];
uniform float uPixelsPerInch[2];  // px per inch for tape width
uniform sampler2D uOwnPrint, uReadPrint, uStick;
uniform float uShell, uSticker;
uniform vec4 uRope;      // x0, pitch px, beads shown, beads allowed
uniform float uRopeGap;  // bead index where length ends and girth begins
uniform float uSun, uTextRight;
uniform vec2 uText;
uniform int uBand;
uniform int uRulingLayer;      // the layer that carries the ruling is kept calm behind the words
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

vec3 stillBand(vec2 p) {
  vec3 color = material(uBand, p, 4.);
  float quiet = 1. - smoothstep(uTextRight, uTextRight + min(380., uViewport.x * .3), p.x);
  if (uBand == 8) color = mix(color, vec3(.95, .55, .09), .81 * quiet);
  if (uBand == 7) color *= 1. - .54 * quiet;
  if (uBand == 9) color *= 1. - .58 * quiet;
  color += cutEdge(uBand, vec3(p, 4.));
  color *= .65 + .35 * smoothstep(1., 3., uViewport.y - p.y);
  vec3 display = displayColor(color);
  return mix(display, legible(display, uBand), quiet * smoothstep(3., 9., p.y));
}

struct Hit {
  float enter;
  vec3 point;
  vec3 normal;
  float exitDistance;
};
Hit trace(int box, vec3 rayOrigin, vec3 rayDirection) {
  vec3 origin = uRotation[box] * (rayOrigin - uCenter[box]), direction = uRotation[box] * rayDirection;
  vec3 inverseDirection = 1. / (direction + vec3(1e-6)), offset = inverseDirection * origin,
       extent = abs(inverseDirection) * uHalfSize[box];
  vec3 entry = -offset - extent, leaving = -offset + extent;
  float nearDistance = max(max(entry.x, entry.y), entry.z), farDistance = min(min(leaving.x, leaving.y), leaving.z);
  Hit hit;
  hit.enter = 1e6;
  hit.exitDistance = farDistance;
  if (nearDistance > farDistance || farDistance < 0. || uHalfSize[box].x < .5) return hit;
  hit.enter = nearDistance;
  hit.point = origin + direction * nearDistance;
  hit.normal = -sign(direction) * step(entry.yzx, entry.xyz) * step(entry.zxy, entry.xyz);
  return hit;
}

vec3 cardboard(int box, Hit hit) {
  vec3 point = hit.point, halfSize = uHalfSize[box], normal = hit.normal;
  float inch = uPixelsPerInch[min(box, 1)];
  vec3 worldNormal = transpose(uRotation[box]) * normal;
  float sun = max(dot(worldNormal, normalize(vec3(-.42, -.80, -.55))), 0.);
  vec2 uv, bounds;  // uv px on the face, bounds half extents
  if (abs(normal.y) > .5) {
    uv = point.xz;
    bounds = halfSize.xz;
  } else if (abs(normal.z) > .5) {
    uv = point.xy;
    bounds = halfSize.xy;
  } else {
    uv = point.zy;
    bounds = halfSize.zy;
  }
  float seed = dot(abs(normal), vec3(3., 7., 13.));
  float fibers = valueNoise(vec2(uv.x * .9 + seed, uv.y * .22)) * .5 + valueNoise(uv * 2.1 + seed) * .3 +
                 fbm(uv * .02 + seed) * .5;
  vec3 color = vec3(.610, .395, .205) * (.80 + .28 * fibers);
  float flute = .5 + .5 * sin(uv.x * 6.2831 / (.17 * inch));
  color *= 1. - .045 * flute * smoothstep(1.2, 3., .17 * inch);
  vec2 e = bounds - abs(uv);
  float edgeDistance = min(e.x, e.y);
  color *= mix(.62, 1., smoothstep(0., .07 * inch + 1., edgeDistance));
  color += vec3(.20, .14, .08) * smoothstep(.10 * inch + 1.5, .05 * inch, edgeDistance) *
           smoothstep(0., .05 * inch + .6, edgeDistance);
  // the seam and the tape over it
  float tapeWidth = min(inch * .95, bounds.y * .55);
  if (normal.y < -.5 || normal.y > .5) {
    color *= mix(.35, 1., smoothstep(.0, 1.4, abs(uv.y)));
    float a = smoothstep(tapeWidth, tapeWidth - 1., abs(uv.y));
    vec3 tapeColor = uTape[min(box, 1)] * (.86 + .22 * valueNoise(vec2(uv.x * .02, uv.y * .35)));
    color = mix(color, tapeColor, a * .93);
  } else if (abs(normal.x) > .5) {
    float a = smoothstep(tapeWidth, tapeWidth - 1., abs(uv.x)) *
              smoothstep(-halfSize.y + min(inch * 2., halfSize.y * .9) + 1.,
                         -halfSize.y + min(inch * 2., halfSize.y * .9), uv.y);
    color = mix(color, uTape[min(box, 1)] * .9, a * .93);
  } else if (normal.z < -.5) {
    vec2 t = vec2(uv.x / bounds.x, uv.y / bounds.y) * .5 + .5;
    float ink = box == 0 ? texture(uOwnPrint, t, -.8).a : texture(uReadPrint, t, -.8).a;
    color = mix(color, vec3(.055, .030, .018), ink * (.86 + .14 * valueNoise(uv * .9)));
  }
  if (box == 1 && uSticker > .5 && (normal.z > .5 || normal.y > .5)) {
    float r = min(bounds.x, bounds.y) * .86;
    vec2 t = (normal.z > .5 ? vec2(uv.x, -uv.y) : vec2(uv.x, uv.y)) / r * .5 + .5;
    vec4 s = texture(uStick, clamp(t, 0., 1.));
    if (all(greaterThan(t, vec2(0.))) && all(lessThan(t, vec2(1.))))
      color = mix(color, s.rgb * s.rgb * 1.75, s.a * .96);
  }
  float up = max(-worldNormal.y, 0.);
  vec3 light = vec3(1.10, 1.02, .90) * sun * 1.02 + vec3(.40, .47, .50) * (.42 + .58 * up) +
               vec3(.12, .09, .05) * max(worldNormal.y, 0.);
  return color * light;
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

vec3 shade(vec2 p) {
  float surfaces[10];
  int layer = 0;
  for (int i = 1; i < 10; i++) {
    surfaces[i] = uLayerTop[i] + wave(i, p.x);
    if (p.y > surfaces[i]) layer = i;
  }
  vec3 rayOrigin = vec3(p, 0.), rayDirection = vec3(0., projection, 1.);
  Hit hit = trace(0, rayOrigin, rayDirection);
  int box = 0;
  Hit carrierHit = trace(1, rayOrigin, rayDirection);
  if (carrierHit.enter < hit.enter) {
    hit = carrierHit;
    box = 1;
  }
  bool hitsBox = hit.enter < 1e5;
  vec3 color;
  float gap = 1e6, surfaceDistance = 1e6;
  int below = layer + 1;
  if (below < 10) {
    gap = surfaces[below] - p.y;
    surfaceDistance = gap / projection;
  }
  if (layer == 0) {
    float d0 = uLayerTop[1] - p.y;
    gap = max(d0 + (gap - d0) * (1. - smoothstep(0., uSky * .9, d0)), 0.);
    surfaceDistance = gap / projection;  // the horizon stays level
    if (gap < uSky)
      surfaceDistance = surfaceDistance / (1. - gap / uSky);
    else
      surfaceDistance = 1e6;
    if (hitsBox && hit.enter < surfaceDistance)
      color = cardboard(box, hit);
    else if (gap < uSky) {
      float reflection;
      color = waterSurface(p, gap, surfaceDistance, reflection);
      float wobble = (valueNoise(vec2(p.x * .05, surfaceDistance * .09 - uTime * .8)) - .5) * 10. +
                     (valueNoise(vec2(p.x * .15, surfaceDistance * .2 - uTime)) - .5) * 4.;
      vec3 reflectionOrigin = vec3(p.x + wobble, surfaces[1], surfaceDistance),
           reflectionDirection = vec3(0., -projection, 1.);
      Hit reflected = trace(0, reflectionOrigin, reflectionDirection);
      int reflectionBox = 0;
      Hit otherHit = trace(1, reflectionOrigin, reflectionDirection);
      if (otherHit.enter < reflected.enter) {
        reflected = otherHit;
        reflectionBox = 1;
      }
      if (reflected.enter < 1e5)
        color = mix(color, cardboard(reflectionBox, reflected) * vec3(.62, .80, .76),
                    .62 * smoothstep(260., 20., reflected.enter));
      if (hitsBox)
        color = mix(color, cardboard(box, hit) * vec3(.40, .72, .74), .42);  // the wet part, seen through the surface
    } else
      color = sky((gap - uSky) / max(uLayerTop[1] - uSky, 1.), p.x);
  } else {
    float depth = p.y - surfaces[layer];
    vec3 back = material(layer, vec2(p.x, depth), uTime);
    if (layer == uRulingLayer && layer == 3)
      back = mix(back, vec3(.057, .042, .037), .90 * (1. - smoothstep(uTextRight - 80., uTextRight + 310., p.x)));
    if (layer == uRulingLayer && layer == 2)
      back = mix(back, vec3(.92, .43, .028), .60 * (1. - smoothstep(uTextRight - 80., uTextRight + 310., p.x)));
    if (layer == uRulingLayer && (layer == 4 || layer == 6 || layer == 8))
      back = mix(back,
                 layer == 4   ? vec3(.60, .78, .86)
                 : layer == 6 ? vec3(.86, .33, .17)
                              : vec3(.93, .60, .13),
                 .80 * smoothstep(uTextRight + 240., uTextRight - 60., p.x));
    if (hitsBox && hit.enter < surfaceDistance) {
      vec3 boxColor = cardboard(box, hit);
      if (layer == 1) {
        float caustic = pow(valueNoise(vec2(hit.point.x * .05 + uTime * .5, hit.point.z * .05)) *
                                valueNoise(vec2(hit.point.x * .07 - uTime * .4, hit.point.y * .06 + 3.)),
                            1.5);
        boxColor *= vec3(.36, .74, .80);
        boxColor += boxColor * caustic * 1.9;
      } else if (layer == 2)
        boxColor *= vec3(1., .66, .20);
      else if (layer == 6)
        boxColor = boxColor * vec3(1.12, .66, .48) + vec3(.05, .012, .004);
      else if (layer == 8)
        boxColor = boxColor * vec3(1.1, .84, .42);
      else
        boxColor = boxColor * vec3(.72, .78, .86);
      float attenuation = layer == 1 ? 520. : layer == 2 ? 260. : 760.;
      color = mix(back, boxColor, exp(-hit.enter / attenuation));

      color *= mix(.6, 1., smoothstep(0., 7., depth + hit.enter * projection));
    } else if (below < 10 && surfaceDistance < uSurfaceDepth[below]) {
      float f = surfaceDistance / uSurfaceDepth[below];
      float wobble = (valueNoise(vec2(p.x * .03, surfaceDistance * .06 - uTime * .25)) - .5) * 9.;
      vec3 own = material(below, vec2(p.x + wobble * 3., surfaceDistance * 1.7 + 8.), uTime);
      float reflectivity = .26 + .5 * f;
      if (below == 3 || below == 7) reflectivity *= .35;
      if (below == 2) reflectivity *= .7;
      vec3 reflectedLayer =
          material(layer, vec2(p.x + wobble * 4., max(surfaces[below] - surfaces[layer] - surfaceDistance * .5, 2.)),
                   uTime) *
              1.5 +
          .03;
      color = mix(own * 1.12, reflectedLayer, reflectivity * .6);
      if (below == 5 || below == 6 || below == 8 || below == 4) color += own * .35 * (1. - f);
      vec3 reflectionOrigin = vec3(p.x + wobble, surfaces[below], surfaceDistance),
           reflectionDirection = vec3(0., -projection, 1.);
      Hit reflected = trace(0, reflectionOrigin, reflectionDirection);
      int reflectionBox = 0;
      Hit otherHit = trace(1, reflectionOrigin, reflectionDirection);
      if (otherHit.enter < reflected.enter) {
        reflected = otherHit;
        reflectionBox = 1;
      }
      if (reflected.enter < 1e5) {
        float m = below == 3 || below == 7 ? .2 : .66;
        color = mix(color, cardboard(reflectionBox, reflected) * mix(vec3(1.), own * 1.6, .5),
                    m * smoothstep(240., 10., reflected.enter));
      }
      if (hitsBox) color = mix(color, cardboard(box, hit) * mix(vec3(1.), own * 1.5 + .25, .55), .62);
      color = mix(color, back, smoothstep(.55, 1., f) * (hitsBox ? 0. : 1.));
    } else
      color = back;
    color += cutEdge(layer, vec3(p.x, depth, uTime));
    color *= 1. - .35 * smoothstep(3., 1., gap) * step(gap, 3.);
  }
  // a clear shell: the inch that rounding adds
  if (uShell > .01) {
    Hit s = trace(2, rayOrigin, rayDirection);
    if (s.enter < 1e5 && s.enter < surfaceDistance) {
      vec3 H = uHalfSize[2];
      vec3 a = H - abs(s.point);
      a = mix(a, vec3(1e3), abs(s.normal));
      float e = min(a.x, min(a.y, a.z));
      vec3 o = uRotation[2] * (rayOrigin - uCenter[2]), dd = uRotation[2] * rayDirection;
      vec3 q2 = o + dd * s.exitDistance;
      vec3 a2 = H - abs(q2);
      float m0 = min(a2.x, min(a2.y, a2.z));
      vec3 a3 = a2 + vec3(1e3) * vec3(equal(a2, vec3(m0)));
      float e2 = min(a3.x, min(a3.y, a3.z));
      vec3 worldNormal = transpose(uRotation[2]) * s.normal;
      vec3 gc = mix(vec3(.80, .93, .95), vec3(1.), max(-worldNormal.y, 0.));
      color = mix(color, gc, uShell * (.10 + .14 * max(-worldNormal.y, 0.) + .10 * smoothstep(H.x * .9, 0., e)));
      color = mix(color, uTape[1], uShell * .45 * smoothstep(1.8, .6, e2));
      color = mix(color, uTape[1], uShell * .95 * smoothstep(2.6, 1.4, e));
    }
  }
  // length plus girth, laid out as floats on a line. One float is uRope unit inches.
  if (uRope.z > .01) {
    float u = (p.x - uRope.x) / uRope.y;
    float k = floor(u);
    if (k >= 0. && k < uRope.z) {
      float yb = uLayerTop[1] + wave(1, uRope.x + (k + .5) * uRope.y) + 1.;
      vec2 c = vec2(uRope.x + (k + .5) * uRope.y, yb);
      float r = min(uRope.y * .44, 8.);
      vec2 v = clamp((p - c) / r, -2., 2.);
      float l = length(v);
      float over = step(uRope.w, k + .5);
      vec3 bc = mix(vec3(.94, .92, .84), vec3(.80, .045, .02), over);
      if (abs(k - uRopeGap) < .5 && over < .5) bc = vec3(.02, .05, .05);
      if (abs(p.y - yb) < 1. && l >= 1.) color = mix(color, vec3(.05), .7);
      vec3 nn = vec3(v, -sqrt(max(1. - l * l, 0.)));
      float lt = max(dot(nn, normalize(vec3(-.4, -.8, -.5))), 0.);
      vec3 cc = bc * (.30 + .85 * lt) + pow(lt, 30.) * .5;
      if (p.y > yb + 2.) cc *= vec3(.55, .8, .78);
      color = mix(color, cc, smoothstep(1., 1. - 1.4 / r, l));
    }
  }
  vec3 display = displayColor(color);
  if (layer > 0) {
    float labels = 1. - smoothstep(uRope.x + 145., uRope.x + 240., p.x);
    float depth = p.y - surfaces[layer];
    labels *= 1. - smoothstep(62., 100., depth);
    if (uRope.z > 0.) labels = 1.;
    display = mix(display, legible(display, layer), labels * smoothstep(2., 5., depth));
  }
  // Quiet the layer only under the type, leaving the falling side intact.
  float strength = 1. - smoothstep(uTextRight, uTextRight + 140., p.x);
  strength *= smoothstep(uText.x - 40., uText.x - 18., p.y) * (1. - smoothstep(uText.y, uText.y + 24., p.y));
  return mix(display, legible(display, uRulingLayer), strength);
}
float face(vec2 p) {  // which surface is under this point, to find the edges that need smoothing
  vec3 rayOrigin = vec3(p, 0.), rayDirection = vec3(0., projection, 1.);
  Hit hit = trace(0, rayOrigin, rayDirection), other = trace(1, rayOrigin, rayDirection);
  float surfaceId = 0.;
  if (other.enter < hit.enter) {
    hit = other;
    surfaceId = 20.;
  }
  surfaceId = hit.enter < 1e5 ? surfaceId + 1. + dot(abs(hit.normal), vec3(1., 3., 5.)) : 0.;
  if (uShell > .01) {
    Hit shell = trace(2, rayOrigin, rayDirection);
    if (shell.enter < 1e5) {
      vec3 e = uHalfSize[2] - abs(shell.point);
      e = mix(e, vec3(1e3), abs(shell.normal));
      surfaceId += min(e.x, min(e.y, e.z)) < 4. ? 500. * p.x : 100.;
    }
  }
  return surfaceId;
}
void main() {
  vec2 pixel = gl_FragCoord.xy / uPixelRatio, p = vec2(pixel.x, uViewport.y - pixel.y);
  if (uBand > 0) {
    fragmentColor = vec4(stillBand(p), 1.);
    return;
  }
  float radius = .75 / uPixelRatio, upperLeft = face(p + vec2(-radius, -radius)),
        upperRight = face(p + vec2(radius, -radius)), lowerLeft = face(p + vec2(-radius, radius)),
        lowerRight = face(p + vec2(radius, radius));
  bool edge = upperLeft != upperRight || upperRight != lowerLeft || lowerLeft != lowerRight;
  int sampleCount = edge ? 4 : 1;
  vec3 color = vec3(0.);
  vec2 offset = edge ? vec2(-.125, -.375) / uPixelRatio : vec2(0.);
  for (int i = 0; i < sampleCount; i++) {
    color += shade(p + offset);
    offset = vec2(-offset.y, offset.x);
  }
  color /= float(sampleCount);
  color += (hashValue(gl_FragCoord.xy + fract(uTime)) - .5) / 200.;
  fragmentColor = vec4(color, 1.);
}
