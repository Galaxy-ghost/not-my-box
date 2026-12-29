out vec4 O;
uniform float uHero, uDark;
vec3 shade(vec2 p) {
  float surfaces[10];
  int layer = 0;
  for (int i = 1; i < 10; i++) {
    surfaces[i] = uLayerTop[i] + wave(i, p.x);
    if (p.y > surfaces[i]) layer = i;
  }
  vec3 color;
  float d = 1e6, distanceToSurface = 1e6;
  int j = layer + 1;
  if (j < 10) {
    d = surfaces[j] - p.y;
    distanceToSurface = d / projection;
  }
  if (layer == 0) {
    float d0 = uLayerTop[1] - p.y;
    d = max(d0 + (d - d0) * (1. - smoothstep(0., uSky * .9, d0)), 0.);
    distanceToSurface = d / projection;
    if (d < uSky) {
      float fr;
      color = waterSurface(p, d, distanceToSurface / (1. - d / uSky), fr);
    } else {
      float up = (d - uSky) / max(uLayerTop[1] - uSky, 1.);
      color = sky(up, p.x);
      color = mix(color, vec3(.20, .36, .45), smoothstep(1.2, 4.6, up) * .85);
    }
  } else {
    float depth = p.y - surfaces[layer];
    vec3 back = material(layer, vec2(uZoom > 1.05 ? p.x + 400. * smoothstep(1.05, 1.6, uZoom) : p.x, depth), uTime);
    if (j < 10 && distanceToSurface < uSurfaceDepth[j]) {
      float f = distanceToSurface / uSurfaceDepth[j];
      float wob = (valueNoise(vec2(p.x * .03, distanceToSurface * .06 - uTime * .25)) - .5) * 9.;
      vec3 own = material(j, vec2(p.x + wob * 3., distanceToSurface * 1.7 + 8.), uTime);
      float fre = .26 + .5 * f;
      if (j == 3 || j == 7) fre *= .35;
      if (j == 2) fre *= .7;
      vec3 rf = material(layer, vec2(p.x + wob * 4., max(surfaces[j] - surfaces[layer] - distanceToSurface * .5, 2.)),
                         uTime) *
                    1.5 +
                .03;
      color = mix(own * 1.12, rf, fre * .6);
      if (j == 5 || j == 6 || j == 8 || j == 4) color += own * .35 * (1. - f);
      color = mix(color, back, smoothstep(.55, 1., f));
    } else
      color = back;
    color += cutEdge(layer, vec3(p.x, depth, uTime));
    color *= 1. - .35 * smoothstep(3., 1., d) * step(d, 3.);
  }
  float darken = smoothstep(uHero + 6., uHero + 110., p.y) * uDark;
  color = mix(color, color * .10 + material(max(layer, 1), vec2(300., 60.), 0.) * .02, darken);
  return displayColor(color);
}
void main() {
  vec2 fc = gl_FragCoord.xy / uPixelRatio, p = vec2(fc.x, uViewport.y - fc.y) / uZoom + uCamera;
  O = vec4(shade(p) + (hashValue(gl_FragCoord.xy + fract(uTime)) - .5) / 200., 1.);
}
