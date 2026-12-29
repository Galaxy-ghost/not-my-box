import material from "../sea/material.glsl?raw";
import { samples } from "../sea/motion.ts";
import { compile, type painter, vertex } from "../sea/paint.ts";
import { clamp, layers, projection } from "../sea/scene.ts";
import boxFragment from "./box.glsl?raw";
import boxVertex from "./box-vertex.glsl?raw";
import lineFragment from "./line.glsl?raw";
import lineVertex from "./line-vertex.glsl?raw";
import type { Harbour } from "./motion.ts";
import { printMonth } from "./print.ts";
import seaFragment from "./sea.glsl?raw";

const shared = `${material}\nuniform vec2 uCamera;uniform float uZoom;\n`;

function mesh(gl: WebGL2RenderingContext, source: string, fragment: string, sizes: number[], instanced: boolean) {
  const program = compile(gl, shared + source, shared + fragment);
  const vao = gl.createVertexArray(),
    buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const stride = sizes.reduce((sum, n) => sum + n) * 4;
  let offset = 0;
  sizes.forEach((size, index) => {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride, offset);
    if (instanced) gl.vertexAttribDivisor(index, 1);
    offset += size * 4;
  });
  gl.bindVertexArray(null);
  return {
    ...program,
    upload(data: Float32Array) {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    },
  };
}

function boxInstances(sea: Harbour) {
  const n = sea.order.length,
    data = new Float32Array(n * 16);
  for (const [index, b] of sea.order.entries()) {
    const { x, y, hx, hy, hz, roll, scale } = sea.geometry(b);
    data.set(
      [
        x,
        y,
        b.lift,
        b.index + (b.billed ? n : 0),
        hx,
        hy,
        hz,
        b.red,
        b.yaw,
        b.pitch,
        roll,
        b.paper,
        scale,
        b.glow,
        Number(b === sea.held && !b.tween),
        b.index,
      ],
      index * 16,
    );
  }
  return data;
}

// Each segment has two triangles. Reuse the last edge as the first edge of the next segment.
class Ribbon {
  data: Float32Array;
  private previous = new Float32Array(12);
  length = 0;
  constructor(segments: number) {
    this.data = new Float32Array(segments * 36);
  }
  edge(
    start: boolean,
    x: number,
    y: number,
    dx: number,
    dy: number,
    u: number,
    v: number,
    u2: number,
    v2: number,
    kind: number,
    shade: number,
  ) {
    const a = this.data;
    const i = this.length;
    if (!start) a.set(this.previous, i);
    this.previous.set([x - dx, y - dy, u, v, kind, shade, x + dx, y + dy, u2, v2, kind, shade]);
    if (start) return;
    a.copyWithin(i + 18, i + 6, i + 12);
    a.set(this.previous, i + 24);
    a.copyWithin(i + 12, i + 24, i + 30);
    this.length += 36;
  }
  path(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    count: number,
    half: number,
    kind: number,
    shade: number,
  ) {
    let distance = 0,
      px = x0,
      py = y0;
    for (let i = 0; i <= count; i++) {
      const t = i / count,
        q = 1 - t;
      const x = q * q * x0 + 2 * t * q * x1 + t * t * x2,
        y = q * q * y0 + 2 * t * q * y1 + t * t * y2;
      const dx = q * (x1 - x0) + t * (x2 - x1),
        dy = q * (y1 - y0) + t * (y2 - y1);
      const factor = half / (Math.hypot(dx, dy) || 1);
      distance += Math.hypot(x - px, y - py);
      px = x;
      py = y;
      this.edge(i === 0, x, y, -dy * factor, dx * factor, -1, distance, 1, distance, kind, shade);
    }
  }
}

function lines(sea: Harbour, columns: number, rows: number) {
  const poleSegments = 6,
    flagSegments = 9,
    ropeSegments = 26;
  const order = sea.contest.toSorted((a, b) => Number(a.flag!.priced) - Number(b.flag!.priced));
  const poles = new Ribbon(order.length * (poleSegments + flagSegments)),
    ropes = new Ribbon(order.length * ropeSegments);
  return () => {
    poles.length = ropes.length = 0;
    const {
      place: { ropeWidth, tops, scale },
      held,
    } = sea;
    const water = tops[1]!,
      time = sea.reduced ? 1 : sea.clock,
      thin = 1 / Math.sqrt(sea.camera.z);
    for (const b of order) {
      if (b.raise <= 0) continue;
      const f = b.flag!,
        shape = sea.geometry(b),
        quiet = held && held !== b ? 0.45 : 1;
      const foot = b.sinks ? water + sea.wave(f.x) * 0.8 + 2 : shape.y - shape.hy + b.tilt * (f.x - b.x) - 3;
      const bend = Math.sin(time * 1.3 + b.phase) * 0.018 + (sea.wave(f.x + 20) - sea.wave(f.x - 20)) / 80;
      const height = Math.max(8, (f.height - (b.sinks ? 0 : water - foot)) * b.raise);
      const tx = f.x + bend * height,
        ty = foot - height,
        base = b.sinks ? 14 : 0;
      poles.path(
        f.x - bend * base,
        foot + base,
        f.x + bend * height * 0.25,
        foot - height * 0.5,
        tx,
        ty,
        poleSegments,
        Math.min(f.priced ? 2.1 : 1.25, ropeWidth * 1.15) * Math.sqrt(thin),
        0,
        quiet,
      );
      if (b.sinks) {
        const y = shape.y - shape.hy - shape.hz * projection,
          start = foot + 12;
        const slack = y < water ? (60 * scale) / 7 + 30 : 0;
        const sway = Math.sin(time * 0.7 + b.phase) * 3 + clamp(-b.speed * 0.02, -16, 16);
        if (Math.abs(y - start) > 5)
          ropes.path(
            f.x,
            start,
            (f.x + b.x) / 2 + sway + slack * 0.35,
            (start + y) / 2 + slack * 1.6,
            b.x,
            y,
            ropeSegments,
            ropeWidth * thin,
            1,
            quiet,
          );
      }
      const row = Math.floor(f.tile / columns),
        width = f.width * Math.max(0.04, Math.min(1, b.raise) * Math.abs(Math.cos(b.turn * Math.PI)));
      for (let i = 0; i <= flagSegments; i++) {
        const t = i / flagSegments,
          angle = t * 3.4 - time * 4.2 + b.phase;
        const x = tx + f.side * width * t,
          y = ty + (Math.sin(angle) * 0.085 + 0.05) * t * f.clothHeight;
        const shade = 1 + Math.cos(angle) * 0.16 * Math.min(1, t * 3);
        const u = ((f.tile % columns) + 0.004 + (f.side > 0 ? t : 1 - t) * 0.992) / columns;
        poles.edge(
          i === 0,
          x,
          y + f.clothHeight / 2,
          0,
          f.clothHeight / 2,
          u,
          (row + 0.01) / rows,
          u,
          (row + 0.99) / rows,
          2,
          shade,
        );
      }
    }
    return { poles, ropes };
  };
}

export function monthPainter(renderer: NonNullable<ReturnType<typeof painter>["renderer"]>) {
  const { gl, splash } = renderer;
  const water = compile(gl, vertex, shared + seaFragment);
  const boxes = mesh(gl, boxVertex, boxFragment, [4, 4, 4, 4], true);
  const line = mesh(gl, lineVertex, lineFragment, [4, 2], false);
  // Slots 1 to 3 keep the single-box prints. Both pages upload their waves to slot 0.
  for (let unit = 4; unit <= 7; unit++) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  gl.useProgram(boxes.program);
  gl.uniform3fv(
    boxes.uniform("uOwn"),
    [
      0, 0, 0, 0.006, 0.08, 0.09, 0.8, 0.36, 0.02, 0.3, 0.25, 0.22, 0.55, 0.68, 0.75, 0.05, 0.06, 0.07, 0.7, 0.2, 0.09,
      0.09, 0.1, 0.115, 0.8, 0.45, 0.07, 0.04, 0.06, 0.1,
    ],
  );
  return (sea: Harbour) => {
    const { place } = sea;
    const { width, height } = place.view;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const print = printMonth(gl, sea);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const lineVertices = lines(sea, print.flags.columns, print.flags.rows);
    function use(shader: typeof water) {
      const u = shader.uniform;
      const { x, y, z } = sea.cameraView;
      gl.useProgram(shader.program);
      gl.uniform2f(u("uViewport"), width, height);
      gl.uniform1f(u("uPixelRatio"), gl.canvas.width / width);
      gl.uniform2f(u("uCamera"), x, y);
      gl.uniform1f(u("uZoom"), z);
      gl.uniform1f(u("uTime"), sea.reduced ? 4 : sea.clock);
      gl.uniform1f(u("uSky"), place.sky);
      gl.uniform1f(u("uSun"), width * (place.wide ? 0.4 : 0.5));
      gl.uniform1fv(u("uLayerTop"), place.tops);
      gl.uniform1i(u("uWave"), 0);
      return u;
    }
    function drawLine(ribbon: Ribbon) {
      if (!ribbon.length) return;
      const u = use(line);
      gl.uniform1i(u("uFlags"), print.flags.unit);
      line.upload(ribbon.data.subarray(0, ribbon.length));
      gl.drawArrays(gl.TRIANGLES, 0, ribbon.length / 6);
    }
    return (ratio: number) => {
      if (gl.canvas.width !== Math.round(width * ratio)) gl.canvas.width = Math.round(width * ratio);
      if (gl.canvas.height !== Math.round(height * ratio)) gl.canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      print.refresh();
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, samples, layers.length, 0, gl.RED, gl.FLOAT, sea.waves);
      const u = use(water);
      gl.uniform1fv(u("uSurfaceDepth"), place.depths);
      gl.uniform1f(u("uHero"), place.hero);
      gl.uniform1f(u("uDark"), 1 - sea.camera.dive);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const data = boxInstances(sea),
        n = sea.order.length;
      const { ropes, poles } = lineVertices();
      const front = sea.order.findIndex((b) => b.sinks || b === sea.held),
        back = front < 0 ? n : front;
      const over = sea.held && !sea.held.flag ? 1 : 0;
      function drawBoxes(mirror: boolean, start: number, end: number) {
        if (end <= start) return;
        const u = use(boxes);
        gl.uniform1i(u("uMirror"), Number(mirror));
        gl.uniform1i(u("uLabels"), print.labels.unit);
        gl.uniform1i(u("uLarge"), print.large.unit);
        gl.uniform1i(u("uStrips"), print.strips.unit);
        gl.uniform4fv(u("uGrid"), print.labels.grid);
        gl.uniform4fv(u("uStripGrid"), print.strips.grid);
        boxes.upload(data.subarray(start * 16, end * 16));
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, end - start);
      }
      drawBoxes(true, 0, n);
      drawBoxes(false, 0, back);
      drawLine(ropes);
      drawBoxes(false, back, n - over);
      drawLine(poles);
      gl.bindVertexArray(null);
      const { x, y, z } = sea.cameraView;
      const dots = sea.drops.flatMap((d) => [(d.x - x) * z, (d.y - y) * z, d.radius * z, d.layer]);
      for (const b of sea.contest) {
        if (!b.sinks || b.raise <= 0) continue;
        const x0 = b.flag!.x;
        dots.push(
          (x0 - x) * z,
          (place.tops[1]! + sea.wave(x0) * 0.8 + 1 - y) * z,
          Math.min(7, 1.4 + place.ropeWidth * 2.8) * Math.min(1, b.raise) * z ** 0.7,
          layers.length,
        );
      }
      splash(new Float32Array(dots), width, height, gl.canvas.width / width);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      drawBoxes(false, n - over, n);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    };
  };
}
