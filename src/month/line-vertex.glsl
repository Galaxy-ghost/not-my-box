layout(location = 0) in vec4 a;      // x, y, u, v
layout(location = 1) in vec2 style;  // kind (0 pole, 1 rope, 2 cloth), shade
out vec4 line;
flat out int kind;
void main() {
  line = vec4(a.zw, style.y, 0.);
  kind = int(style.x);
  vec2 s = (a.xy - uCamera) * uZoom / uViewport;
  gl_Position = vec4(s.x * 2. - 1., 1. - s.y * 2., 0., 1.);
}
