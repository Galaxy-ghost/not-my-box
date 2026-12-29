import data from "./rules.json" with { type: "json" };
import type { Charge } from "./types.ts";

interface Entry {
  value: unknown;
  unit: string;
  source: string | null;
  quote: string | null;
  effective_from: string | null;
  effective_to: string | null;
}

type Paths<T> = {
  [K in keyof T & string]: T[K] extends Entry | Entry[]
    ? K
    : T[K] extends (infer Row)[]
      ? `${K}.${number}.${Paths<Row>}`
      : T[K] extends object
        ? `${K}.${Paths<T[K]>}`
        : never;
}[keyof T & string];

type Value<T, Path extends string> = T extends unknown[]
  ? Path extends `${number}.${infer Rest}`
    ? Value<T[number], Rest>
    : never
  : Path extends `${infer Key extends keyof T & string}.${infer Rest}`
    ? Value<T[Key], Rest>
    : Path extends keyof T
      ? T[Path] extends Entry
        ? T[Path]["value"]
        : T[Path] extends Entry[]
          ? T[Path][number]["value"]
          : never
      : never;

export type RulePath = Paths<typeof data>;
export type RuleValue<P extends RulePath> = Value<typeof data, P>;

export function ruleDate(charge: Charge) {
  return charge.shipped ?? charge.noticed ?? charge.today;
}

function isEntry(item: unknown): item is Entry {
  return typeof item === "object" && item !== null && "value" in item && "effective_from" in item;
}

export function ruleAt(path: string, date: string | null): Entry | null {
  // Both the divisor and rounding method conflict in the commercial Priority Mail sources.
  if (
    path === "usps.priority_mail_commercial.dimensional_weight.divisor_nonrectangular" ||
    path === "usps.priority_mail_commercial.dimensional_weight.dimension_rounding_nonrectangular"
  )
    return null;

  let node: unknown = data;
  for (const key of path.split(".")) {
    if (!node || typeof node !== "object" || !Object.hasOwn(node, key)) return null;
    node = Reflect.get(node, key);
  }
  const periods: unknown[] = Array.isArray(node) ? node : [node];
  for (const row of periods) {
    if (!isEntry(row) || row.value === null) continue;
    if (row.effective_from && (!date || date < row.effective_from)) continue;
    if (row.effective_to && (!date || date > row.effective_to)) continue;
    return row;
  }
  return null;
}

export function lookup<P extends RulePath>(path: P, date: string | null): RuleValue<P> | null {
  return (ruleAt(path, date)?.value ?? null) as RuleValue<P> | null;
}

export function ruleSet(charge: Charge) {
  if (charge.carrier !== "usps") return charge.carrier;
  return charge.service === "priority" ? "usps.priority_mail_commercial" : "usps.ground_advantage_commercial";
}

// A trace belongs to one calculation. Only its consumers inherit its skipped rules.
export function trace(charge: Charge) {
  const rules: RulePath[] = [];
  const missing: RulePath[] = [];
  function read<P extends RulePath>(path: P) {
    const value = lookup(path, ruleDate(charge));
    (value === null ? missing : rules).push(path);
    return value;
  }
  return { read, rules, missing };
}

function feePaths(node: unknown, path: string): RulePath[] {
  const row = Array.isArray(node) ? node[0] : node;
  if (isEntry(row)) {
    // Exclude zone tables and placeholders for entire future price lists.
    if (path.includes(".nonstandard_and_noncompliance_amounts_from_")) return [];
    return row.unit.startsWith("USD") && (row.value === null || typeof row.value === "number")
      ? [path as RulePath]
      : [];
  }
  if (!row || typeof row !== "object") return [];
  return Object.entries(row).flatMap(([key, value]) => feePaths(value, `${path}.${key}`));
}

export function feeKey(path: RulePath) {
  return path.split(/\.flat_fees\.|\.limits\./).at(-1)!;
}

export const fees = {
  fedex: feePaths(data.fedex, "fedex"),
  ups: feePaths(data.ups, "ups"),
  "usps.ground_advantage_commercial": feePaths(
    data.usps.ground_advantage_commercial,
    "usps.ground_advantage_commercial",
  ),
  "usps.priority_mail_commercial": feePaths(data.usps.priority_mail_commercial, "usps.priority_mail_commercial"),
};
