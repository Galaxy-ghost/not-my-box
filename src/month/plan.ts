import { disputeText } from "../engine/dispute.ts";
import { rule, sortCharge } from "../engine/rule.ts";
import { readTable, type TableContext } from "../engine/table.ts";
import { mix } from "../sea/motion.ts";
import { clamp, density, layerOf, layers, projection, rest, spacing } from "../sea/scene.ts";
import { firstReason, verdictWords } from "../words/verdict.ts";

export const seaLimit = 400;
export function readMonth(text: string, context: TableContext) {
  const table = readTable(text, context, 5000);
  const rows = table.rows.map((row) => {
    const charge = sortCharge(row.charge);
    const ruling = rule(charge);
    const { yours, theirs } = charge;
    const billedOz = theirs.oz ?? yours.oz;
    const billedSize = theirs.sides ?? yours.sides;
    const shippedDensity = density(yours.oz, yours.sides);
    const billedDensity = density(billedOz, billedSize);
    const letter =
      disputeText(charge, ruling)?.replace("[tracking number]", () => row.tracking ?? "[tracking number]") ?? null;
    return {
      ...row,
      charge,
      verdict: ruling.verdict,
      words: verdictWords(charge, ruling),
      reason: firstReason(charge, ruling),
      letter,
      shippedDensity,
      billedDensity,
      billedOz,
      billedSize,
    };
  });
  const ranked = rows.toSorted(byMoney);
  const visible = rows.length > seaLimit ? ranked.slice(0, seaLimit).sort((a, b) => a.line - b.line) : rows;
  return {
    ...table,
    rows,
    visible,
    disputes: ranked.filter((r) => r.verdict === "dispute"),
    questions: rows.filter((r) => r.verdict === "ask" || r.verdict === "different-question").length,
    fair: rows.filter((r) => r.verdict === "pay").length,
    missing: rows.filter((r) => r.charge.cents === null).length,
    floating: rows.filter((r) => layerOf(r.shippedDensity) === 1).length,
  };
}
export type Month = ReturnType<typeof readMonth>;
export type Shipment = Month["rows"][number];
export function byMoney(a: { charge: { cents: number | null }; line: number }, b: typeof a) {
  return (b.charge.cents ?? -1) - (a.charge.cents ?? -1) || a.line - b.line;
}

export const steel = layers.findIndex((layer) => layer.name === "steel");
export const copper = layers.findIndex((layer) => layer.name === "copper");
export interface View {
  width: number;
  height: number;
  margin: number;
  skyBottom: number;
  words: { width: number; height: number };
  labelWidth: number;
}
interface Flag {
  x: number;
  height: number;
  width: number;
  clothHeight: number;
  side: number;
  priced: boolean;
  tile: number;
}
export interface Berth {
  row: Shipment;
  index: number;
  sinks: boolean;
  x: number;
  lift: number;
  far: number;
  flag: Flag | null;
}
const across = ({ row }: Berth, scale: number) => (row.billedSize[0] * 0.97 + row.billedSize[1] * 0.24) * scale;
const perspective = (lift: number, sky: number) => 1 - (0.42 * lift) / sky;

function pack(boxes: Berth[], sky: number, room: number, wide: boolean, clearance: number) {
  const floating = boxes.filter((b) => !b.sinks && b.row.verdict === "dispute");
  const rest = boxes.filter((b) => !b.sinks && b.row.verdict !== "dispute");
  const sinking = boxes.some((b) => b.sinks);
  const longest = Math.max(1, ...floating.map((b) => b.row.billedSize[0]));
  const tallest = Math.max(
    ...boxes.flatMap(({ row }) => [row.charge.yours.sides, row.billedSize].map((d) => d[2] + d[1] * projection)),
  );
  function fit(scale: number) {
    if (longest * scale > (wide ? room * (sinking ? 0.56 : 0.75) : room) || tallest * scale > sky * 1.05) return;
    const rows: { items: Berth[]; lift: number; far: number; used: number; cut: number }[] = [];
    let lift = wide ? 11 : 9;
    let beside = 0,
      until = 0;
    function fill(list: Berth[], gap: number, least: number) {
      const total = list.reduce((sum, b) => sum + across(b, scale) + gap * scale, 0);
      const height =
        (list.reduce((sum, { row }) => sum + row.billedSize[2] * 0.78 + row.billedSize[1] * projection, 0) /
          (list.length || 1)) *
        scale;
      for (let start = 0; start < list.length; ) {
        const far = perspective(lift, sky),
          cut = lift < until ? beside : 0,
          capacity = (room - cut) / far;
        const want = clamp(total / least, capacity * 0.55, capacity);
        let used = 0,
          end = start;
        while (end < list.length && (end === start || used + across(list[end]!, scale) <= want)) {
          used += across(list[end++]!, scale) + gap * scale;
        }
        rows.push({ items: list.slice(start, end), far, lift, used, cut });
        start = end;
        lift += Math.max(height * far * (list.length > 90 ? 0.62 : 0.86), wide ? 9 : 7);
      }
    }
    if (floating.length) {
      const front = lift;
      fill(floating, 3, 1);
      const width = rows[0]!.used;
      if (wide && rows.length === 1 && width < room * 0.7) {
        beside = width + 10;
        until = front + Math.max(...floating.map((b) => b.row.billedSize[2])) * scale;
        lift = front + sky * 0.13;
      } else {
        lift += wide ? 4 : 2;
        if (rows.length === 1)
          lift = Math.max(
            lift,
            front +
              Math.max(...floating.map(({ row }) => row.billedSize[2] + row.billedSize[1] * projection)) * scale -
              3,
          );
      }
    } else lift += 6;
    const start = rows.length;
    fill(rest, wide ? 2.4 : 1.8, clamp(Math.ceil(rest.length / 9), 1, 3));
    if (!rows.length || rows.at(-1)!.lift <= sky * 0.8) return { scale, rows, start };
  }
  // Very large or very numerous parcels may need less than one pixel per inch.
  const widest = Math.max(1, ...boxes.map((b) => across(b, 1)));
  const widestSinker = Math.max(1, ...boxes.filter((b) => b.sinks).map((b) => across(b, 1)));
  let scale = Math.min(wide ? 17 : 9.5, room / widest, Math.max(20, room - clearance) / widestSinker);
  for (;;) {
    const result = fit(scale);
    if (result) return { ...result, restCount: rest.length };
    scale *= scale > 0.6 ? 0.97 : 0.8;
  }
}
function flags(boxes: Berth[], view: View, sky: number, water: number, wide: boolean, scale: number) {
  const ranked = boxes.filter((b) => b.row.verdict === "dispute").sort((a, b) => byMoney(a.row, b.row));
  const small = ranked.length > 30;
  const width = (wide ? 88 : 58) * (small ? 0.82 : 1),
    height = (wide ? 34 : 23) * (small ? 0.82 : 1);
  const low = sky + (wide ? 26 : -16),
    high = water - Math.max(wide ? 66 : 0, view.skyBottom + 6);
  const placed: { left: number; top: number }[] = [];
  for (const [tile, box] of ranked.entries()) {
    const rank = ranked.length < 2 ? 0.45 : 1 - tile / (ranked.length - 1);
    const x = box.x + (box.sinks ? 0 : box.row.billedSize[0] * box.far * scale * 0.36);
    const side = x + width > view.width - 4 ? -1 : 1,
      left = side > 0 ? x : x - width;
    const want = mix(low, Math.max(low, high), small ? rank ** 1.6 : rank);
    const fits = (h: number) =>
      placed.every((p) => Math.abs(p.left - left) >= width + 4 || Math.abs(p.top - (water - h)) >= height + 3);
    let pole = want,
      priced = fits(want) && box.row.charge.cents !== null;
    if (!small && box.row.charge.cents !== null) {
      for (let d = 3; !priced && d < high - low + 30; d += 3) {
        const free = [want - d, want + d].find((h) => h >= low && h <= high && fits(h));
        if (free !== undefined) {
          pole = free;
          priced = true;
        }
      }
    }
    if (priced) placed.push({ left, top: water - pole });
    box.flag = {
      x,
      height: pole,
      side,
      priced,
      width: priced ? width : wide ? 17 : 12,
      clothHeight: priced ? height : wide ? 13 : 9,
      tile,
    };
  }
}

export function layoutMonth(rows: Shipment[], view: View) {
  const { width, height, margin, words } = view,
    wide = width >= 760,
    space = spacing(height);
  const boxes: Berth[] = rows.map((row, index) => ({
    row,
    index,
    sinks: layerOf(row.billedDensity) > 1,
    x: 0,
    lift: 0,
    far: 1,
    flag: null,
  }));
  const sinkers = boxes.filter((b) => b.sinks).sort((a, b) => a.row.billedDensity - b.row.billedDensity);
  const last = Math.min(
    layers.length - 1,
    Math.max(copper, ...boxes.flatMap(({ row }) => [layerOf(row.billedDensity), layerOf(row.shippedDensity)])),
  );
  const tops = layers.map(() => 0),
    depths = layers.map(() => (wide ? 58 : 50));
  const thin = wide ? space(42, 28) : 33,
    water = wide ? space(62, 44) : 48,
    top = wide ? space(36, 31) : 32,
    extraBands = last - copper;
  const floor = wide ? space(54, 34) : 44,
    extra = wide ? 29 : 26;
  const line = wide
    ? Math.max(space(296, 236), height * 0.345, view.skyBottom + space(220, 180))
    : Math.max(view.skyBottom + 196, height * 0.335);
  const band = top + words.height + (wide ? space(30, 22) : 24);
  const spare = Math.max(0, height - line - water - 3 * thin - band - extraBands * extra - floor);
  const sky = wide ? Math.min(158, line * 0.48) : 100;
  tops[1] = line + spare * 0.16;
  tops[2] = tops[1] + water + spare * 0.16;
  for (let i = 3; i <= steel; i++) tops[i] = tops[i - 1]! + thin + spare * 0.08;
  tops[copper] = tops[steel]! + band + spare * 0.32;
  for (let i = copper + 1; i <= last; i++) tops[i] = tops[i - 1]! + extra;
  const hero = Math.max(height, tops[last]! + floor);
  for (let i = last + 1; i < layers.length; i++) tops[i] = i === last + 1 ? hero + 60 : 1e5 + i * 500;
  const room = width - 2 * margin;
  const fit = pack(boxes, sky, room, wide, view.labelWidth + 18);
  const { scale } = fit;
  let edge = margin;
  for (const [i, { items, lift, far, used, cut }] of fit.rows.entries()) {
    const flagged = i < fit.start,
      block = flagged && wide && sinkers.length > 0;
    const inner = flagged ? room : fit.restCount < 4 && sinkers.length && wide ? room * 0.4 : room * 0.98 - cut;
    const spread = block ? 6 : Math.max(0, (inner - used * far) / items.length);
    let x = margin + cut + (block ? 0 : spread / 2 + (i % 2 ? 0.5 : -0.2) * Math.min(spread, 14));
    for (const b of items) {
      const w = across(b, scale) * far,
        jig = block ? 0 : Math.sin(b.index * 12.9898) * Math.min(spread * 0.34, 46);
      b.x = clamp(x + w / 2 + jig, margin + cut + w / 2 - 4, width - margin - w / 2 + 4);
      b.lift = lift + (flagged ? 0 : Math.sin(b.index * 4.1) * (wide ? 2.2 : 1.4));
      b.far = far;
      x += w + spread + (flagged ? 3 : wide ? 2.4 : 1.8) * scale * far;
      if (flagged) edge = Math.max(edge, x);
    }
  }
  const half = Math.max(0, ...sinkers.map((b) => across(b, scale))) / 2;
  const right = width - margin - Math.min(Math.max(wide ? 88 * 0.86 : 26, half), Math.max(16, room - words.width - 14));
  const clear = margin + view.labelWidth + 12 + half;
  const from = Math.min(
    right,
    Math.max(
      clear,
      wide && fit.start && edge < width * 0.66 ? edge + 22 + half : wide && sinkers.length < 4 ? width * 0.42 : 0,
    ),
  );
  const deep = sinkers.findIndex((b) => layerOf(b.row.billedDensity) > steel);
  const startWords = margin + words.width + 14;
  const step = (right - from) / Math.max(1, sinkers.length - 1);
  const split = deep >= 0 && from + step * deep < startWords;
  for (const [i, b] of sinkers.entries()) {
    if (!split) b.x = sinkers.length === 1 ? mix(from, right, 0.72) : from + step * i;
    else if (i >= deep)
      b.x =
        deep === sinkers.length - 1
          ? right
          : mix(Math.min(startWords + (wide ? 40 : 0), right), right, (i - deep) / (sinkers.length - deep - 1));
    else {
      const end = deep === sinkers.length - 1 ? right - Math.min(110, step * 1.1) : startWords - 6;
      b.x = mix(from, Math.max(from, end), deep === 1 ? 0.6 : i / (deep - 1));
    }
  }
  const gaps = sinkers
    .slice(1)
    .map((b, i) => b.x - sinkers[i]!.x)
    .sort((a, b) => a - b);
  const ropeWidth = clamp((gaps[gaps.length >> 1] ?? 99) * 0.11, 0.42, 2);
  flags(boxes, view, sky, tops[1], wide, scale);
  return { view, boxes, scale, tops, depths, sky, hero, last, wide, ropeWidth, wordsY: tops[steel]! + top };
}
export type Layout = ReturnType<typeof layoutMonth>;
export function bottom(box: Berth, place: Layout) {
  return rest(box.row.billedDensity, box.row.billedSize[2] * place.scale * box.far, place.tops);
}
export const fall = 0.8;
export function planLanding(boxes: Berth[], view: View) {
  const count = boxes.length,
    cols = count <= 40 ? 1 : count <= 120 ? 3 : 6,
    rows = Math.ceil(count / cols);
  const width = Math.min(cols === 1 ? 620 : Infinity, (view.width - 2 * Math.min(view.margin, 24)) / cols - 6);
  const height = Math.min(26, Math.max(1, view.height - 150) / rows);
  const hold = 0.55,
    release = 0.38,
    afloat = hold + release + 0.1 + fall,
    bill = afloat + 0.62;
  const countFlags = boxes.filter((b) => b.flag).length;
  const gap = Math.min(0.34, 1.55 / Math.max(1, countFlags - 1));
  const strips = boxes.map(({ index, flag }) => ({
    x: view.width / 2 + (Math.floor(index / rows) - (cols - 1) / 2) * (width + 6),
    y: view.height / 2 + 28 + ((index % rows) - (rows - 1) / 2) * height,
    width,
    height: height * (rows > 40 ? 0.86 : 0.9),
    release: hold + release * (1 - (index % rows) / rows) + (((index * 7919) % 97) / 97) * 0.1,
    bill: flag ? bill + (countFlags - 1 - flag.tile) * gap : bill,
  }));
  return {
    strips,
    bill,
    afloat,
    cameraStart: hold + 0.06,
    cameraEnd: hold + fall + 0.12,
    end: bill + gap * Math.max(0, countFlags - 1) + 1.25,
  };
}
