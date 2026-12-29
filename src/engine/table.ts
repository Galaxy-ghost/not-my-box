import type { Carrier, Charge, LabelSource, Service, Sides } from "./types.ts";
import { ouncesPerPound, toInches, toOunces } from "./units.ts";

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
  /** Rows after the limit. */
  readonly unread: number;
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
  | "currency"
  | "cents"
  | "type";

const measures = [
  ["weight", /\b(weight|wt)\b/],
  ["dimensions", /\b(dimensions?|dims|size)\b/],
  ["length", /\blength\b/],
  ["width", /\bwidth\b/],
  ["height", /\bheight\b/],
] as const;

const sellerWords = /\b(entered|old|original|declared|my|shipped)\b/;
const carrierWords = /\b(actual|new|measured|billed|corrected|adjusted|adjustment|adj|carrier)\b/;

const adjustmentWords = /\b(adjustment|adj)\b/;
const extraWords = /\b(extra|additional|difference)\b/;

/** When two columns mean the same thing, the clearer name wins. */
function clarity(field: Field, words: string) {
  if (field === "cents") return adjustmentWords.test(words) ? 2 : Number(extraWords.test(words));
  if (field.startsWith("theirs.")) return Number(/\b(billed|corrected|adjusted|new)\b/.test(words));
  return Number(field.startsWith("yours.") && sellerWords.test(words));
}

function meaning(words: string): Field | undefined {
  if (/\btracking\b/.test(words)) return "tracking";
  if (/\bdate\b/.test(words)) return /\b(ship|shipped|shipping|shipment)\b/.test(words) ? "shipped" : "noticed";
  if (/\bservice\b/.test(words)) return "service";
  if (/^(?:(?:transaction|adjustment) )?type$/.test(words)) return "type";
  if (
    /\b(adjustment|adj|charge)\b/.test(words) &&
    /\b(id|number|code|reason|status|description|note|notes|comment|tax|category)\b/.test(words)
  )
    return;
  if (/\bcurrency\b/.test(words)) return "currency";
  const owner = sellerWords.test(words) ? "yours" : carrierWords.test(words) ? "theirs" : null;
  // A plain "Weight" next to a "Billed weight" is the seller's own.
  const measure = measures.find(([, pattern]) => pattern.test(words))?.[0];
  if (measure === "weight" && owner !== "theirs" && /\b(dim|dimensional|billable)\b/.test(words)) return;
  if (measure) return `${owner ?? "yours"}.${measure}`;
  if (adjustmentWords.test(words) || /^(price )?difference$/.test(words)) return "cents";
  if (extraWords.test(words) && /\b(amount|charge|cost|fee|postage)\b/.test(words)) return "cents";
  // "Shipping charge" and "New charge" are whole prices. Only the extra part belongs in a letter.
  if (
    /\b(amount|charge)\b/.test(words) &&
    !/\b(original|old|label|shipping|postage|new|adjusted|corrected|billed|total|paid)\b/.test(words)
  )
    return "cents";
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

type LengthUnit = "in" | "cm" | "mm" | "m" | "ft";

function lengthUnit(word: string): LengthUnit | null {
  if (/^(in|inch|inches|")$/.test(word)) return "in";
  if (/^(ft|foot|feet|')$/.test(word)) return "ft";
  if (/^(mm|millimet(?:er|re)s?)$/.test(word)) return "mm";
  if (/^(cm|centimet(?:er|re)s?)$/.test(word)) return "cm";
  if (/^(m|met(?:er|re)s?)$/.test(word)) return "m";
  return null;
}

function headerLengthUnit(words: string) {
  const units = words
    .split(" ")
    .filter(
      (word) =>
        !sellerWords.test(word) &&
        !carrierWords.test(word) &&
        !measures.some(([, pattern]) => pattern.test(word)) &&
        !/^(package|parcel|box|label|l|w|h|x|lxwxh)$/.test(word),
    );
  if (!units.length) return "in";
  if (units.length === 2 && units[0] === "in") return lengthUnit(units[1]!);
  return units.length === 1 ? lengthUnit(units[0]!) : null;
}

interface Column {
  index: number;
  header: string;
  clarity: number;
  weightUnit: Parameters<typeof toOunces>[1] | undefined;
  lengthUnit: LengthUnit | null;
}
type Layout = Partial<Record<Field, Column>>;

interface Candidate extends Column {
  field: Field;
  /** The name without its unit. Pounds and ounces of one weight share it. */
  stem: string;
}

function readHeader(header: string, index: number): Candidate | null {
  const words = header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const field = meaning(words);
  if (!field) return null;
  const units = new Set(
    words
      .split(" ")
      .map((word) => weightUnits.get(word))
      .filter((unit) => unit !== undefined),
  );
  return {
    field,
    index,
    header,
    stem: words
      .split(" ")
      .filter((word) => word !== "in" && !weightUnits.has(word))
      .join(" "),
    clarity: clarity(field, words),
    weightUnit: units.size === 1 ? units.values().next().value : undefined,
    lengthUnit: headerLengthUnit(words),
  };
}

function layoutFor(headers: string[]) {
  const layout: Layout = {};
  const candidates = headers.map(readHeader);
  for (const candidate of candidates) {
    if (!candidate) continue;
    const taken = layout[candidate.field];
    if (!taken || candidate.clarity > taken.clarity) layout[candidate.field] = candidate;
  }
  // Pounds and ounces often sit in two columns. Dropping the second would lose up to 15 oz.
  for (const owner of ["yours", "theirs"] as const) {
    const first = candidates.find((c) => c && c === layout[`${owner}.weight`]);
    if (first?.weightUnit !== "lb" && first?.weightUnit !== "oz") continue;
    const other = first.weightUnit === "lb" ? "oz" : "lb";
    const second = candidates.find((c) => c?.field === first.field && c.stem === first.stem && c.weightUnit === other);
    if (!second) continue;
    layout[`${owner}.weight`] = other === "oz" ? first : second;
    layout[`${owner}.ounces`] = other === "oz" ? second : first;
  }
  const used = new Set(Object.values(layout).map((column) => column.index));
  return { layout, ignored: headers.filter((_, index) => !used.has(index)) };
}

function findHeader(text: string) {
  let best: { separator: string; header: RecordLine; layout: Layout; ignored: string[] } | undefined;
  let score = -1;
  for (const separator of ["\t", ",", ";"]) {
    const lines = records(text, separator);
    // The export may have a report title and dates before the column names.
    for (let i = 0; i < 6; i++) {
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
  if (!unit) return null;
  const oz = toOunces(Number(match[1]), unit);
  if (unit === "oz" || unit === "lb") return positive(oz);
  // 1361 g is 3 lb written in whole grams. Billing steps are whole ounces, so undo that rounding.
  const lastDigit = 10 ** -(match[1]!.split(".")[1]?.length ?? 0);
  const whole = Math.round(oz);
  return positive(Math.abs(oz - whole) <= Math.min(0.25, toOunces(lastDigit / 2, unit)) ? whole : oz);
}

function readWeight(cells: string[], layout: Layout, owner: Owner) {
  const column = layout[`${owner}.weight`];
  const extra = layout[`${owner}.ounces`];
  const value = (column && cells[column.index]) ?? "";
  if (!extra) return { given: value !== "", oz: weight(value, column) };
  const ounces = cells[extra.index] ?? "";
  const given = value !== "" || ounces !== "";
  const poundsOz = !value || /^0+(?:\.0+)?\s*(?:lbs?|pounds?)?$/i.test(value) ? 0 : weight(value, column);
  const extraOz = !ounces || /^0+(?:\.0+)?\s*(?:oz|ounces?)?$/i.test(ounces) ? 0 : weight(ounces, extra);
  if (poundsOz === null || extraOz === null) return { given, oz: null };
  if (extraOz >= ouncesPerPound && extraOz !== poundsOz) return { given, oz: null, conflict: true };
  if (extraOz >= ouncesPerPound) return { given, oz: extraOz };
  return { given, oz: positive(poundsOz + extraOz) };
}

function length(value: string, unit: LengthUnit | null) {
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*([a-z]+|"|')?$/i.exec(value);
  if (!match || !unit) return null;
  const from = match[2] ? lengthUnit(match[2].toLowerCase()) : unit;
  if (!from) return null;
  const n = Number(match[1]);
  if (from === "in") return positive(n);
  const inches = from === "ft" ? n * 12 : toInches(from === "mm" ? n / 10 : from === "m" ? n * 100 : n, "cm");
  return positive(Number(inches.toFixed(3)));
}

function dimensions(cells: string[], layout: Layout, owner: Owner): Sides | null {
  const combined = layout[`${owner}.dimensions`];
  const value = combined && cells[combined.index];
  let sides: (number | null | undefined)[];
  if (combined && value) {
    const parts = value.split(/[x×]/i, 4);
    if (parts.length !== 3 || !combined.lengthUnit) return null;
    const suffixes = parts.map((part) => /([a-z]+|"|')$/i.exec(part.trim())?.[1]?.toLowerCase());
    const explicit = new Set(suffixes.filter((u) => u !== undefined).map(lengthUnit));
    if (explicit.size > 1 && suffixes.includes(undefined)) return null;
    const unit = explicit.size === 1 ? [...explicit][0]! : combined.lengthUnit;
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
  const parentheses = value.startsWith("(") && value.endsWith(")");
  const amount = parentheses ? value.slice(1, -1).trim() : value;
  const number = amount.replace(/^([+-]?)(?:USD|\$)\s*|\s*USD$/i, "$1");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(number)) return null;
  const cents = Math.round(Number(number.replaceAll(",", "")) * 100);
  if (!Number.isSafeInteger(cents)) return null;
  return parentheses ? -Math.abs(cents) : cents;
}

const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

function date(value: string) {
  const iso =
    /^(\d{4}-\d{2}-\d{2})(?:[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(value);
  let stamp = iso?.[1];
  if (!stamp) {
    const numeric = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(value);
    const named = /^(?:([a-z]+) (\d{1,2})|(\d{1,2}) ([a-z]+)),? (\d{4})$/i.exec(value);
    let month: number;
    let day: number;
    let year: string;
    if (numeric) {
      const first = Number(numeric[1]);
      const second = Number(numeric[2]);
      [month, day] = first > 12 ? [second, first] : [first, second];
      year = numeric[3]!.length === 2 ? `20${numeric[3]}` : numeric[3]!;
    } else if (named) {
      const name = (named[1] ?? named[4])!.toLowerCase();
      month = months.findIndex((m) => m === name || m.slice(0, 3) === name) + 1;
      day = Number(named[2] ?? named[3]);
      year = named[5]!;
    } else return null;
    stamp = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const parsed = new Date(stamp);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(stamp) ? stamp : null;
}

function carrierName(value: string): Carrier | null {
  if (/\b(usps|united states postal service|us postal service)\b/i.test(value)) return "usps";
  if (/\b(ups|united parcel service)\b/i.test(value)) return "ups";
  if (/\b(fed ?ex|federal express)\b/i.test(value)) return "fedex";
  return null;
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

  if (cells.some((cell) => /^(grand |sub ?)?totals?:?$/i.test(cell))) return "This looks like a total, not a parcel.";
  const amount = get("cents");
  const paid = money(amount);
  const cents = paid && paid * sign;
  if ((cents !== null && cents < 0) || /\b(refund|credit)\b/i.test(`${get("type")} ${amount}`)) {
    return "This one is a refund.";
  }
  if (amount && paid === null) return "Enter the adjustment amount in US dollars.";
  const currency = get("currency");
  const amountHeader = layout.cents?.header.replace(/\b(usd|adj|fee|net|tax|ups|new)\b|\$/gi, "") ?? "";
  if (amount && ((currency && !/^(usd|\$)$/i.test(currency)) || /\p{Sc}|\b[a-z]{3}\b/iu.test(amountHeader)))
    return "Only US dollar amounts are supported.";
  const { oz, conflict } = readWeight(cells, layout, "yours");
  if (conflict) return "Your pound and ounce totals disagree.";
  if (oz === null) return "Enter your weight with a unit such as oz or lb.";
  const sides = dimensions(cells, layout, "yours");
  if (!sides) return "Enter your box dimensions as length, width and height.";
  const { given, oz: measured, conflict: measuredConflict } = readWeight(cells, layout, "theirs");
  if (measuredConflict) return "The carrier's pound and ounce totals disagree.";
  if (given && measured === null) {
    return "Enter the carrier's weight with a unit such as oz or lb.";
  }
  const measuredSides = dimensions(cells, layout, "theirs");
  const hasSize = get("theirs.dimensions") || get("theirs.length") || get("theirs.width") || get("theirs.height");
  if (hasSize && !measuredSides) return "Enter the carrier's dimensions as length, width and height.";
  if (measured === null && !measuredSides) return "Enter the carrier's weight or all three dimensions.";

  const tracking = get("tracking") || null;
  const stated = carrierName(get("carrier"));
  const serviceName = get("service");
  if ((get("carrier") && !stated) || /\b(dhl|ontrac|lasership|canada post)\b/i.test(serviceName))
    return "Only USPS, UPS and FedEx are supported.";
  const carrier =
    stated ?? carrierName(serviceName) ?? (tracking?.toUpperCase().startsWith("1Z") ? "ups" : context.carrier);
  if (carrier === "usps" && /\bpriority mail express\b/i.test(serviceName))
    return "Priority Mail Express is outside the USPS services covered here.";
  return {
    line,
    tracking,
    charge: {
      ...context,
      carrier,
      service: carrier === "usps" ? service(serviceName) : null,
      yours: { oz, sides, shape: "box" },
      theirs: { oz: measured, sides: measuredSides },
      cents,
      shipped: date(get("shipped")),
      noticed: date(get("noticed")),
      evidence: [],
    },
  };
}

export function readTable(text: string, context: TableContext, limit = Infinity): Table {
  const rows: Row[] = [];
  const refused: Refused[] = [];
  const input = text.replace(/^\uFEFF/, "");
  const match = findHeader(input);
  if (!match) return { rows, refused, columns: {}, ignored: [], unread: 0 };
  const { separator, header, layout, ignored } = match;
  const badUnit = Object.entries(layout).find(
    ([field, column]) => /\.(dimensions|length|width|height)$/.test(field) && column.lengthUnit === null,
  )?.[1];
  const columns = Object.fromEntries(Object.entries(layout).map(([field, column]) => [field, column.header]));
  const body: RecordLine[] = [];
  let unread = 0;
  for (const record of records(input, separator)) {
    if (record.line <= header.line) continue;
    if (body.length < limit) body.push(record);
    else unread++;
  }
  const amounts = layout.cents;
  const sign = chargeSign(amounts ? body.map(({ cells }) => money(cells[amounts.index] ?? "")) : []);
  for (const record of body) {
    const result = record.unclosed
      ? "A quoted field has no closing quote."
      : record.cells.length > header.cells.length
        ? "There are more fields than column names."
        : badUnit
          ? `Unknown unit in "${badUnit.header}". Use in, cm, mm, ft or m.`
          : readRow(record, layout, sign, context);
    if (typeof result === "string")
      refused.push({ line: record.line, text: record.text.slice(0, 120), reason: result });
    else rows.push(result);
  }
  return { rows, refused, columns, ignored, unread };
}
