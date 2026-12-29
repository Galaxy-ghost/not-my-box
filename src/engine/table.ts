import type { Carrier, Charge, LabelSource, Service, Sides } from "./types.ts";
import { toInches, toOunces } from "./units.ts";

export interface TableContext {
  readonly carrier: Carrier;
  readonly source: LabelSource;
  readonly today: string;
}

export interface Row {
  readonly line: number;
  readonly tracking: string | null;
  readonly charge: Charge;
}

export interface Refused {
  readonly line: number;
  readonly text: string;
  readonly reason: string;
}

export interface Table {
  readonly rows: readonly Row[];
  readonly refused: readonly Refused[];
  readonly columns: Readonly<Record<string, string>>;
  readonly ignored: readonly string[];
}

interface RecordLine {
  line: number;
  text: string;
  cells: string[];
  unclosed: boolean;
}

// Count physical lines even inside a quoted field. Keep the original record for refusals.
function* records(text: string, separator: string): Generator<RecordLine, void> {
  let line = 1;
  let startLine = 1;
  let start = 0;
  let field = 0;
  let quoted = false;
  let cells: string[] = [];
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"' && (quoted || i === field)) {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
      continue;
    }
    const newline = c === "\r" || c === "\n";
    if (newline) line++;
    if (c !== undefined && (quoted || (!newline && c !== separator))) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      continue;
    }
    const raw = text.slice(field, i).trim();
    cells.push(raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replaceAll('""', '"').trim() : raw);
    if (c !== separator) {
      const record = text.slice(start, i);
      if (record.trim()) yield { line: startLine, text: record, cells, unclosed: quoted };
      if (c === "\r" && text[i + 1] === "\n") i++;
      start = i + 1;
      startLine = line;
      cells = [];
    }
    field = i + 1;
  }
}

type Owner = "yours" | "theirs";
type Field =
  | `${Owner}.${"weight" | "ounces" | "dimensions" | "length" | "width" | "height"}`
  | "tracking"
  | "carrier"
  | "service"
  | "shipped"
  | "noticed"
  | "cents"
  | "type";

const measures = [
  ["weight", /\b(weight|wt)\b/],
  ["dimensions", /\b(dimensions?|dims|size)\b/],
  ["length", /\blength\b/],
  ["width", /\bwidth\b/],
  ["height", /\bheight\b/],
] as const;

function meaning(words: string): Field | undefined {
  if (/\btracking\b/.test(words)) return "tracking";
  if (/\bdate\b/.test(words)) return /\b(ship|shipped|shipping|shipment)\b/.test(words) ? "shipped" : "noticed";
  if (/\bservice\b/.test(words)) return "service";
  if (/^(?:(?:transaction|adjustment) )?type$/.test(words)) return "type";
  const owner = /\b(entered|old|original|declared|my|shipped)\b/.test(words)
    ? "yours"
    : /\b(actual|new|measured|billed|corrected|carrier)\b/.test(words)
      ? "theirs"
      : null;
  // A plain "Weight" next to a "Billed weight" is the seller's own.
  const measure = measures.find(([, pattern]) => pattern.test(words))?.[0];
  if (measure) return `${owner ?? "yours"}.${measure}`;
  if (/\b(amount|adjustment|adj|charge)\b/.test(words)) return "cents";
  if (/\bcarrier\b/.test(words)) return "carrier";
}

const weightUnits = new Map<string, Parameters<typeof toOunces>[1]>([
  ["oz", "oz"],
  ["ounce", "oz"],
  ["ounces", "oz"],
  ["lb", "lb"],
  ["lbs", "lb"],
  ["pound", "lb"],
  ["pounds", "lb"],
  ["g", "g"],
  ["gram", "g"],
  ["grams", "g"],
  ["kg", "kg"],
  ["kilogram", "kg"],
  ["kilograms", "kg"],
]);

interface Column {
  index: number;
  header: string;
  weightUnit: Parameters<typeof toOunces>[1] | undefined;
  lengthUnit: "in" | "cm";
}
type Layout = Partial<Record<Field, Column>>;

/** Pounds and ounces often sit in two columns. Dropping the second would lose up to 15 oz. */
function freeField(field: Field | undefined, unit: Column["weightUnit"], layout: Layout) {
  if (!field || !layout[field]) return field;
  if (field !== "yours.weight" && field !== "theirs.weight") return;
  const ounces: Field = field === "yours.weight" ? "yours.ounces" : "theirs.ounces";
  return layout[field].weightUnit === "lb" && unit === "oz" && !layout[ounces] ? ounces : undefined;
}

function layoutFor(headers: string[]) {
  const layout: Layout = {};
  const ignored: string[] = [];
  headers.forEach((header, index) => {
    const words = header
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const units = new Set(
      words
        .split(" ")
        .map((word) => weightUnits.get(word))
        .filter((unit) => unit !== undefined),
    );
    const weightUnit = units.size === 1 ? units.values().next().value : undefined;
    const field = freeField(meaning(words), weightUnit, layout);
    if (!field) {
      ignored.push(header);
      return;
    }
    layout[field] = {
      index,
      header,
      weightUnit,
      lengthUnit: /\b(cm|centimet(?:er|re)s?)\b/.test(words) ? "cm" : "in",
    };
  });
  return { layout, ignored };
}

function findHeader(text: string) {
  let best: { separator: string; header: RecordLine; layout: Layout; ignored: string[] } | undefined;
  let score = -1;
  for (const separator of ["\t", ",", ";"]) {
    const lines = records(text, separator);
    // The export may have a report title before the column names.
    for (let i = 0; i < 2; i++) {
      const header = lines.next().value;
      if (!header) break;
      const { layout, ignored } = layoutFor(header.cells);
      const matches = Object.keys(layout).length;
      const rank = header.cells.length > 1 ? matches + 1 : 0;
      if (rank > score) {
        best = { separator, header, layout, ignored };
        score = rank;
      }
      if (layout["yours.weight"] || layout["yours.dimensions"]) break;
    }
  }
  return best;
}

function positive(value: number) {
  return value > 0 && Number.isFinite(value) ? value : null;
}

function weight(value: string, column: Column | undefined) {
  const pair = /^(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\s*(\d+(?:\.\d+)?)\s*(?:oz|ounces?)$/i.exec(value);
  if (pair) return positive(toOunces(Number(pair[1]), "lb") + Number(pair[2]));
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*([a-z]+)?$/i.exec(value);
  if (!match) return null;
  const unit = match[2] ? weightUnits.get(match[2].toLowerCase()) : column?.weightUnit;
  return unit ? positive(toOunces(Number(match[1]), unit)) : null;
}

function readWeight(cells: string[], layout: Layout, owner: Owner) {
  const column = layout[`${owner}.weight`];
  const extra = layout[`${owner}.ounces`];
  const value = (column && cells[column.index]) ?? "";
  if (!extra) return { given: value !== "", oz: weight(value, column) };
  const ounces = cells[extra.index] ?? "";
  const parts = [weight(value || "0 lb", column), weight(ounces || "0 oz", extra)];
  const readable = [value, ounces].every((cell, i) => Number(cell) === 0 || parts[i] !== null);
  const total = (parts[0] ?? 0) + (parts[1] ?? 0);
  return { given: value !== "" || ounces !== "", oz: readable ? positive(total) : null };
}

function length(value: string, unit: "in" | "cm") {
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*(in|inches|inch|"|cm)?$/i.exec(value);
  if (!match) return null;
  const inches = toInches(Number(match[1]), match[2] ? (match[2].toLowerCase() === "cm" ? "cm" : "in") : unit);
  return positive(inches);
}

function dimensions(cells: string[], layout: Layout, owner: Owner): Sides | null {
  const combined = layout[`${owner}.dimensions`];
  const value = combined && cells[combined.index];
  let sides: (number | null | undefined)[];
  if (combined && value) {
    const parts = value.split(/[x×]/i, 4);
    if (parts.length !== 3) return null;
    const unit = /cm$/i.test(value) ? "cm" : /(?:in|inches|inch|")$/i.test(value) ? "in" : combined.lengthUnit;
    sides = parts.map((part) => length(part.trim(), unit));
  } else {
    sides = (["length", "width", "height"] as const).map((axis) => {
      const column = layout[`${owner}.${axis}`];
      return column && length(cells[column.index] ?? "", column.lengthUnit);
    });
  }
  const [a, b, c] = sides;
  return a && b && c ? [a, b, c] : null;
}

function money(value: string) {
  const amount = value.replaceAll(/[$\s]/g, "");
  const parentheses = amount.startsWith("(") && amount.endsWith(")");
  const number = parentheses ? amount.slice(1, -1) : amount;
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(number)) return null;
  const cents = Math.round(Number(number.replaceAll(",", "")) * 100);
  if (!Number.isSafeInteger(cents)) return null;
  return parentheses ? -Math.abs(cents) : cents;
}

function date(value: string) {
  const us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(value);
  let stamp = value;
  if (us) {
    const year = us[3]!.length === 2 ? `20${us[3]}` : us[3];
    stamp = `${year}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(stamp);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(stamp) ? stamp : null;
}

function service(value: string): Service | null {
  if (/\bground[ -]advantage\b/i.test(value)) return "ground-advantage";
  if (/\bpriority\b/i.test(value)) return "priority";
  return null;
}

/** Some exports show a charge as money out, with a minus sign. The commoner sign is the charge. */
function chargeSign(amounts: readonly (number | null)[]) {
  const signs = amounts.map((cents) => Math.sign(cents ?? 0));
  return signs.reduce((sum, sign) => sum + sign, 0) < 0 ? -1 : 1;
}

function readRow({ cells, line }: RecordLine, layout: Layout, sign: number, context: TableContext): Row | string {
  function get(field: Field) {
    const column = layout[field];
    return column ? (cells[column.index] ?? "") : "";
  }

  const amount = get("cents");
  const paid = money(amount);
  const cents = paid && paid * sign;
  if ((cents !== null && cents < 0) || /\b(refund|credit)\b/i.test(`${get("type")} ${amount}`)) {
    return "This one is a refund.";
  }
  const { oz } = readWeight(cells, layout, "yours");
  if (oz === null) return "Enter your weight with a unit such as oz or lb.";
  const sides = dimensions(cells, layout, "yours");
  if (!sides) return "Enter your box dimensions as length, width and height.";
  const { given, oz: measured } = readWeight(cells, layout, "theirs");
  if (given && measured === null) {
    return "Enter the carrier's weight with a unit such as oz or lb.";
  }
  const measuredSides = dimensions(cells, layout, "theirs");
  if (get("theirs.dimensions") && !measuredSides) return "Enter the carrier's dimensions as length, width and height.";
  if (measured === null && !measuredSides) return "Enter the carrier's weight or all three dimensions.";

  const tracking = get("tracking") || null;
  const stated = /\b(usps|ups|fedex)\b/i.exec(get("carrier"))?.[1]?.toLowerCase();
  const carrier =
    stated === "usps" || stated === "ups" || stated === "fedex"
      ? stated
      : tracking?.toUpperCase().startsWith("1Z")
        ? "ups"
        : context.carrier;
  return {
    line,
    tracking,
    charge: {
      ...context,
      carrier,
      service: carrier === "usps" ? service(get("service")) : null,
      yours: { oz, sides, shape: "box" },
      theirs: { oz: measured, sides: measuredSides },
      cents,
      shipped: date(get("shipped")),
      noticed: date(get("noticed")) ?? context.today,
      evidence: [],
    },
  };
}

export function readTable(text: string, context: TableContext): Table {
  const rows: Row[] = [];
  const refused: Refused[] = [];
  const input = text.replace(/^\uFEFF/, "");
  const match = findHeader(input);
  if (!match) return { rows, refused, columns: {}, ignored: [] };
  const { separator, header, layout, ignored } = match;
  const columns = Object.fromEntries(Object.entries(layout).map(([field, column]) => [field, column.header]));
  const body = [...records(input, separator)].filter((record) => record.line > header.line);
  const amounts = layout.cents;
  const sign = chargeSign(amounts ? body.map(({ cells }) => money(cells[amounts.index] ?? "")) : []);
  for (const record of body) {
    const result = record.unclosed
      ? "A quoted field has no closing quote."
      : record.cells.length > header.cells.length
        ? "There are more fields than column names."
        : readRow(record, layout, sign, context);
    if (typeof result === "string")
      refused.push({ line: record.line, text: record.text.slice(0, 120), reason: result });
    else rows.push(result);
  }
  return { rows, refused, columns, ignored };
}
