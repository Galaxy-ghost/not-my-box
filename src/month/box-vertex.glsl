layout(location = 0) in vec4 placement;   // centre x, centre y (already lifted by its row), row lift px, label tile
layout(location = 1) in vec4 dimensions;  // half sizes along box x, y, z in px, red tape 0..1
layout(location = 2) in vec4 angles;      // yaw, pitch, roll, paper 0..1 (1 = still a row of the table)
layout(location = 3) in vec4 printing;    // px per inch, glow, 1 = use the large label, strip tile
uniform bool uMirror;
flat out mat3 worldToBox;
flat out vec3 center, halfSize;
flat out vec4 settings, printInfo;
out vec2 point;
void main() {
  float a = angles.x, b = angles.y, c = angles.z;
  mat3 yaw = mat3(cos(a), 0, -sin(a), 0, 1, 0, sin(a), 0, cos(a)),
       pitch = mat3(1, 0, 0, 0, cos(b), sin(b), 0, -sin(b), cos(b)),
       roll = mat3(cos(c), sin(c), 0, -sin(c), cos(c), 0, 0, 0, 1);
  mat3 rotation = yaw * pitch * roll;  // box -> world
  vec3 h = dimensions.xyz;
  vec3 extent = abs(rotation[0]) * h.x + abs(rotation[1]) * h.y + abs(rotation[2]) * h.z;
  worldToBox = transpose(rotation);
  center = vec3(placement.xy, extent.z + 3.);
  halfSize = h;
  settings = vec4(placement.z, placement.w, dimensions.w, angles.w);
  printInfo = printing;
  float zf = 2. * extent.z + 3., pad = 2.;
  vec2 lo = vec2(placement.x - extent.x, placement.y - extent.y - projection * zf),
       hi = vec2(placement.x + extent.x, placement.y + extent.y - projection * 3.);
  if (uMirror) {
    float waterline = uLayerTop[1] - placement.z, top = max(waterline - (placement.y - extent.y), 0.);
    lo.y = waterline - projection * zf - 8.;
    hi.y = waterline - projection * 3. + top + 8.;
    lo.x -= 8.;
    hi.x += 8.;
  }
  vec2 local = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  point = mix(lo - pad, hi + pad, local);
  vec2 screen = (point - uCamera) * uZoom / uViewport;
  gl_Position = vec4(screen.x * 2. - 1., 1. - screen.y * 2., 0., 1.);
}
