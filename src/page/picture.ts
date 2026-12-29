import type { Charge, Ruling } from "../engine/types.ts";
import { formatWeight } from "../engine/units.ts";
import { boxes, Motion } from "../sea/motion.ts";
import { canvasOf, type painter } from "../sea/paint.ts";
import { ink, layerLabels, markers, projection, scene, sizeText } from "../sea/scene.ts";
import { carrierNames, type Words } from "../words/verdict.ts";
import { captions } from "./stage.ts";

export function picture(charge: Charge, ruling: Ruling, words: Words, paint: ReturnType<typeof painter>) {
  const width = 1600,
    height = 1200;
  const canvas = canvasOf(width, height);
  const context = canvas.getContext("2d")!;
  const font = (size: number, weight: number) => {
    context.font = `${weight} ${size}px "Parcel Sans",system-ui,sans-serif`;
  };
  font(30, 470);
  const lines = [""];
  for (const word of words.why.split(" ")) {
    const line = `${lines.at(-1)} ${word}`.trim();
    if (context.measureText(line).width > 860) lines.push(word);
    else lines[lines.length - 1] = line;
  }
  const target = scene(charge, ruling, {
    width,
    height,
    formBottom: 180,
    ruleWidth: 860,
    ruleHeight: 150 + lines.length * 44,
  });
  const motion = new Motion(target);
  const { margin, ruleTop, tall, hero } = target;
  context.scale(1, height / hero);
  context.drawImage(paint(motion, 1), 0, 0);
  context.fillStyle = ink[0]!;
  font(44, 600);
  context.fillText(
    `Shipped: ${formatWeight(charge.yours.oz)}, ${sizeText(charge.yours.sides)} in`,
    margin,
    98,
    width - margin * 2,
  );
  context.fillStyle = "#a3150d";
  const numbers = [
    charge.theirs.oz === null ? null : formatWeight(charge.theirs.oz),
    charge.theirs.sides ? `${sizeText(charge.theirs.sides)} in` : null,
    charge.cents === null ? null : `$${(charge.cents / 100).toFixed(2)}`,
  ].filter(Boolean);
  context.fillText(`${carrierNames[charge.carrier]}: ${numbers.join(", ")}`, margin, 160, width - margin * 2);
  context.textAlign = "right";
  context.fillStyle = ink[0]!;
  font(22, 550);
  context.fillText("Drawn from the seller's numbers. Not a photo.", width - 32, 36);
  context.textAlign = "left";
  context.fillStyle = ink[tall]!;
  font(96, 820);
  context.fillText(words.headline, margin - 4, ruleTop + 96, width - 2 * margin);
  font(30, 470);
  for (const [index, line] of lines.entries()) context.fillText(line, margin, ruleTop + 152 + index * 44);
  const [own, read, outline] = boxes(motion);
  const labels = captions(target, target.mode.kind === "label");
  context.textAlign = "center";
  for (const [index, box] of [
    own,
    target.mode.kind === "shell" && outline.height > read.height ? outline : read,
  ].entries()) {
    const top = box.center[1] - box.height - (box.center[2] + box.depth * 0.55) * projection - 12;
    const layer = Math.max(
      0,
      target.tops.findLastIndex((value) => value < top - 14),
    );
    context.fillStyle = ink[layer]!;
    font(21, 650);
    context.fillText(labels[index]![0], box.center[0], top - 24);
    font(19, 500);
    context.fillText(labels[index]![1], box.center[0], top);
  }
  context.textAlign = "left";
  font(21, 650);
  for (const { index, name, value, y } of layerLabels(target)) {
    context.fillStyle = ink[index]!;
    context.fillText(`${name}  ${value} g/cm³`, margin, y + 7);
  }
  context.textAlign = "right";
  context.fillStyle = "#fff";
  for (const mark of markers(target)) {
    context.fillText(mark.text, mark.x - 10, mark.y + 20);
    context.fillRect(mark.x - 2, target.tops[1]! + 8, 2, 30 + mark.row * 24);
  }
  return canvas;
}

export function download(canvas: HTMLCanvasElement, charge: Charge) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `not-my-box-${charge.carrier}.png`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 4000);
  });
}
