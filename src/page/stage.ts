import { boxes, type Motion } from "../sea/motion.ts";
import {
  bands,
  clamp,
  densityText,
  description,
  ink,
  layerLabels,
  markers,
  projection,
  type Scene,
} from "../sea/scene.ts";
import { carrierNames } from "../words/verdict.ts";
import { element, strata } from "./letter.ts";

function label(className: string, text: string, y: number) {
  const node = document.createElement("div");
  node.className = className;
  node.textContent = text;
  node.style.top = `${y}px`;
  return node;
}

function color(node: HTMLElement, index: number) {
  node.style.color = ink[index]!;
  node.style.setProperty("--glow", index ? bands[index]! : "transparent");
}

export function seat(target: Scene) {
  const rule = element("rule");
  element("hero").style.height = `${target.hero}px`;
  rule.style.top = `${target.ruleTop}px`;
  rule.style.setProperty("--on", ink[target.tall]!);
  element("description").textContent = description(target);
  element("labs").replaceChildren(
    ...layerLabels(target).map(({ index, y, name, value }) => {
      const node = label("lab", name, y);
      const amount = document.createElement("b");
      amount.textContent = value;
      node.append(amount);
      color(node, index);
      return node;
    }),
  );
  element("marks").replaceChildren(
    ...markers(target).map(({ x, y, text, row }) => {
      const node = label("mark", text, y);
      node.style.left = `${x}px`;
      node.style.setProperty("--up", `${19 + row * 24}px`);
      return node;
    }),
  );
  strata(target.last);
}

export function captions(target: Scene, turned: boolean) {
  const { charge, readDensity, ownDensity } = target;
  const carrier = carrierNames[charge.carrier];
  const title = turned
    ? "Look for one like this"
    : charge.theirs.sides || target.readWeight
      ? `What ${carrier} read`
      : "At your weight";
  const detail = target.readWeight ? `${target.readWeight} · ` : "";
  return [
    ["What you shipped", densityText(ownDensity)],
    [title, `${detail}${densityText(readDensity)}`],
  ] as const;
}

export function follow(motion: Motion) {
  const { pose, target } = motion;
  const { view, margin } = target;
  const [own, read, outline] = boxes(motion);
  const labels = captions(target, pose.sticker > 0.5 && Math.abs(pose.turn) > 0.6);
  const roof = (box: typeof own) => box.center[1] - box.height - (box.center[2] + box.depth * 0.55) * projection - 9;
  const tops = [roof(own), pose.shell > 0.5 ? Math.min(roof(read), roof(outline)) : roof(read)];
  for (const [index, id] of ["own", "read"].entries()) {
    const node = element(id);
    const [text, detail] = labels[index]!;
    const key = text + detail;
    if (node.dataset.key !== key) {
      node.dataset.key = key;
      node.textContent = text;
      const info = document.createElement("small");
      info.textContent = detail;
      node.append(info);
      if (index) {
        const hint = document.createElement("small");
        hint.className = "hint";
        hint.textContent = " ↕ Drag to weigh";
        node.append(hint);
      }
    }
    const top = tops[index]!;
    // A label crossing the form or ruling would obscure the numbers beneath it.
    const overWords =
      top - node.offsetHeight < view.formBottom ||
      (top >= target.ruleTop &&
        top - node.offsetHeight <= target.ruleTop + view.ruleHeight &&
        pose.readX - node.offsetWidth / 2 < target.margin + view.ruleWidth);
    node.style.opacity = overWords ? "0" : "1";
    const padding = node.offsetWidth / 2 + margin * 0.45;
    const x = clamp(index ? pose.readX : pose.ownX, padding, view.width - padding);
    node.style.left = `${x}px`;
    node.style.top = `${top}px`;
    const layer = Math.max(
      0,
      pose.tops.findLastIndex((value) => value < top - 15),
    );
    color(node, layer);
    node.classList.toggle("submerged", layer > 0);
  }
  const grab = element("grab").style;
  const width = Math.max(read.width, outline.width) * 2 + 16;
  const bottom = read.center[1] + read.height;
  const height = Math.max(52, bottom - tops[1]! + 10);
  grab.left = `${pose.readX - width / 2}px`;
  grab.top = `${bottom - height + 8}px`;
  grab.width = `${width}px`;
  grab.height = `${height}px`;
}
