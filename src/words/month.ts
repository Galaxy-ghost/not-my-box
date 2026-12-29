import { formatWeight, ouncesPerPound } from "../engine/units.ts";
import type { Month, Shipment } from "../month/plan.ts";
import { densityText, sizeText } from "../sea/scene.ts";
import { carrierNames } from "./verdict.ts";

const number = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (cents: number | null) => (cents === null ? "No amount" : dollars.format(cents / 100));
export const rowsWord = (n: number) => `${number.format(n)} ${n === 1 ? "row" : "rows"}`;
export const shortWeight = (oz: number) =>
  oz < ouncesPerPound ? `${Number(oz.toFixed(1))} oz` : `${Number((oz / ouncesPerPound).toFixed(1))} lb`;
export function total(rows: readonly Shipment[]) {
  return rows.some((row) => row.charge.cents !== null)
    ? rows.reduce((sum, row) => sum + (row.charge.cents ?? 0), 0)
    : null;
}

export function shipped({ rows, floating }: Month) {
  const count = number.format(rows.length);
  return {
    headline: `You shipped ${count}.`,
    summary: `At the weights you typed, ${floating === rows.length ? "every one of them floats" : `${number.format(floating)} of them float`}.`,
  };
}

export function billed({ rows, disputes, questions, missing }: Month, raised: Shipment[]) {
  const n = number.format(rows.length),
    charged = total(rows),
    contested = total(raised);
  const headline = disputes.length ? `Contest ${number.format(raised.length)} of ${n}.` : `Contest none of these ${n}.`;
  const lines = [];
  if (!disputes.length) lines.push("Nothing here proves them wrong.");
  else if (charged !== null) {
    lines.push(`They took ${money(charged)} after you paid.`);
    if (contested !== null) lines.push(`The numbers do not hold for ${money(contested)} of it.`);
  }
  if (questions)
    lines.push(
      `${number.format(questions)}${disputes.length ? " more" : ""} ${questions === 1 ? "needs" : "need"} a question first.`,
    );
  if (missing) lines.push(`${rowsWord(missing)} ${missing === 1 ? "has" : "have"} no amount.`);
  return { headline, summary: lines.join(" ") };
}

export function measurements({ charge: { carrier, yours, theirs }, billedDensity }: Shipment) {
  const read = [theirs.oz !== null && formatWeight(theirs.oz), theirs.sides && `${sizeText(theirs.sides)} in`]
    .filter(Boolean)
    .join(", ");
  return {
    shipped: `${formatWeight(yours.oz)}, ${sizeText(yours.sides)} in`,
    read,
    carrier: carrierNames[carrier],
    density: theirs.oz && billedDensity >= 1 ? ` That is ${densityText(billedDensity)}.` : "",
  };
}

export function copyAll({ disputes }: Month) {
  return disputes.map((r) => `${r.tracking ?? `Row ${r.line}`}\n${r.letter}`).join("\n\n");
}

function cell(value: string | number | null | undefined) {
  if (value == null) return "";
  const text = String(value);
  const safe = /^\s*[=+@-]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
export function csv({ rows, refused }: Month) {
  return [
    ["row", "tracking", "carrier", "shipped oz", "shipped in", "billed oz", "billed in", "amount", "ruling", "why"],
    ...rows.map(({ line, tracking, charge: { carrier, yours, theirs, cents }, words }) => [
      line,
      tracking,
      carrierNames[carrier],
      yours.oz,
      yours.sides.join(" x "),
      theirs.oz,
      theirs.sides?.join(" x "),
      cents === null ? "" : (cents / 100).toFixed(2),
      words.headline,
      words.why,
    ]),
    ...refused.map((r) => [r.line, "", "", "", "", "", "", "", "Left out", r.reason]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
