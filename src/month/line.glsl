in vec4 line;
flat in int kind;
out vec4 O;
uniform sampler2D uFlags;
void main() {
  if (kind == 2) {
    vec4 c = texture(uFlags, line.xy);
    O = vec4(c.rgb * line.z, c.a);
    return;
  }
  float u = line.x, w = fwidth(u), a = smoothstep(1. + w * .5, 1. - w, abs(u));
  vec3 c;
  if (kind == 0)
    c = mix(vec3(.96, .93, .86), vec3(.50, .42, .33), smoothstep(-.6, 1., u));
  else {
    float tw = .5 + .5 * sin(line.y * 1.15 + u * 1.4);
    c = mix(vec3(.98, .95, .86), vec3(.70, .61, .47), tw * .75);
    c = mix(c, vec3(.10, .07, .05), smoothstep(.50, .85, abs(u)));
  }
  a *= line.z;
  O = vec4(c * a, a);
}
