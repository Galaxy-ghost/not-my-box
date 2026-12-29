import { element } from "../page/letter.ts";
import type { painter } from "../sea/paint.ts";
import {
  blocked,
  copiedLabel,
  copyAll,
  copyLabel,
  csv,
  leftOut,
  limitNotice,
  money,
  sampleLabel,
  saved,
  slipLocation,
  slipNumbers,
  sourceColumns,
} from "../words/month.ts";
import { writeList } from "./list.ts";
import { type Box, Harbour } from "./motion.ts";
import { monthPainter } from "./paint.ts";
import type { Month, Shipment } from "./plan.ts";
import { countUp, follow, measure, pick, placeSlip } from "./stage.ts";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const page = element("month"),
  hero = element("harbour"),
  slip = element("slip"),
  list = element("list");
const told = element("told"),
  stops = element("stops");
const btn = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!;
const next = btn("nextBox"),
  prev = btn("prev"),
  one = btn("copyOne"),
  all = btn("all");
const timers = new WeakMap<HTMLElement, number>();

async function clipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.className = "sr";
    field.value = value;
    const before = document.activeElement;
    page.append(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    return copied;
  }
}
function save(month: Month) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv(month)], { type: "text/csv;charset=utf-8" }));
  link.download = "not-my-box-month.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  told.textContent = saved;
}
export function monthPage(paint: ReturnType<typeof painter>, open: (row: Shipment) => void) {
  let month: Month;
  let sea: Harbour | null = null;
  let copied = new Set<Shipment>();
  let renderer: typeof paint.renderer = null;
  let prepare: ReturnType<typeof monthPainter> | null = null;
  let draw: ((pixels: number) => void) | null = null;
  let frame = 0,
    last = 0,
    until = 0,
    slow = 0,
    quality = 1,
    leaving = 0;
  let shown = "";
  function render() {
    if (!sea || !draw || page.hidden) return;
    const state =
      sea.drag !== null
        ? "drag"
        : !sea.landing
          ? "done"
          : sea.shipped
            ? "shipped"
            : String(sea.contest.filter((b) => b.raise > 0).length);
    if (state !== shown) {
      shown = state;
      countUp(month, sea);
    }
    draw(Math.min(devicePixelRatio, 2) * quality);
    follow(sea);
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = last = 0;
  }
  function outside() {
    return page.hidden || document.hidden || !sea || scrollY >= sea.place.hero - 1;
  }
  function wake() {
    if (!sea || outside()) return pause();
    if (reduced.matches) {
      sea.jump();
      render();
      return;
    }
    until = sea.clock + 9;
    if (!frame) frame = requestAnimationFrame(loop);
  }
  function loop(time: number) {
    frame = 0;
    if (!sea || outside()) return pause();
    const dt = last ? Math.min(0.034, (time - last) / 1000) : 0.016;
    last = time;
    sea.step(dt);
    render();
    slow = dt > 0.03 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && quality > 0.5) {
      quality -= 0.25;
      slow = 0;
    }
    if (sea.clock < until || sea.drag !== null) frame = requestAnimationFrame(loop);
    else last = 0;
  }
  function hideSlip() {
    clearTimeout(leaving);
    slip.classList.remove("on");
    slip.inert = true;
    hero.classList.remove("over");
    if (sea) sea.hover = null;
  }
  function fillSlip(box: Box) {
    if (!sea) return;
    const { row } = box,
      c = sea.contest,
      at = c.indexOf(box);
    slip.inert = false;
    slip.classList.toggle("contest", !!box.flag);
    slip.classList.toggle("held", !!sea.held);
    element("location").textContent = slipLocation(row, at, c.length, copied.has(row));
    element("ruling").textContent = row.words.headline;
    element("price").textContent = money(row.charge.cents);
    const text = slipNumbers(row);
    const own = document.createElement("b"),
      read = document.createElement("b");
    own.textContent = text.shipped;
    read.textContent = text.read;
    element("numbers").replaceChildren(
      text.start,
      own,
      ".",
      document.createElement("br"),
      text.carrier,
      read,
      text.end,
    );
    element("reason").textContent = row.reason;
    one.hidden = !row.letter;
    clearTimeout(timers.get(one));
    delete one.dataset.label;
    one.textContent = box.flag ? copyLabel(1) : row.words.copyLabel;
    const before = c[at - 1],
      after = c[at + 1];
    prev.disabled = !before;
    prev.textContent = before ? `← ${money(before.row.charge.cents)}` : "";
    next.disabled = !after;
    next.textContent = after ? `${money(after.row.charge.cents)} →` : "";
    slip.classList.add("on");
    placeSlip(sea, box);
  }
  function hold(box: Box | null, focus: boolean) {
    if (!sea) return;
    hideSlip();
    if (box && scrollY) {
      scrollTo({ top: 0, behavior: "instant" });
      if (!sea.held) sea.camera.y -= sea.scroll;
    }
    sea.scroll = scrollY;
    sea.hold(box);
    element("summary").inert = element("sky").inert = !!box;
    const at = box?.flag?.tile ?? 0;
    for (const [index, node] of [...stops.children].entries()) (node as HTMLElement).tabIndex = index === at ? 0 : -1;
    if (box) {
      fillSlip(box);
      if (focus && box.flag) (stops.children[at] as HTMLElement).focus({ preventScroll: true });
      else if (focus) btn("openBox").focus({ preventScroll: true });
    } else if (focus) {
      const target = btn("go").hidden ? btn("csv") : btn("go");
      target.focus({ preventScroll: true });
      // The words stay hidden until the camera is back up.
      if (document.activeElement !== target) hero.focus({ preventScroll: true });
    }
    wake();
  }
  function step(by: number) {
    if (!sea?.contest.length) return;
    const c = sea.contest,
      at = sea.held ? c.indexOf(sea.held) : -1;
    hold(c[at < 0 ? (by > 0 ? 0 : c.length - 1) : (at + by + c.length) % c.length]!, true);
  }
  async function copy(row: Shipment | null, button: HTMLElement) {
    const current = month;
    const ok = await clipboard(row ? row.letter! : copyAll(month));
    if (current !== month) return;
    const rows = row ? [row] : month.disputes;
    const message = ok ? copiedLabel(rows.map((item) => item.letter!)) : blocked;
    told.textContent = message;
    if (ok) {
      for (const item of rows) copied.add(item);
      sea?.copy(rows);
      wake();
    }
    const active = sea?.held ?? sea?.hover;
    if (button === one && active?.row !== row) return;
    if (ok && row && active?.row === row) fillSlip(active);
    clearTimeout(timers.get(button));
    const label = button.dataset.label ?? button.textContent;
    button.dataset.label = label;
    button.textContent = message;
    timers.set(
      button,
      window.setTimeout(() => {
        button.textContent = label;
        delete button.dataset.label;
      }, 3000),
    );
  }
  function layout(land: boolean, newTable: boolean) {
    pause();
    const held = sea?.held?.row;
    const hadSea = !page.classList.contains("flat");
    hideSlip();
    if (renderer !== paint.renderer) {
      renderer = paint.renderer;
      prepare = null;
      if (renderer) {
        try {
          prepare = monthPainter(renderer);
        } catch (error) {
          console.warn("Showing the list", error);
        }
      }
    }
    const flat = !prepare;
    page.classList.toggle("flat", flat);
    const place = measure(month, flat);
    sea = place ? new Harbour(place, land, reduced.matches, copied) : null;
    draw = sea && prepare ? prepare(sea) : null;
    stops.replaceChildren();
    if (newTable || hadSea !== !!sea)
      writeList(month, flat, (row) => hold(sea!.boxes.find((b) => b.row === row)!, true), open, copy);
    if (!sea) return;
    sea.scroll = scrollY;
    if (!sea.landing) sea.jump();
    btn("go").hidden = !sea.contest.length;
    for (const [index, box] of sea.contest.entries()) {
      const stop = document.createElement("button");
      stop.type = "button";
      stop.tabIndex = index ? -1 : 0;
      stop.setAttribute(
        "aria-label",
        `${slipLocation(box.row, index, sea.contest.length, false)}. ${money(box.row.charge.cents)}. ${box.row.reason}`,
      );
      stop.onfocus = () => {
        if (sea?.held !== box) hold(box, false);
      };
      stop.onclick = () => hold(box, false);
      stops.append(stop);
    }
    shown = "";
    if (held && !newTable) {
      hold(sea.boxes.find((b) => b.row === held) ?? null, false);
      sea.jump();
    }
    render();
    wake();
  }
  function show(data?: Month, sample = false) {
    page.hidden = false;
    paint.mount(hero);
    scrollTo({ top: 0, behavior: "instant" });
    if (data) {
      told.textContent = "";
      month = data;
      sea = null;
      copied = new Set();
      clearTimeout(timers.get(all));
      delete all.dataset.label;
      all.textContent = copyLabel(month.disputes.length);
      all.hidden = !month.disputes.length;
      btn("go").hidden = !month.visible.some((r) => r.verdict === "dispute");
      btn("go").textContent = month.disputes.length === 1 ? "Go to it" : "Go through them";
      element("sampleLabel").textContent = sample ? sampleLabel : sourceColumns(month);
      element("yourTable").textContent = sample ? "Paste your own table" : "Check the columns";
      element("anywhere").hidden = !sample;
      element("limit").textContent = limitNotice(month);
      element("limit").hidden = month.rows.length === month.visible.length;
      element("refusals").textContent = leftOut(month);
      element("refusals").hidden = !leftOut(month);
    }
    layout(!!data, !!data);
    hero.focus({ preventScroll: true });
  }
  function hide() {
    pause();
    hideSlip();
    sea = null;
    draw = null;
    page.hidden = true;
  }
  function drag(x: number | null) {
    if (!sea || page.hidden || sea.drag === x) return;
    if (sea.landing || sea.held) hold(null, false);
    sea.drag = x;
    wake();
  }
  function toList(target: HTMLElement) {
    if (sea?.held || sea?.landing) hold(null, false);
    target.scrollIntoView({ behavior: reduced.matches ? "instant" : "smooth" });
    target.focus({ preventScroll: true });
  }
  btn("csv").onclick = () => save(month);
  all.onclick = () => copy(null, all);
  btn("go").onclick = () => step(1);
  btn("readList").onclick = () => toList(list);
  btn("refusals").onclick = () => toList(element("left"));
  element("skip").onclick = (event) => {
    event.preventDefault();
    toList(list);
  };
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  btn("up").onclick = () => hold(null, true);
  one.onclick = () => {
    const box = sea?.held ?? sea?.hover;
    if (box) void copy(box.row, one);
  };
  btn("openBox").onclick = () => {
    const box = sea?.held ?? sea?.hover;
    if (box) open(box.row);
  };
  function leave() {
    clearTimeout(leaving);
    leaving = window.setTimeout(() => {
      if (!sea?.held && !slip.contains(document.activeElement)) hideSlip();
    }, 240);
  }
  const interactive = (target: EventTarget | null) => target instanceof Element && target.closest("button,a,#slip");
  hero.addEventListener("pointermove", (event) => {
    if (!sea || sea.landing || sea.held || event.pointerType === "touch") return;
    clearTimeout(leaving);
    if (slip.contains(event.target as Node)) return;
    const box = interactive(event.target) ? null : pick(sea, event.clientX, event.clientY, 8);
    if (!box) return leave();
    if (box === sea.hover) return;
    sea.hover = box;
    hero.classList.add("over");
    fillSlip(box);
    if (!sea.reduced && !box.sinks) box.speed -= 26;
    wake();
  });
  hero.addEventListener("pointerleave", leave);
  let down: PointerEvent | null = null;
  hero.addEventListener("pointerdown", (event) => {
    down = event;
  });
  hero.addEventListener("click", (event) => {
    if (!sea || interactive(event.target)) return;
    if (sea.landing) return hold(null, false);
    if (down && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 10) return;
    const box = pick(sea, event.clientX, event.clientY, sea.place.wide ? 8 : 22);
    if (box !== sea.held) hold(box, false);
  });
  hero.addEventListener(
    "touchend",
    (event) => {
      if (!down || !sea?.held) return;
      const touch = event.changedTouches[0]!,
        dx = touch.clientX - down.clientX,
        dy = touch.clientY - down.clientY;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx < 0 ? 1 : -1);
    },
    { passive: true },
  );
  document.addEventListener("keydown", (event) => {
    if (!sea || page.hidden || event.metaKey || event.ctrlKey || event.altKey || document.querySelector("dialog[open]"))
      return;
    if (event.key === "Escape" && (sea.held || sea.landing)) return hold(null, !!sea.held);
    if (scrollY > sea.place.view.height * 0.5 && !sea.held) return;
    const forward = event.key === "ArrowRight" || (sea.held && event.key === "ArrowDown");
    const back = event.key === "ArrowLeft" || (sea.held && event.key === "ArrowUp");
    if ((forward || back) && sea.contest.length) {
      event.preventDefault();
      step(forward ? 1 : -1);
    }
  });
  window.addEventListener(
    "scroll",
    () => {
      if (!sea || page.hidden) return;
      if (sea.held && scrollY > 40) hold(null, false);
      if (!sea.held && sea.camera.dive === 0) sea.camera.y += scrollY - sea.scroll;
      sea.scroll = scrollY;
      if (scrollY >= sea.place.hero - 1) {
        pause();
        return;
      }
      if (!sea.held && sea.hover) hideSlip();
      wake();
    },
    { passive: true },
  );
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("resize", () => {
    if (!page.hidden) layout(false, false);
  });
  reduced.addEventListener("change", () => {
    if (!page.hidden) layout(false, false);
  });
  return { show, hide, drag };
}
