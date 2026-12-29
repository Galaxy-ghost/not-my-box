flat in mat3 worldToBox;
flat in vec3 center, halfSize;
flat in vec4 settings, printInfo;
in vec2 point;
out vec4 O;
uniform bool uMirror;
uniform sampler2D uLabels, uLarge, uStrips;
uniform vec4 uGrid, uStripGrid;  // columns, rows, tile width, tile height in texels
uniform vec3 uOwn[10];
struct Hit {
  float distanceAlongRay;
  vec3 local;
  vec3 normal;
};
Hit trace(vec3 rayOrigin, vec3 direction) {
  vec3 o = worldToBox * (rayOrigin - center), d = worldToBox * direction, m = 1. / (d + vec3(1e-6)), normal = m * o,
       k = abs(m) * halfSize;
  vec3 t1 = -normal - k, t2 = -normal + k;
  float a = max(max(t1.x, t1.y), t1.z), b = min(min(t2.x, t2.y), t2.z);
  Hit h;
  h.distanceAlongRay = 1e6;
  if (a > b || b < 0.) return h;
  h.distanceAlongRay = a;
  h.local = o + d * a;
  h.normal = -sign(d) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
  return h;
}
float inkAt(sampler2D atlas, vec4 g, float tile, vec2 t, float facePx) {
  vec2 cell = vec2(mod(tile, g.x), floor(tile / g.x));
  float lod = clamp(log2(g.z / max(facePx, 1.)) - .4, 0., 4.);
  return textureLod(atlas, (cell + clamp(t, .01, .99)) / g.xy, lod).a;
}
vec3 cardboard(Hit h) {
  vec3 local = h.local, H = halfSize, normal = h.normal;
  float inch = printInfo.x;
  vec3 worldNormal = transpose(worldToBox) * normal;
  float sun = max(dot(worldNormal, normalize(vec3(-.42, -.80, -.55))), 0.);
  vec2 uv, ex;
  if (abs(normal.y) > .5) {
    uv = local.xz;
    ex = H.xz;
  } else if (abs(normal.z) > .5) {
    uv = local.xy;
    ex = H.xy;
  } else {
    uv = local.zy;
    ex = H.zy;
  }
  float grain = max(28. / max(inch, 1.), 1.);  // small boxes keep the fibre of the large one
  vec2 fv = uv * min(grain, 3.);
  float seed = dot(abs(normal), vec3(3., 7., 13.)) + settings.y * 1.7;
  float fib = valueNoise(vec2(fv.x * .9 + seed, fv.y * .22)) * .5 + valueNoise(fv * 2.1 + seed) * .3 +
              fbm(fv * .02 + seed) * .5;
  vec3 board = vec3(.610, .395, .205) * (.93 + .14 * hashValue(vec2(floor(settings.y), 3.)));
  vec3 c = board * (.80 + .28 * fib);
  vec2 e = ex - abs(uv);
  float ed = min(e.x, e.y);
  c *= mix(.62, 1., smoothstep(0., .07 * inch + 1., ed));
  c += vec3(.20, .14, .08) * smoothstep(.10 * inch + 1.5, .05 * inch, ed) * smoothstep(0., .05 * inch + .6, ed);
  float tw = min(inch * .95, ex.y * .55);
  vec3 tape = mix(vec3(.72, .66, .52), vec3(.62, .030, .018), settings.z);
  float edgeWidth = .7 / uZoom;
  if (abs(normal.y) > .5) {
    c *= mix(.35, 1., smoothstep(.0, 1.4, abs(uv.y)));
    c = mix(c, tape * (.86 + .22 * valueNoise(vec2(uv.x * .02, uv.y * .35))),
            smoothstep(tw + edgeWidth, tw - edgeWidth, abs(uv.y)) * .93);
  } else if (abs(normal.x) > .5) {
    c = mix(c, tape * .9,
            smoothstep(tw + edgeWidth, tw - edgeWidth, abs(uv.x)) * step(uv.y, -H.y + min(inch * 2., H.y * .9)) * .93);
  } else if (normal.z < -.5) {
    vec2 t = uv / ex * .5 + .5;
    float px = 2. * ex.x * uZoom * uPixelRatio;
    float ink = printInfo.z > .5 ? textureLod(uLarge, t, clamp(log2(1024. / px) - .4, 0., 6.)).a
                                 : inkAt(uLabels, uGrid, settings.y, t, px);
    c = mix(c, vec3(.055, .030, .018), ink * (.86 + .14 * valueNoise(uv * .9)));
  }
  float up = max(-worldNormal.y, 0.);
  c *= vec3(1.10, 1.02, .90) * sun * 1.02 + vec3(.40, .47, .50) * (.42 + .58 * up) +
       vec3(.12, .09, .05) * max(worldNormal.y, 0.);
  if (settings.w > .001) {  // a row of the table: white paper with its own numbers on it
    vec2 t = uv / ex * .5 + .5;
    float ink = normal.z < -.5 ? inkAt(uStrips, uStripGrid, printInfo.w, t, 2. * ex.x * uZoom * uPixelRatio) : 0.;
    vec3 p = mix(vec3(.90, .87, .79), vec3(.035, .05, .05), ink) * (normal.z < -.5 ? 1. : .7);
    c = mix(c, p, settings.w);
  }
  return c * (1. + printInfo.y);
}
vec4 seen(vec2 p, Hit h) {  // colour and how much of the sea it hides
  vec3 c = cardboard(h);
  float lift = settings.x;
  if (lift > .5) {
    float yS = uLayerTop[1] - lift + wave(1, p.x) * (1. - .42 * lift / uSky),
          distanceToSurface = (yS - p.y) / projection;
    c = mix(c, vec3(.80, .74, .60), .17 * smoothstep(0., uSky, lift));
    return h.distanceAlongRay < distanceToSurface ? vec4(c, 1.) : vec4(c * vec3(.40, .72, .74), .45);
  }
  float surfaces[10];
  int layer = 0;
  for (int i = 1; i < 10; i++) {
    surfaces[i] = uLayerTop[i] + wave(i, p.x);
    if (p.y > surfaces[i]) layer = i;
  }
  int j = layer + 1;
  float distanceToSurface = j < 10 ? (surfaces[j] - p.y) / projection : 1e6;
  if (layer == 0) return h.distanceAlongRay < distanceToSurface ? vec4(c, 1.) : vec4(c * vec3(.40, .72, .74), .42);
  if (h.distanceAlongRay < distanceToSurface) {
    if (layer == 1) {
      float caustic = pow(valueNoise(vec2(h.local.x * .05 + uTime * .5, h.local.z * .05)) *
                              valueNoise(vec2(h.local.x * .07 - uTime * .4, h.local.y * .06 + 3.)),
                          1.5);
      c *= vec3(.36, .74, .80);
      c += c * caustic * 1.9;
    } else if (layer == 2)
      c *= vec3(1., .66, .20);
    else if (layer == 6)
      c = c * vec3(1.12, .66, .48) + vec3(.05, .012, .004);
    else if (layer == 8)
      c = c * vec3(1.1, .84, .42);
    else
      c *= vec3(.72, .78, .86);
    c *= mix(.6, 1., smoothstep(0., 7., p.y - surfaces[layer] + h.distanceAlongRay * projection));
    return vec4(c, exp(-h.distanceAlongRay / (layer == 1 ? 520. : layer == 2 ? 260. : 760.)));
  }
  return vec4(c * mix(vec3(1.), uOwn[j] * 1.5 + .25, .55), .62);
}
void main() {
  if (uMirror) {
    float lift = settings.x, yS = uLayerTop[1] - lift + wave(1, point.x),
          distanceToSurface = (yS - point.y) / projection;
    if (point.y > uLayerTop[1] + wave(1, point.x) - 1.) discard;
    float wob = (valueNoise(vec2(point.x * .05, distanceToSurface * .09 - uTime * .8)) - .5) * 10. +
                (valueNoise(vec2(point.x * .15, distanceToSurface * .2 - uTime)) - .5) * 4.;
    Hit a = trace(vec3(point.x + wob, yS, distanceToSurface), vec3(0., -projection, 1.));
    if (a.distanceAlongRay > 1e5 || a.distanceAlongRay < 0.) discard;
    float alpha = .5 * smoothstep(200., 10., a.distanceAlongRay) * (1. - settings.w);
    O = vec4(displayColor(cardboard(a) * vec3(.62, .80, .76)) * alpha, alpha);
    return;
  }
  float o = 1. / (uPixelRatio * uZoom);
  vec3 direction = vec3(0., projection, 1.);
  vec4 sum = vec4(0.);
  vec2 r[4] = vec2[4](vec2(-.125, -.375), vec2(.375, -.125), vec2(.125, .375), vec2(-.375, .125));
  Hit h[4];
  float id = 0.;
  bool same = true;
  for (int i = 0; i < 4; i++) {
    h[i] = trace(vec3(point + r[i] * o, 0.), direction);
    float k = h[i].distanceAlongRay > 1e5 ? 0. : 1. + dot(abs(h[i].normal), vec3(1., 3., 5.));
    if (i == 0)
      id = k;
    else if (k != id)
      same = false;
  }
  if (same) {
    if (id < .5) discard;
    sum = seen(point + r[0] * o, h[0]);
    sum = vec4(displayColor(sum.rgb) * sum.a, sum.a);
  } else {
    for (int i = 0; i < 4; i++)
      if (h[i].distanceAlongRay < 1e5) {
        vec4 c = seen(point + r[i] * o, h[i]);
        sum += vec4(displayColor(c.rgb) * c.a, c.a);
      }
    sum *= .25;
  }
  O = sum;
}
