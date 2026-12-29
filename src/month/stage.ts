import { element } from "../page/letter.ts";
import { bands, clamp, ink, layerName, layerOf, layers, marginFor, projection } from "../sea/scene.ts";
import { billed, letGo, shipped } from "../words/month.ts";
import type { Box, Harbour } from "./motion.ts";
import { copper, layoutMonth, type Month, steel } from "./plan.ts";

const words = element("words"),
  summary = element("summary"),
  headline = element("headline"),
  sky = element("sky");
const header = document.querySelector<HTMLElement>("#month header")!;
const labels = layers.slice(1).map(({ gcm3 }, i) => {
  const node = document.createElement("div");
  node.className = "lab";
  const amount = document.createElement("b");
  amount.textContent = gcm3.toFixed(2);
  node.append(layerName(i + 1), amount);
  node.style.color = ink[i + 1]!;
  node.style.setProperty("--under", bands[i + 1]!);
  element("labels").append(node);
  return node;
});

export function countUp(month: Month, sea: Harbour | null) {
  const done = !sea?.landing;
  const raised = done ? month.disputes : sea.contest.filter((box) => box.raise > 0).map((box) => box.row);
  const message = sea?.drag != null ? letGo : sea?.shipped ? shipped(month) : billed(month, raised);
  headline.textContent = message.headline;
  element("sum").textContent = message.summary;
  summary.classList.toggle("waiting", !done);
  summary.inert = !done || !!sea?.held;
  if (done && (sea || element("month").classList.contains("flat")))
    element("told").textContent = `${message.headline} ${message.summary}`;
}
export function measure(month: Month, flat: boolean) {
  const width = document.documentElement.clientWidth,
    height = innerHeight,
    wide = width >= 760,
    margin = marginFor(width);
  document.documentElement.style.setProperty("--m", `${margin}px`);
  header.classList.remove("dived");
  header.style.color = "";
  words.style.transform = words.style.opacity = words.style.visibility = "";
  sky.style.opacity = "";
  sky.inert = false;
  summary.style.width = summary.style.top = headline.style.fontSize = "";
  element("harbour").style.height = "";
  countUp(month, null);
  if (flat) return null;
  const deep = month.visible.some((row) => layerOf(row.billedDensity) > steel);
  const reserve = deep ? (month.visible.length > 60 || month.visible.length < 13 ? 86 : 58) : 0;
  const available = wide ? Math.min(730, width * 0.54) : width - margin * 2 - reserve;
  summary.style.width = `${available}px`;
  const range = document.createRange();
  range.selectNodeContents(headline);
  const actual = range.getBoundingClientRect().width;
  if (actual > available)
    headline.style.fontSize = `${(parseFloat(getComputedStyle(headline).fontSize) * available) / actual}px`;
  const place = layoutMonth(month.visible, {
    width,
    height,
    margin,
    words: { width: available, height: summary.offsetHeight },
    skyBottom: sky.offsetTop + sky.offsetHeight,
    labelWidth: Math.max(...labels.map((node) => node.offsetWidth)),
  });
  element("harbour").style.height = `${place.hero}px`;
  summary.style.top = `${place.wordsY}px`;
  return place;
}

export function follow(sea: Harbour) {
  const {
    camera: { dive },
    place: {
      view: { width, height, margin },
      tops,
      last,
      wide,
      hero,
      depths,
    },
  } = sea;
  const { x, y, z } = sea.cameraView;
  const side = dive > 0.5,
    base = sea.scroll,
    top = (value: number) => (value - y) * z;
  words.style.transform = `translate(${-x * z}px,${-y * z + base}px) scale(${z})`;
  words.style.opacity = String(clamp(1 - dive * 2.2, 0, 1));
  words.style.visibility = dive > 0.46 ? "hidden" : "";
  const clearBottom = side && !wide ? element("slip").offsetTop - base - 14 : height - 16;
  const appear = sea.landing ? clamp((sea.clock - sea.timetable.cameraEnd + 0.1) * 4, 0, 1) : 1;
  sky.style.opacity = String(clamp(1 - dive * 2.2, 0, 1) * appear);
  for (const [offset, node] of labels.entries()) {
    const i = offset + 1,
      a = top(tops[i]!),
      next = top(tops[i + 1] ?? Infinity);
    const lo = Math.max(a, 0),
      hi = Math.min(next, side ? height : hero);
    let center = (lo + hi) / 2 - (side ? 0 : depths[i]! * projection * 0.38);
    if (!side && i === steel) center = a + (wide ? 20 : 18) * z;
    else if (!side && i === last)
      center = a + Math.min(hero - tops[i]!, wide ? 92 : 64) * (last > copper ? 0.38 : 0.55);
    const show =
      hi - lo > 18 && center > (side ? 72 : 54) && center < (side ? clearBottom : hero) && (i <= last || side);
    const left = side ? width - margin : margin;
    node.style.transform = `translate(${left}px,${center + base - 8}px) ${side ? "translateX(-100%)" : ""}`;
    node.style.opacity = show ? String(sea.landing ? clamp((sea.clock - 1.5) * 3, 0, 1) : 1) : "0";
  }
  const at = Math.max(
    0,
    tops.findLastIndex((value) => top(value) < 34),
  );
  header.style.color = dive > 0.02 ? ink[at]! : "";
  header.style.setProperty("--under", bands[at]!);
  header.classList.toggle("dived", dive > 0.02);
}

export function placeSlip(sea: Harbour, box: Box) {
  const {
    wide,
    view: { margin, width, height },
  } = sea.place;
  const el = element("slip");
  if (!wide) el.style.left = "";
  const w = el.offsetWidth,
    h = el.offsetHeight;
  if (!wide) {
    el.style.top = `${sea.scroll + height - h - 10}px`;
    return;
  }
  if (sea.held) {
    el.style.left = `${box.row.billedSize[0] > 40 ? margin * 0.6 : Math.max(margin, width * 0.655 - 225 - w)}px`;
    el.style.top = `${clamp(height * 0.53 - h / 2, 70, height - h - 20)}px`;
    return;
  }
  const camera = sea.cameraView,
    g = sea.geometry(box);
  const x = (box.x - camera.x) * camera.z,
    y = (g.y - camera.y) * camera.z;
  const left = y < height * 0.5 ? x - w / 2 : x + g.hx + 18 + w < width - 10 ? x + g.hx + 18 : x - g.hx - 18 - w;
  el.style.left = `${clamp(left, margin * 0.4, width - w - margin * 0.4)}px`;
  el.style.top = `${sea.scroll + clamp(y + (y < height * 0.5 ? g.hy + 16 : -h * 0.6), 60, height - h - 12)}px`;
}

export function pick(sea: Harbour, vx: number, vy: number, slop: number) {
  const camera = sea.cameraView,
    x = vx / camera.z + camera.x,
    y = vy / camera.z + camera.y,
    near = slop / camera.z;
  const front = sea.order.toReversed();
  const inside = (b: Box) => {
    const g = sea.geometry(b);
    return Math.abs(x - b.x) < g.hx + g.hz * 0.24 && y > g.top && y < g.y + g.hy;
  };
  const water = sea.place.tops[1]!;
  const hit =
    front.find((b) => b.sinks && inside(b)) ??
    sea.contest.find((b) => {
      const f = b.flag!,
        top = water - f.height,
        left = f.side > 0 ? f.x : f.x - f.width;
      return x > left - near * 0.4 && x < left + f.width + 2 && y > top - 3 && y < top + f.clothHeight + 5;
    }) ??
    front.find(inside);
  if (hit) return hit;
  let nearest: Box | null = null,
    distance = near;
  for (const b of front) {
    const g = sea.geometry(b);
    const rope = b.flag && b.sinks && y > water - b.flag.height && y < g.y;
    const gap = rope
      ? Math.abs(b.x - x)
      : Math.hypot(Math.max(0, Math.abs(x - b.x) - g.hx), Math.max(0, g.top - y, y - g.y - g.hy));
    if (gap < distance) {
      distance = gap;
      nearest = b;
    }
  }
  return nearest;
}
