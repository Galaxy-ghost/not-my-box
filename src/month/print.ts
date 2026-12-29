import { canvasOf, printFace } from "../sea/paint.ts";
import { sizeText } from "../sea/scene.ts";
import { money, shortWeight } from "../words/month.ts";
import { carrierNames } from "../words/verdict.ts";
import type { Box, Harbour } from "./motion.ts";

function label(canvas: HTMLCanvasElement, box: Box, shipped: boolean, reading: number | null) {
  const { row } = box;
  const sides = shipped ? row.charge.yours.sides : row.billedSize;
  const weight = shortWeight(reading ?? (shipped ? row.charge.yours.oz : row.billedOz));
  const size = sizeText(sides);
  const length = !shipped && !row.charge.theirs.oz;
  printFace(canvas, sides[0] / sides[2], length ? size : weight, length ? weight : size);
}
function strip(canvas: HTMLCanvasElement, box: Box) {
  const {
    row: {
      line,
      charge: { carrier, yours, theirs, cents },
    },
  } = box;
  const { width, height } = canvas,
    x = canvas.getContext("2d")!;
  x.clearRect(0, 0, width, height);
  x.textBaseline = "middle";
  const fields = [
    [0.018, String(line), 600],
    [0.09, carrierNames[carrier], 500],
    [0.215, shortWeight(yours.oz), 700],
    [0.33, sizeText(yours.sides), 450],
    [0.545, theirs.oz ? shortWeight(theirs.oz) : "", 800],
    [0.66, theirs.sides ? sizeText(theirs.sides) : "", 450],
    [0.985, cents === null ? "" : money(cents), 700],
  ] as const;
  for (const [left, text, weight] of fields) {
    x.font = `${weight} ${height * 0.62}px "Parcel Sans",sans-serif`;
    x.textAlign = left > 0.9 ? "right" : "left";
    x.fillText(text, left * width, height * 0.54, width * 0.2);
  }
}

function flag(canvas: HTMLCanvasElement, box: Box, copied: boolean) {
  const { width: w, height: h } = canvas,
    x = canvas.getContext("2d")!;
  const { side, priced } = box.flag!;
  x.clearRect(0, 0, w, h);
  const ink = copied ? "#a3150d" : "#fff";
  x.fillStyle = copied ? "#f4eee0" : "#a3150d";
  x.save();
  if (side < 0) {
    x.translate(w, 0);
    x.scale(-1, 1);
  }
  x.beginPath();
  x.moveTo(0, 0);
  if (priced) {
    x.lineTo(w, h * 0.05);
    x.lineTo(w - h * 0.24, h * 0.5);
    x.lineTo(w, h * 0.95);
  } else x.lineTo(w, h * 0.5);
  x.lineTo(0, h);
  x.fill();
  x.restore();
  x.fillStyle = ink;
  let left = h * (side < 0 ? 0.36 : 0.2);
  if (copied) {
    x.strokeStyle = ink;
    x.lineWidth = h * 0.1;
    x.beginPath();
    x.moveTo(left, h * 0.52);
    x.lineTo(left + h * 0.12, h * 0.68);
    x.lineTo(left + h * 0.34, h * 0.32);
    x.stroke();
    left += h * 0.48;
  }
  if (!priced) return;
  const text = money(box.row.charge.cents),
    room = w * 0.8 - (copied ? h * 0.42 : 0);
  x.textBaseline = "middle";
  let size = h * 0.56;
  x.font = `760 ${size}px "Parcel Sans",sans-serif`;
  size *= Math.min(1, room / x.measureText(text).width);
  x.font = `760 ${size}px "Parcel Sans",sans-serif`;
  x.fillText(text, left, h * 0.53);
}

function atlas(
  gl: WebGL2RenderingContext,
  unit: number,
  count: number,
  columns: number,
  width: number,
  height: number,
  paint: (canvas: HTMLCanvasElement, i: number) => void,
) {
  const rows = Math.ceil(count / columns);
  const tile = canvasOf(width, height),
    sheet = canvasOf(columns * width, rows * height),
    ctx = sheet.getContext("2d")!;
  const left = (i: number) => (i % columns) * width,
    top = (i: number) => Math.floor(i / columns) * height;
  const bind = () => gl.activeTexture(gl.TEXTURE0 + unit);
  for (let i = 0; i < count; i++) {
    paint(tile, i);
    ctx.drawImage(tile, left(i), top(i));
  }
  bind();
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  gl.generateMipmap(gl.TEXTURE_2D);
  let dirty = false;
  function update(i: number, draw: (canvas: HTMLCanvasElement) => void) {
    draw(tile);
    bind();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, left(i), top(i), gl.RGBA, gl.UNSIGNED_BYTE, tile);
    dirty = true;
  }
  function finish() {
    if (!dirty) return;
    bind();
    gl.generateMipmap(gl.TEXTURE_2D);
    dirty = false;
  }
  return { unit, grid: [columns, rows, width, height], columns, rows, update, finish };
}

export function printMonth(gl: WebGL2RenderingContext, sea: Harbour) {
  const { boxes, contest, copied } = sea,
    n = boxes.length,
    small = n > 60;
  const labels = atlas(gl, 4, n * 2, small ? 16 : 8, small ? 128 : 384, small ? 64 : 192, (tile, i) =>
    label(tile, boxes[i % n]!, i < n, null),
  );
  const strips = atlas(gl, 5, n, small ? 4 : 1, small ? 512 : 1240, small ? 26 : 50, (tile, i) =>
    strip(tile, boxes[i]!),
  );
  const count = Math.max(1, contest.length);
  const flags = atlas(gl, 6, count, Math.min(12, count), 264, 102, (tile, i) => {
    const box = contest[i];
    if (box) flag(tile, box, copied.has(box.row));
  });
  const large = atlas(gl, 7, 1, 1, 1024, 512, () => {});
  const marked = new Set(copied);
  const counting = new Set<Box>();
  let enlarged: Box | null = null;
  function refresh() {
    for (const box of contest) {
      if (!small) {
        const ticking = box.tween && !copied.has(box.row);
        if (ticking || counting.has(box)) {
          labels.update(n + box.index, (tile) => label(tile, box, false, ticking ? box.oz : null));
          if (ticking) counting.add(box);
          else counting.delete(box);
        }
      }
      if (copied.has(box.row) && !marked.has(box.row) && box.turn < 0.5 && !sea.waitingToBreach(box)) {
        marked.add(box.row);
        flags.update(box.flag!.tile, (tile) => flag(tile, box, true));
      }
    }
    const held = sea.held;
    if (held && held !== enlarged) {
      enlarged = held;
      large.update(0, (tile) => label(tile, held, false, null));
    }
    labels.finish();
    flags.finish();
    large.finish();
  }
  return { labels, strips, flags, large, refresh };
}
