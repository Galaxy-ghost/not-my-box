import { formatWeight, ouncesPerPound } from "../engine/units.ts";
import type { Month, Shipment } from "../month/plan.ts";
import { densityText, layerOf, sizeText } from "../sea/scene.ts";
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
    summary: `At the weights you typed, ${floating === rows.length ? "every one of them floats" : `${number.format(floating)} of them ${floating === 1 ? "floats" : "float"}`}.`,
  };
}

export function billed({ rows, disputes, questions, fair, missing }: Month, raised: Shipment[]) {
  const n = number.format(rows.length),
    charged = total(rows),
    contested = total(raised);
  const headline = disputes.length ? `Contest ${number.format(raised.length)} of ${n}.` : `Contest none of these ${n}.`;
  const lines = [];
  if (!disputes.length) lines.push("Nothing here proves them wrong.");
  else if (charged !== null) {
    lines.push(`The charges come to ${money(charged)}.`);
    if (contested !== null) lines.push(`The numbers do not hold for ${money(contested)} of it.`);
  }
  if (questions)
    lines.push(
      `${number.format(questions)}${disputes.length ? " more" : ""} ${questions === 1 ? "needs" : "need"} a question first.`,
    );
  if (fair) lines.push(`${number.format(fair)} ${fair === 1 ? "looks" : "look"} right.`);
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
    density: theirs.oz && layerOf(billedDensity) > 1 ? ` That is ${densityText(billedDensity)}.` : "",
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
    [
      "row",
      "tracking",
      "carrier",
      "shipped weight oz",
      "shipped size in",
      "billed weight oz",
      "billed size in",
      "amount",
      "ruling",
      "why",
    ],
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

/** Two similar columns can turn every ruling around, so the page names the ones it used. */
export function sourceColumns({ columns }: Month) {
  const quoted = (field: string) => columns[field] && `\u201c${columns[field]}\u201d`;
  const weight = quoted("theirs.weight");
  const size = quoted("theirs.dimensions") ?? quoted("theirs.length");
  const read = weight ? `The billed weight is your column ${weight}` : `The recorded size is your column ${size}`;
  const charge = quoted("cents");
  return charge ? `${read}. The charge is ${charge}.` : `${read}. No column names the extra charge.`;
}
export const leftOut = ({ refused, unread }: Month) =>
  refused.length + unread ? `${rowsWord(refused.length + unread)} left out` : "";
export const unreadRows = ({ rows, refused, unread }: Month) =>
  `${rowsWord(unread)} after the first ${number.format(rows.length + refused.length)} ${unread === 1 ? "was" : "were"} not read. Paste ${unread === 1 ? "it" : "them"} separately.`;

export const exampleTable = "Weight\tSize\tBilled weight\tAmount\n9 oz\t8x6x4\t30 lb\t31.40";
export const sampleLabel = "A sample month. These numbers are invented.";
export function columnNames({ columns, ignored }: Month) {
  const understood = `Understood: ${Object.values(columns).join(", ")}.`;
  return ignored.length ? `${understood} Ignored: ${ignored.join(", ")}.` : understood;
}
export function columns(month: Month) {
  const { columns, rows, refused } = month;
  if (!Object.keys(columns).length) return "No column names were recognized. Include the header row, like this.";
  const messages = [columnNames(month)];
  if (!rows.length)
    messages.push(
      refused.length
        ? `No rows could be read. Line ${refused[0]!.line}: ${refused[0]!.reason}`
        : "Include the rows below the header.",
    );
  else messages.push(`${rowsWord(rows.length)} ready.`, leftOut(month) && `${leftOut(month)}.`);
  return messages.join(" ");
}
export function limitNotice({ visible, rows }: Month) {
  return visible.length === rows.length
    ? ""
    : `Showing the ${number.format(visible.length)} largest. The list has all ${number.format(rows.length)}.`;
}
export const groups = [
  ["dispute", "Contest"],
  ["ask", "Ask for a second look"],
  ["different-question", "Not about weight"],
  ["pay", "Pay"],
] as const;
export const guide =
  "A flag marks each box to contest. The taller the pole, the more money. Each layer shows its density in grams per cubic centimetre. If the carrier gave only a size, the box keeps your weight.";
export const privacy =
  "The page shows what the numbers imply. It cannot know what happened to the parcels. Nothing you paste leaves this page.";
export const copyLabel = (count: number) =>
  count === 1 ? "Copy the letter" : count === 2 ? "Copy both letters" : `Copy all ${number.format(count)} letters`;
export function copiedLabel(letters: readonly string[]) {
  const copied = letters.length === 1 ? "Copied" : `${number.format(letters.length)} letters copied`;
  return letters.some((letter) => letter.includes("[")) ? `${copied}. Fill in the [brackets]` : copied;
}
export function slipLocation(row: Shipment, rank: number, count: number, copied: boolean) {
  return `Row ${row.line}${rank < 0 ? "" : `, ${rank + 1} of ${count} to contest`}${row.tracking ? ` · ${row.tracking}` : ""}${copied ? ". Letter copied" : ""}`;
}
export function slipNumbers(row: Shipment) {
  const m = measurements(row);
  return {
    start: "You shipped ",
    shipped: m.shipped,
    carrier: `${m.carrier} read `,
    read: m.read,
    end: `.${m.density}`,
  };
}
export const blocked = "Copying was blocked.";
export const letGo = { headline: "Let go.", summary: "Drop your table here." };
export const fileError = "The file could not be read. Paste the rows here.";
export const saved = "Rulings saved as a CSV file.";
