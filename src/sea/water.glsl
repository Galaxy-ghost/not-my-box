out vec4 fragmentColor;
uniform vec3 uCenter[3];          // box centres, x / y down / depth
uniform vec3 uHalfSize[3];        // box half sizes
uniform mat3 uRotation[3];        // world -> box
uniform vec3 uTape[2];
uniform float uPixelsPerInch[2];  // px per inch for tape width
uniform sampler2D uOwnPrint, uReadPrint, uStick;
uniform float uShell, uSticker;
uniform vec4 uRope;      // x0, pitch px, beads shown, beads allowed
uniform float uRopeGap;  // bead index where length ends and girth begins
uniform vec2 uText;
uniform int uBand;
uniform int uRulingLayer;      // the layer that carries the ruling is kept calm behind the words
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
