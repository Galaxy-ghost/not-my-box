import { materials } from "../engine/materials.ts";
import type { Charge, Ruling, Sides } from "../engine/types.ts";
import { cmPerInch, gramsPerOunce, ouncesPerPound } from "../engine/units.ts";
import { carrierNames } from "../words/verdict.ts";

export const projection = 0.25;
export const turnedAngle = -1.05;
export const layers = [{ name: "air", gcm3: 0.0012 }, ...materials];
export const ink = ["#0d1f20", "#fff", "#2b1000", "#fff", "#06222e", "#fff", "#240701", "#fff", "#2a1500", "#fff"];
export const bands = [
  "#c9d8d6",
  "#0b4a4b",
  "#edab43",
  "#524039",
  "#bfdde8",
  "#3f464b",
  "#ec8c61",
  "#454851",
  "#e5b352",
  "#1c2532",
];
export const layerName = (index: number) => layers[index]!.name.replace(/^./, (letter) => letter.toUpperCase());
export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const volume = ([length, width, height]: Sides) => length * width * height * cmPerInch ** 3;
export const density = (oz: number, sides: Sides) => (oz * gramsPerOunce) / volume(sides);
export const weightOf = (value: number, sides: Sides) => (value * volume(sides)) / gramsPerOunce;
export const sizeText = (sides: Sides) => sides.join(" × ");
export const densityText = (value: number) => `${value < 0.005 ? "<0.01" : value.toFixed(2)} g/cm³`;

// A laptop window is often 730 to 810 pixels high. The layers close up so the sunk box stays on the first screen.
export function spacing(height: number) {
  const lack = clamp((970 - height) / 230, 0, 1);
  return (roomy: number, close: number) => roomy + (close - roomy) * lack;
}

export function layerOf(value: number) {
  const index = materials.findIndex((material) => material.gcm3 > value);
  return index === -1 ? layers.length : index + 1;
}

// The bottom displaces a fraction of the denser layer, with the rest still in the layer above.
export function rest(value: number, height: number, tops: readonly number[]) {
  const index = layerOf(value);
  if (index === layers.length) return tops.at(-1)! + height * 1.25;
  const above = layers[index - 1]!.gcm3;
  return tops[index]! + (height * Math.max(0, value - above)) / (layers[index]!.gcm3 - above);
}

export function weightAt(bottom: number, height: number, tops: readonly number[], size: Sides) {
  const index = Math.max(
    1,
    tops.findLastIndex((top) => top <= bottom),
  );
  const above = layers[index - 1]!.gcm3;
  const fraction = clamp((bottom - tops[index]!) / height, 0.02, 1);
  return weightOf(above + (layers[index]!.gcm3 - above) * fraction, size);
}

function measure([length, width, height]: Sides, girth: boolean) {
  return length + (girth ? 2 * (width + height) : 0);
}

function illustration(charge: Charge, ruling: Ruling) {
  const first = ruling.findings[0];
  if (first?.id === "over-limit" && first.kind !== "weight") {
    const girth = first.kind === "length-plus-girth";
    return {
      kind: "long",
      girth,
      limit: first.limit,
      read: first.read,
      yours: measure(charge.yours.sides, girth),
    } as const;
  }
  if (first?.id === "outer-size" || first?.id === "cannot-contain") return { kind: "shell" } as const;
  if (first?.id === "flat-fee" && first.fee === "hazmat_noncompliance") return { kind: "label" } as const;
  return { kind: "pair" } as const;
}

export interface Viewport {
  width: number;
  height: number;
  formBottom: number;
  ruleHeight: number;
  ruleWidth: number;
  unit: "lb" | "oz";
  readUnit: "lb" | "oz";
}

export function marginFor(width: number) {
  return width >= 760 ? clamp(width * 0.045, 40, 88) : Math.min(20, width * 0.05);
}

function weightText(oz: number, unit: "oz" | "lb") {
  return `${Number((unit === "lb" ? oz / ouncesPerPound : oz).toFixed(8))} ${unit}`;
}

export function scene(charge: Charge, ruling: Ruling, view: Viewport) {
  const { width, height, formBottom, ruleHeight, ruleWidth } = view;
  const wide = width >= 760;
  const space = spacing(height);
  const margin = marginFor(width);
  const mode = illustration(charge, ruling);
  const yours = charge.yours.sides;
  const theirs = charge.theirs.sides ?? yours;
  const ownWeight = weightText(charge.yours.oz, view.unit);
  const readWeight = charge.theirs.oz === null ? "" : weightText(charge.theirs.oz, view.readUnit);
  const ownDensity = density(charge.yours.oz, yours);
  const readDensity = ruling.gcm3 ?? (mode.kind === "shell" ? ownDensity : density(charge.yours.oz, theirs));
  const ownLayer = layerOf(ownDensity);
  const readLayer = layerOf(readDensity);
  const deepest = Math.max(ownLayer, readLayer);
  const last = Math.min(deepest, layers.length - 1);
  const tall = deepest === layers.length ? last : Math.max(1, last - 1);
  const sinking = last > 1;
  const beside = wide && width - margin * 2 - ruleWidth >= width * 0.235 && ownLayer === 1;
  const widest = Math.max(yours[0], theirs[0]);
  const tallest = Math.max(yours[2], theirs[2]);
  const deepestSide = Math.max(yours[1], theirs[1]);
  const turned =
    theirs[2] * Math.cos(turnedAngle) -
    theirs[1] * Math.sin(turnedAngle) +
    (theirs[1] * Math.cos(turnedAngle) - theirs[2] * Math.sin(turnedAngle) + theirs[0] * 0.24) * projection;
  let scale = Math.min(
    (width * (sinking ? (wide ? Math.min(0.18, (height * space(0.31, 0.27)) / width) : 0.37) : wide ? 0.235 : 0.37)) /
      (widest + deepestSide * 0.22),
    (sinking ? 150 : height * 0.31) / (tallest + deepestSide * projection),
  );
  if (mode.kind === "long") scale = Math.min((width - 2 * margin) / mode.read, (height * 0.3) / tallest);
  if (mode.kind === "label")
    scale = Math.min(
      (width * (wide ? 0.215 : 0.37)) / (widest + deepestSide * 0.22),
      (wide ? Math.max(270, height * 0.53 - formBottom - 40) : height * 0.25) / turned,
    );
  const cap = wide ? 43 : 51;
  const above = (size: Sides, value: number) => size[2] * (1 - Math.min(1, value)) + size[1] * projection;
  const headroom = Math.max(
    above(yours, ownDensity),
    mode.kind === "label" ? turned : above(theirs, sinking ? Math.min(0.4, ownDensity) : readDensity),
  );
  if (!sinking)
    scale = Math.min(
      scale,
      Math.max(60, height - formBottom - ruleHeight - cap - (mode.kind === "long" ? 135 : wide ? 116 : 85)) /
        (headroom + Math.max(yours[2] * ownDensity, theirs[2] * readDensity)),
    );
  const need = headroom * scale + cap + (wide ? 14 : 8);
  const tops = layers.map(() => 0);
  const depths = layers.map(() => 58);
  tops[1] = formBottom + need;
  let ruleTop: number;
  let hero: number;
  if (sinking) {
    const band = Math.min(230, theirs[1] * scale + 60) * projection;
    const boxHeight = tallest * scale;
    const submerged = rest(
      Math.max(ownDensity, readDensity),
      boxHeight,
      layers.map(() => 0),
    );
    const clearance = beside
      ? band + 4
      : Math.max(band, boxHeight - submerged + deepestSide * scale * projection + cap + 18);
    const titleGap = wide ? space(37, 31) : 35;
    let room = titleGap + ruleHeight + clearance;
    let bottom = wide ? Math.max(space(90, 44), submerged + space(34, 6)) : Math.max(72, submerged + 34);
    let water = wide ? space(62, 38) : 50;
    let thin = wide ? space(39, 27) : 32;
    const excess = Math.max(0, height - tops[1]! - room - (tall > 1 ? water + (tall - 2) * thin : 0) - bottom);
    if (tall === 1) room += excess;
    else {
      water += excess * 0.2;
      thin += (excess * 0.35) / Math.max(1, tall - 2);
      room += excess * (tall > 2 ? 0.35 : 0.7);
      bottom += excess * 0.1;
    }
    for (let index = 2; index <= tall; index++) tops[index] = tops[index - 1]! + (index === 2 ? water : thin);
    ruleTop = tops[tall]! + titleGap;
    if (last !== tall) tops[last] = tops[tall]! + room;
    hero = Math.max(height, tops[tall]! + room + bottom);
    depths[last] = band / projection;
  } else {
    const under =
      mode.kind === "long"
        ? wide
          ? 104
          : 112
        : (wide ? 64 : 49) + scale * Math.max(theirs[2] * readDensity, yours[2] * ownDensity);
    tops[1] = Math.max(tops[1]!, Math.min(height * 0.53, height - under - ruleHeight - 60));
    ruleTop = tops[1]! + under;
    hero = Math.max(height, ruleTop + ruleHeight + 36);
  }
  // During a change of example a disappearing layer only needs to clear the frame.
  for (let index = last + 1; index < layers.length; index++) tops[index] = hero + (index - last) * 80;
  const half = (size: Sides) => ((size[0] * 0.97 + size[1] * 0.24) * scale) / 2;
  let readX = wide ? width - margin - half(theirs) - width * 0.02 : width * 0.735;
  let ownX = wide ? readX - half(theirs) - half(yours) - width * 0.055 : width * 0.265;
  if (mode.kind === "long") {
    readX = margin + (theirs[0] * scale) / 2 + 4;
    ownX = Math.min(
      width - margin - half(yours) - (wide ? 20 : 0),
      margin + theirs[0] * scale + (width - 2 * margin - theirs[0] * scale) * 0.52,
    );
  }
  const sky = Math.min(wide ? 96 : 64, Math.max(34, (tops[1]! - formBottom) * 0.45));
  return {
    charge,
    ownWeight,
    readWeight,
    view,
    mode,
    wide,
    margin,
    yours,
    theirs,
    ownDensity,
    readDensity,
    last,
    tall,
    scale,
    tops,
    depths,
    hero,
    ruleTop,
    sky,
    ownX,
    readX,
  };
}
export type Scene = ReturnType<typeof scene>;

export function description({ charge, readWeight, ownDensity, readDensity, mode }: Scene) {
  function position(value: number) {
    const layer = layerOf(value);
    return layer === 1 ? "floats" : layer === layers.length ? "sinks past osmium" : `sinks to ${layers[layer]!.name}`;
  }
  const first = `Your ${charge.yours.shape} ${position(ownDensity)} (${densityText(ownDensity)}).`;
  const reading = readWeight || "size";
  const second =
    !readWeight && !charge.theirs.sides
      ? "The second parcel is shown at your weight."
      : `The ${reading} reading ${position(readDensity)} (${densityText(readDensity)}).`;
  if (mode.kind === "label") return `${first} ${second} A sample hazard diamond appears underneath.`;
  if (mode.kind === "shell") return `${first} A clear outline shows the size ${carrierNames[charge.carrier]} recorded.`;
  if (mode.kind === "long") return `${first} The floats mark ${mode.read} inches against a ${mode.limit} inch limit.`;
  return `${first} ${second}`;
}

export function layerLabels({ tops, depths, tall, wide, last, hero }: Scene) {
  if (last === 1) return [];
  return layers.slice(1, last + 1).map(({ gcm3 }, offset) => {
    const index = offset + 1;
    const start = tops[index]!;
    const end = index === last ? Math.min(start + 92, hero) : tops[index + 1]!;
    const y =
      index === tall
        ? start + (wide ? 23 : 19)
        : (start + end) / 2 - (index < last ? depths[index + 1]! * projection * 0.42 : 0);
    return { index, y: Math.max(start + (wide ? 18 : 16), y), name: layerName(index), value: gcm3.toFixed(2) };
  });
}

export function markers({ mode, wide, charge, margin, scale, tops }: Scene) {
  if (mode.kind !== "long") return [];
  const mark = (inches: number, text: string, row: number) => ({
    x: margin + inches * scale,
    y: tops[1]! + 16 + row * 24,
    text,
    row,
  });
  const length = charge.theirs.sides![0];
  return [
    mark(mode.yours, `yours, ${Number(mode.yours.toFixed(2))}`, 0),
    ...(wide && mode.girth && length - mode.yours > 150 / scale && mode.limit - length > 190 / scale
      ? [mark(length, `${length} long`, 0)]
      : []),
    mark(
      mode.limit,
      `${carrierNames[charge.carrier]} limit, ${mode.limit}`,
      wide && mode.limit - mode.yours > 210 / scale ? 0 : 1,
    ),
    mark(mode.read, `this reading, ${Number(mode.read.toFixed(2))} in`, wide ? 1 : 2),
  ];
}
