import { ouncesPerPound } from "../engine/units.ts";
import material from "./material.glsl?raw";
import { boxes, type Motion, samples } from "./motion.ts";
import { bands, layers, sizeText } from "./scene.ts";
import water from "./water.glsl?raw";

export function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function sticker() {
  const canvas = canvasOf(512, 512);
  const context = canvas.getContext("2d")!;
  context.translate(256, 256);
  function diamond(radius: number) {
    context.beginPath();
    context.moveTo(0, -radius);
    context.lineTo(radius, 0);
    context.lineTo(0, radius);
    context.lineTo(-radius, 0);
    context.closePath();
  }
  diamond(250);
  context.fillStyle = "#fbfaf4";
  context.fill();
  diamond(227);
  context.lineWidth = 15;
  context.strokeStyle = "#171310";
  context.stroke();
  context.fillStyle = "#171310";
  context.font = '900 290px "Parcel Sans",sans-serif';
  context.textAlign = "center";
  context.fillText("!", 0, 97);
  return canvas;
}

function countText(oz: number) {
  return oz < ouncesPerPound ? `${oz.toFixed(oz < 10 ? 0 : 1)} oz` : `${(oz / ouncesPerPound).toFixed(1)} lb`;
}

function printLines({ countedOz, target }: Motion) {
  const { mode, charge, yours, theirs, ownWeight } = target;
  const readWeight = target.readWeight && countedOz !== null ? countText(countedOz) : target.readWeight;
  const sizeFirst = mode.kind === "long" || !readWeight;
  const own = [ownWeight, sizeText(yours)];
  const read = [readWeight, charge.theirs.sides || readWeight ? sizeText(theirs) : ""];
  if (sizeFirst) {
    own.reverse();
    read.reverse();
  }
  return [own, read];
}

export function printFace(canvas: HTMLCanvasElement, aspect: number, big: string, small: string) {
  const context = canvas.getContext("2d")!;
  const height = canvas.height;
  const width = height * aspect;
  const padding = Math.min(width, height) * 0.12;
  context.setTransform(canvas.width / width, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, width, height);
  context.textAlign = "left";
  function font(size: number, weight: number) {
    context.font = `${weight} ${size}px "Parcel Sans",sans-serif`;
  }
  function fit(text: string, weight: number, maximum: number) {
    font(maximum, weight);
    const size = Math.min(maximum, (maximum * (width - 2 * padding)) / context.measureText(text).width);
    font(size, weight);
    return size;
  }
  if (aspect > 2.4) {
    const baseline = height * 0.5 + fit(big, 850, height * 0.8) * 0.36;
    context.fillText(big, padding, baseline);
    const room = width - 2 * padding - context.measureText(big).width - height * 0.2;
    font(height * 0.26, 600);
    if (context.measureText(small).width < room) {
      context.textAlign = "right";
      context.fillText(small, width - padding, baseline);
    }
    return;
  }
  const size = fit(big, 850, height * 0.46);
  context.fillText(big, padding, height * 0.17 + size * 0.72);
  if (small) {
    const detail = fit(small, 600, height * 0.145);
    context.fillText(small, padding, height - padding * 0.9 - detail * 0.1);
  }
}

function floats({ pose, target }: Motion) {
  const { mode, theirs, wide } = target;
  const unit = [2, 5, 10].find((inches) => inches * pose.scale >= 9) ?? 10;
  return {
    pitch: unit * pose.scale,
    count: mode.kind === "long" ? Math.min(500, (pose.rope * mode.read) / unit) : 0,
    limit: mode.kind === "long" ? mode.limit / unit : 0,
    gap: mode.kind === "long" && mode.girth && wide ? theirs[0] / unit : -9,
  };
}

export const vertex = `#version 300 es
void main(){
  vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(corner*2.-1.,0.,1.);
}`;
const dropVertex = `#version 300 es
in vec4 drop;
out vec3 color;
uniform vec2 resolution;
uniform float scale;
uniform vec3 colors[11];
void main(){
  gl_Position=vec4(drop.x/resolution.x*2.-1.,1.-drop.y/resolution.y*2.,0.,1.);
  gl_PointSize=drop.z*2.*scale;
  color=colors[int(drop.w)];
}`;
const dropFragment = `#version 300 es
precision highp float;
in vec3 color;
out vec4 outputColor;
void main(){
  vec2 offset=gl_PointCoord*2.-1.;
  float radius=dot(offset,offset);
  if(radius>1.)discard;
  vec3 normal=vec3(offset,-sqrt(1.-radius));
  float light=max(dot(normal,normalize(vec3(-.4,-.8,-.5))),0.);
  vec3 shaded=color*(.35+.9*light)+pow(light,22.)*.8;
  outputColor=vec4(pow(shaded,vec3(.4545)),smoothstep(1.,.7,radius));
}`;

export function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader)!);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program)!);
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  function uniform(name: string) {
    if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
    return uniforms.get(name)!;
  }
  return { program, uniform };
}

export function splashes(gl: WebGL2RenderingContext) {
  const { program, uniform } = compile(gl, dropVertex, dropFragment);
  const buffer = gl.createBuffer();
  const location = gl.getAttribLocation(program, "drop");
  gl.useProgram(program);
  gl.uniform3fv(
    uniform("colors"),
    [
      0.5, 0.6, 0.6, 0.1, 0.42, 0.4, 0.95, 0.48, 0.04, 0.36, 0.27, 0.23, 0.7, 0.88, 0.95, 0.14, 0.16, 0.18, 0.85, 0.28,
      0.13, 0.12, 0.13, 0.15, 0.95, 0.56, 0.09, 0.05, 0.07, 0.12, 0.55, 0.02, 0.012,
    ],
  );
  return (values: Float32Array, width: number, height: number, pixels: number) => {
    if (!values.length) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(uniform("resolution"), width, height);
    gl.uniform1f(uniform("scale"), pixels);
    gl.drawArrays(gl.POINTS, 0, values.length / 4);
    gl.disableVertexAttribArray(location);
    gl.disable(gl.BLEND);
  };
}

function webgl(gl: WebGL2RenderingContext) {
  const { program, uniform } = compile(gl, vertex, material + water);
  const splash = splashes(gl);
  gl.useProgram(program);
  const anisotropic = gl.getExtension("EXT_texture_filter_anisotropic");
  const texture = gl.TEXTURE_2D;
  for (const [slot, name] of ["uWave", "uOwnPrint", "uReadPrint", "uStick"].entries()) {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(texture, gl.createTexture());
    gl.texParameteri(texture, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(texture, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(texture, gl.TEXTURE_MIN_FILTER, slot ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(texture, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (slot && anisotropic)
      gl.texParameterf(
        texture,
        anisotropic.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(8, gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
      );
    gl.uniform1i(uniform(name), slot);
  }
  function upload(canvas: HTMLCanvasElement) {
    gl.texImage2D(texture, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(texture);
  }
  upload(sticker());
  gl.uniform3fv(uniform("uTape"), [0.72, 0.66, 0.52, 0.62, 0.03, 0.018]);
  const face = canvasOf(1024, 512);
  const printed = ["", ""];
  function band(index: number, image: HTMLCanvasElement, pixels: number, textRight: number) {
    gl.canvas.width = image.width;
    gl.canvas.height = image.height;
    gl.viewport(0, 0, image.width, image.height);
    gl.useProgram(program);
    gl.uniform1i(uniform("uBand"), index);
    gl.uniform1f(uniform("uPixelRatio"), pixels);
    gl.uniform2f(uniform("uViewport"), image.width / pixels, image.height / pixels);
    gl.uniform1f(uniform("uTextRight"), textRight);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    image.getContext("2d")!.drawImage(gl.canvas, 0, 0);
  }
  function frame(motion: Motion, pixels: number) {
    const { pose, target, clock, waves } = motion;
    const { width, ruleWidth, ruleHeight } = target.view;
    const height = target.hero;
    const parcels = boxes(motion);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(program);
    gl.uniform1i(uniform("uBand"), 0);
    for (const [slot, lines] of printLines(motion).entries()) {
      const size = slot === 0 || target.mode.kind === "shell" ? pose.yours : pose.theirs;
      const aspect = size[0] / size[2];
      const key = lines.join("|") + aspect.toFixed(2);
      if (printed[slot] === key) continue;
      printed[slot] = key;
      printFace(face, aspect, lines[0]!, lines[1]!);
      gl.activeTexture(gl.TEXTURE1 + slot);
      upload(face);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(texture, 0, gl.R16F, samples, layers.length, 0, gl.RED, gl.FLOAT, waves);
    gl.uniform2f(uniform("uViewport"), width, height);
    gl.uniform1f(uniform("uPixelRatio"), pixels);
    gl.uniform1f(uniform("uTime"), clock || 4);
    gl.uniform1f(uniform("uSky"), pose.sky);
    gl.uniform1fv(uniform("uLayerTop"), pose.tops);
    gl.uniform1fv(uniform("uSurfaceDepth"), pose.depths);
    gl.uniform3fv(
      uniform("uCenter"),
      parcels.flatMap((box) => box.center),
    );
    gl.uniform3fv(
      uniform("uHalfSize"),
      parcels.flatMap((box) => box.half),
    );
    gl.uniformMatrix3fv(
      uniform("uRotation"),
      false,
      parcels.flatMap((box) => box.matrix),
    );
    gl.uniform1fv(uniform("uPixelsPerInch"), [pose.scale, pose.scale]);
    gl.uniform1f(uniform("uShell"), pose.shell);
    gl.uniform1f(uniform("uSticker"), pose.sticker);
    const rope = floats(motion);
    gl.uniform4f(uniform("uRope"), target.margin, rope.pitch, rope.count, rope.limit);
    gl.uniform1f(uniform("uRopeGap"), rope.gap);
    gl.uniform1f(uniform("uSun"), width * (target.wide ? 0.4 : 0.5));
    gl.uniform1f(uniform("uTextRight"), target.margin + ruleWidth);
    gl.uniform2f(uniform("uText"), target.ruleTop, target.ruleTop + ruleHeight);
    gl.uniform1i(uniform("uRulingLayer"), target.tall);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (motion.drops.length)
      splash(new Float32Array(motion.drops.flatMap((d) => [d.x, d.y, d.radius, d.layer])), width, height, pixels);
  }
  return { gl, frame, band, splash };
}

function flat(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d")!;
  const label = sticker();
  return (motion: Motion, pixels: number) => {
    const { target, pose } = motion;
    const { width } = target.view;
    const height = target.hero;
    context.setTransform(pixels, 0, 0, pixels, 0, 0);
    for (const [index, top] of pose.tops.entries()) {
      context.fillStyle = bands[index]!;
      context.fillRect(0, top, width, height);
    }
    const parcels = boxes(motion);
    for (const [index, lines] of printLines(motion).entries()) {
      const parcel = parcels[index]!;
      const [x, y] = parcel.center;
      const left = x - parcel.width,
        top = y - parcel.height;
      const front = parcel.width * 2;
      context.fillStyle = "#b98a5a";
      context.fillRect(left, top, front, parcel.height * 2);
      context.fillStyle = index ? "#a3150d" : "#ead9aa";
      context.fillRect(left, top, front, parcel.height * 0.19);
      context.fillStyle = "#22120a";
      context.font = `800 ${Math.min(parcel.height * 1.1, parcel.width * 0.5)}px "Parcel Sans",sans-serif`;
      context.textBaseline = "middle";
      if (index && pose.sticker > 0.5 && pose.turn < -0.6) {
        const radius = Math.min(parcel.width, parcel.height);
        context.drawImage(label, x - radius, y - radius, radius * 2, radius * 2);
      } else context.fillText(lines[0]!, left + parcel.width * 0.14, y, front * 0.86);
    }
    if (pose.shell > 0.02) {
      const outline = parcels[2];
      context.strokeStyle = "#b31f19";
      context.lineWidth = 2;
      context.strokeRect(
        outline.center[0] - outline.width,
        outline.center[1] - outline.height,
        outline.width * 2,
        outline.height * 2,
      );
    }
    const rope = floats(motion);
    for (let bead = 0; bead < rope.count; bead++) {
      context.fillStyle = bead + 0.5 >= rope.limit ? "#ba2c18" : "#fff";
      context.beginPath();
      context.arc(
        target.margin + (bead + 0.5) * rope.pitch,
        pose.tops[1]!,
        Math.min(8, rope.pitch * 0.44),
        0,
        Math.PI * 2,
      );
      context.fill();
    }
  };
}

export function painter(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
  const fallback = canvas.cloneNode() as HTMLCanvasElement;
  fallback.id = "flat";
  const plain = flat(fallback);
  let renderer: ReturnType<typeof webgl> | null = null;

  function connect() {
    try {
      renderer = gl && !gl.isContextLost() ? webgl(gl) : null;
    } catch (error) {
      console.warn("Using flat layers", error);
      renderer = null;
    }
    canvas.hidden = !renderer;
    if (renderer) fallback.remove();
    else canvas.after(fallback);
  }
  connect();
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    connect();
    window.dispatchEvent(new Event("resize"));
  });
  canvas.addEventListener("webglcontextrestored", () => {
    connect();
    window.dispatchEvent(new Event("resize"));
  });

  function draw(motion: Motion, pixels: number) {
    const { width } = motion.target.view;
    const height = motion.target.hero;
    const output = renderer ? canvas : fallback;
    if (output.width !== Math.round(width * pixels)) output.width = Math.round(width * pixels);
    if (output.height !== Math.round(height * pixels)) output.height = Math.round(height * pixels);
    (renderer?.frame ?? plain)(motion, output.width / width);
    return output;
  }
  function band(index: number, image: HTMLCanvasElement, textRight: number) {
    const pixels = Math.min(devicePixelRatio, 2);
    const width = Math.round(image.clientWidth * pixels);
    const height = Math.round(image.clientHeight * pixels);
    if (!renderer || !width || !height || (image.width === width && image.height === height)) return false;
    image.width = width;
    image.height = height;
    renderer.band(index, image, pixels, textRight);
    return true;
  }
  return {
    draw,
    band,
    mount(parent: HTMLElement) {
      parent.prepend(canvas);
      if (!renderer) canvas.after(fallback);
    },
    get renderer() {
      return renderer;
    },
  };
}
