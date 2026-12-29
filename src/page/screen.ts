import { rule, sortCharge } from "../engine/rule.ts";
import type { Row } from "../engine/table.ts";
import type { Charge } from "../engine/types.ts";
import { Motion } from "../sea/motion.ts";
import type { painter } from "../sea/paint.ts";
import { clamp, density, marginFor, scene, weightAt } from "../sea/scene.ts";
import { verdictWords } from "../words/verdict.ts";
import { dress, fill, inputs, keyboard } from "./controls.ts";
import { examples } from "./examples.ts";
import { inUnit, invalidNumbers, readSentences, today } from "./form.ts";
import { body, details, element, field, grow, letter, materials } from "./letter.ts";
import { download, picture } from "./picture.ts";
import { follow, seat } from "./stage.ts";

export function singlePage(paint: ReturnType<typeof painter>) {
  const page = element("single");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const hero = element("hero");
  const form = element("say");
  const grab = element("grab");
  const ruling = element("rule");
  const copyButtons = [element("copy"), element("copyAgain")];
  const buttons = document.querySelectorAll<HTMLButtonElement>("[data-example]");
  const save = element("save");
  let motion: Motion | null = null;
  let quality = 1;
  let lastFrame = 0;
  let slow = 0;
  let frame = 0;
  let visible = true;
  let debounce = 0;
  let initialized = false;
  let example = false;
  let feedbackTimer = 0;

  function draw() {
    if (!motion || page.hidden) return;
    follow(motion);
    paint.draw(motion, Math.min(devicePixelRatio, 2) * quality);
  }

  materials(paint.band, draw);

  function schedule() {
    if (page.hidden || !motion || !visible || document.hidden || reduced.matches) {
      cancelAnimationFrame(frame);
      frame = lastFrame = 0;
    } else if (!frame) frame = requestAnimationFrame(loop);
  }

  function loop(now: number) {
    frame = 0;
    if (!motion || page.hidden) return;
    const delta = Math.min(0.034, (now - lastFrame) / 1000 || 0.016);
    lastFrame = now;
    motion.step(delta);
    draw();
    slow = delta > 0.03 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && quality > 0.5) {
      quality -= 0.25;
      slow = 0;
    }
    schedule();
  }

  function mark(name: string) {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.example === name));
  }

  function showWords(headline: string, why: string, copyLabel: string | null) {
    clearTimeout(feedbackTimer);
    element("feedback").textContent = "";
    ruling.classList.toggle("long", headline.length > 14);
    element("head").textContent = headline;
    element("why").textContent = why.replace(/(\d) (lb|oz|in\b)/g, "$1\u00a0$2");
    for (const button of copyButtons) {
      button.hidden = !copyLabel;
      button.dataset.label = copyLabel ?? "";
      button.textContent = copyLabel;
    }
  }

  function incomplete(charge: Charge | null) {
    const data = inputs();
    const someSides = data.readSize.some(Boolean) && !data.readSize.every(Boolean);
    if (invalidNumbers(data))
      showWords(
        "Check the numbers.",
        "Use positive numbers up to 1,000 inches or 10,000 lb. Use commas only for thousands.",
        null,
      );
    else if (charge) showWords("What did they read?", "Add the carrier’s weight, size or extra charge.", null);
    else if (someSides)
      showWords("Check the measurements.", "Enter all three carrier measurements or leave all three blank.", null);
    else showWords("What did you ship?", "Enter the weight and all three outside measurements in inches.", null);
    element("description").textContent = "";
    motion = null;
    hero.style.height = "";
    ruling.style.top = `${Math.max(innerHeight * 0.49, form.offsetTop + form.offsetHeight + 64)}px`;
    hero.style.height = `${ruling.offsetTop + ruling.offsetHeight + 60}px`;
    ruling.style.setProperty("--on", "#fff");
    schedule();
  }

  function update(reason: "edit" | "details" | "resize" | "example") {
    if (page.hidden) return;
    if (debounce && reason !== "example") reason = "edit";
    clearTimeout(debounce);
    debounce = 0;
    const data = inputs();
    const raw = readSentences(data, details(today()));
    const charge = raw && sortCharge(raw);
    const complete = !!charge && !!(charge.theirs.oz || charge.theirs.sides || charge.cents);
    const width = document.documentElement.clientWidth;
    document.documentElement.style.setProperty("--m", `${marginFor(width)}px`);
    dress(
      data,
      charge ? density(charge.yours.oz, charge.yours.sides) : 0,
      charge?.theirs.oz ? density(charge.theirs.oz, charge.yours.sides) : 0,
    );
    hero.classList.toggle("empty", !complete);
    element("below").hidden = save.hidden = !complete;
    if (!charge || !complete) return incomplete(charge);
    const result = rule(charge);
    const words = verdictWords(charge, result);
    showWords(words.headline, words.why, words.copyLabel);
    letter(charge, result, reason === "edit" || reason === "example");
    const target = scene(charge, result, {
      width,
      unit: data.unit,
      readUnit: data.readUnit,
      height: innerHeight,
      formBottom: form.offsetTop + form.offsetHeight,
      ruleHeight: ruling.offsetHeight,
      ruleWidth: ruling.offsetWidth,
    });
    seat(target);
    if (!motion || reduced.matches || reason === "resize") {
      motion = new Motion(target);
      if (!reduced.matches && reason === "example") motion.open();
    } else motion.change(target);
    draw();
    schedule();
  }

  function load(name: string) {
    element("entry").hidden = false;
    element("back").hidden = true;
    const current = examples(today());
    const charge = current[name as keyof typeof current] ?? current.copper;
    fill(charge, name === "mine");
    example = name !== "mine";
    mark(name);
    update("example");
    if (scrollY) scrollTo(0, 0);
    if (name === "mine") field("weight").focus();
  }

  for (const button of buttons)
    button.onclick = () => {
      const name = button.dataset.example!;
      history.replaceState(null, "", `#${name}`);
      load(name);
    };
  function personalize(changed: EventTarget | null) {
    if (!example) return;
    example = false;
    mark("");
    for (const date of [field("shipped"), field("noticed")]) {
      if (changed !== date) date.value = "";
    }
  }

  keyboard();
  form.addEventListener("input", () => {
    personalize(null);
    const data = inputs();
    dress(data, motion?.target.ownDensity ?? 0, motion?.target.readDensity ?? 0);
    clearTimeout(debounce);
    debounce = window.setTimeout(() => update("edit"), 200);
  });
  for (const id of ["route", "evidence", "identifiers"]) {
    element(id).addEventListener("input", (event) => {
      personalize(event.target);
      update("details");
    });
  }
  body.addEventListener("input", () => {
    if (!example) return grow();
    personalize(null);
    update("details");
  });

  let offset = 0;
  grab.addEventListener("pointerdown", (event) => {
    if (!motion || page.hidden) return;
    grab.setPointerCapture(event.pointerId);
    offset = motion.pose.bottom - event.pageY;
    motion.drag = motion.pose.bottom;
  });
  grab.addEventListener("pointermove", (event) => {
    if (!motion || motion.drag === null) return;
    const { pose, target } = motion;
    const height = pose.theirs[2] * pose.scale;
    motion.drag = clamp(event.pageY + offset, pose.tops[1]! + 0.02 * height, target.hero - 8);
    const oz = weightAt(motion.drag, height, pose.tops, target.yours);
    field("readWeight").value = String(Math.max(0.01, Number(inUnit(oz, inputs().readUnit).toFixed(2))));
    personalize(null);
    dress(inputs(), target.ownDensity, density(oz, target.yours));
    if (reduced.matches) {
      pose.bottom = motion.drag;
      draw();
    }
  });
  grab.addEventListener("lostpointercapture", () => {
    if (!motion || motion.drag === null) return;
    motion.drag = null;
    update("edit");
  });

  async function copy(button: HTMLElement) {
    if (debounce) update("edit");
    if (!motion || button.hidden) return;
    const original = motion.target;
    const label = button.dataset.label!;
    let copied = true;
    try {
      await navigator.clipboard.writeText(body.value);
    } catch {
      body.focus({ preventScroll: true });
      body.select();
      copied = document.execCommand("copy");
      if (copied) button.focus({ preventScroll: true });
      else body.scrollIntoView({ block: "center" });
    }
    if (motion?.target !== original) return;
    for (const control of copyButtons) control.textContent = label;
    if (copied && !reduced.matches) {
      if (scrollY > 80) scrollTo({ top: 0, behavior: "smooth" });
      motion.knockBack();
    }
    button.textContent = copied ? "Copied" : "Select and copy the text";
    element("feedback").textContent = copied ? "Copied." : "Copying was blocked.";
    clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(() => {
      button.textContent = label;
      element("feedback").textContent = "";
    }, 3200);
  }
  for (const button of copyButtons) button.onclick = () => copy(button);
  save.onclick = () => {
    if (debounce) update("edit");
    if (!motion || page.hidden) return;
    const charge = motion.target.charge;
    const result = rule(charge);
    const canvas = picture(motion.target, result, verdictWords(charge, result), paint.draw);
    draw();
    download(canvas, charge);
  };

  const observer = new IntersectionObserver((entries) => {
    visible = entries[0]!.isIntersecting;
    schedule();
  });
  observer.observe(hero);
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("resize", () => {
    if (page.hidden) return;
    const view = motion?.target.view;
    if (view?.width === document.documentElement.clientWidth && view.height === innerHeight) {
      draw();
      return;
    }
    const opening = motion && motion.clock === 0 && !reduced.matches;
    update("resize");
    if (opening) {
      motion?.open();
      draw();
    }
  });
  reduced.addEventListener("change", () => update("resize"));

  function show(row?: Row) {
    page.hidden = false;
    paint.mount(hero);
    if (scrollY) scrollTo(0, 0);
    if (!row) {
      const name = location.hash.slice(1);
      if (!initialized) load(Object.hasOwn(examples(today()), name) || name === "mine" ? name : "copper");
      else {
        update("resize");
        hero.focus({ preventScroll: true });
      }
      initialized = true;
      return;
    }
    element("entry").hidden = true;
    element("back").hidden = false;
    mark("");
    example = false;
    fill(row.charge, false);
    field("tracking").value = row.tracking ?? "";
    update("example");
    element("back").focus({ preventScroll: true });
  }
  function hide() {
    if (debounce) update("edit");
    page.hidden = true;
    schedule();
  }
  return {
    show,
    hide,
    drag(x: number | null) {
      if (motion && !page.hidden) motion.fileX = x;
    },
  };
}
