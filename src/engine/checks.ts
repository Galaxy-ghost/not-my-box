import { fees, type RulePath, ruleSet, trace } from "./rules.ts";
import type { Charge, Finding, FindingId, LimitKind, Material, Sides, Skipped, SlipKind } from "./types.ts";
import { cmPerInch, gramsPerOunce, ouncesPerPound as lb } from "./units.ts";

export function sorted(sides: Sides): Sides {
  return sides.toSorted((a, b) => b - a) as [number, number, number];
}

function rounded([a, b, c]: Sides): Sides {
  return [Math.ceil(a), Math.ceil(b), Math.ceil(c)];
}

function volume([a, b, c]: Sides) {
  return a * b * c;
}

function outerCm3(sides: Sides) {
  return volume(sides) * cmPerInch ** 3;
}

function lengthPlusGirth([a, b, c]: Sides) {
  return a + 2 * (b + c);
}

type Read = ReturnType<typeof trace>["read"];

function overLimit(charge: Charge, read: Read): Finding | null {
  const prefix = ruleSet(charge);
  const { oz, sides } = charge.theirs;
  const limits: [LimitKind, number | null, RulePath][] = [
    ["weight", oz, `${prefix}.limits.max_weight`],
    ["length", sides?.[0] ?? null, `${prefix}.limits.max_length`],
    ["length-plus-girth", sides && lengthPlusGirth(sides), `${prefix}.limits.max_length_plus_girth`],
  ];
  for (const [kind, value, path] of limits) {
    if (value === null) continue;
    const maximum = read(path);
    if (typeof maximum !== "number") continue;
    const limit = kind === "weight" ? maximum * lb : maximum;
    if (value > limit)
      return { id: "over-limit", side: "yours", strength: "proof", rules: [path], kind, read: value, limit };
  }
  return null;
}

// Handbook densities, g/cm3. Lightest first.
const materials: readonly Material[] = [
  { name: "aluminium", gcm3: 2.7 },
  { name: "titanium", gcm3: 4.51 },
  { name: "steel", gcm3: 7.85 },
  { name: "copper", gcm3: 8.96 },
  { name: "silver", gcm3: 10.49 },
  { name: "lead", gcm3: 11.34 },
  { name: "gold", gcm3: 19.3 },
  { name: "osmium", gcm3: 22.59 },
];
const densest = materials.at(-1)!;

function density(charge: Charge, gcm3: number | null): Finding | null {
  if (gcm3 === null) return null;
  // The heaviest one the reading still beats, so "heavier than solid steel" is always true.
  const material = materials.findLast((m) => m.gcm3 < gcm3);
  if (!material) return null;
  const strength = material === densest ? "proof" : charge.yours.shape === "mailer" ? "hint" : "strong";
  const blockOz = (material.gcm3 * outerCm3(charge.yours.sides)) / gramsPerOunce;
  return { id: "density", side: "yours", strength, rules: [], gcm3, material, blockOz };
}

function cannotContain({ yours, theirs }: Charge): Finding | null {
  if (!theirs.sides) return null;
  const diagonal = Math.hypot(...theirs.sides);
  const base = { id: "cannot-contain", side: "yours", strength: "proof", rules: [] } as const;
  if (diagonal < yours.sides[0]) return { ...base, by: "diagonal", yours: yours.sides[0], theirs: diagonal };
  const a = volume(yours.sides);
  const b = volume(theirs.sides);
  return b < a ? { ...base, by: "volume", yours: a, theirs: b } : null;
}

function roundedWeight(charge: Charge, read: Read) {
  const oz = charge.yours.oz;
  const set = ruleSet(charge);
  if (set === "usps.ground_advantage_commercial" && oz < lb) {
    const steps = read(`${set}.weight_steps.under_1_lb`);
    return steps?.find((step) => step >= oz) ?? null;
  }
  const path: RulePath =
    set === "usps.ground_advantage_commercial"
      ? `${set}.weight_steps.from_1_lb`
      : set === "usps.priority_mail_commercial"
        ? `${set}.weight_steps.per_pound`
        : `${set}.weight_steps.rounding`;
  return read(path) === null ? null : Math.ceil(oz / lb) * lb;
}

function rounding(charge: Charge, read: Read): Finding | null {
  const toOz = roundedWeight(charge, read);
  if (toOz === null || toOz !== charge.theirs.oz) return null;
  return { id: "rounding", side: "theirs", strength: "proof", rules: [], fromOz: charge.yours.oz, toOz };
}

function dimWeight(charge: Charge, sides: Sides, read: Read) {
  const set = ruleSet(charge);
  let cubicInches = volume(rounded(sides));
  let divisor: number | null;
  let cap = Infinity;
  if (set === "ups" || set === "fedex") {
    const rounding = read(`${set}.dimensional_weight.dimension_rounding`);
    const pirateShip = set === "ups" && charge.source === "pirateship";
    const threshold = pirateShip
      ? read("ups.dimensional_weight.threshold_ground_and_3_day_pirate_ship")
      : set === "ups"
        ? 0
        : read("fedex.dimensional_weight.threshold");
    if (rounding === null || threshold === null || cubicInches <= threshold) return null;
    divisor = read(
      pirateShip
        ? "ups.dimensional_weight.divisor_pirate_ship_domestic"
        : set === "ups"
          ? "ups.dimensional_weight.divisor_direct_daily_rates"
          : "fedex.dimensional_weight.divisor",
    );
  } else {
    const shape = charge.yours.shape === "tube" ? "nonrectangular" : "rectangular";
    const rounding = read(`${set}.dimensional_weight.dimension_rounding_${shape}`);
    divisor = read(`${set}.dimensional_weight.divisor_${shape}`);
    if (rounding === null || divisor === null) return null;
    if (shape === "nonrectangular") {
      const factor = read(`${set}.dimensional_weight.nonrectangular_factor`);
      if (factor === null) return null;
      cubicInches *= factor;
    }
    const threshold = read(`${set}.dimensional_weight.threshold`);
    const maximum = read(`${set}.dimensional_weight.cap`);
    if (threshold === null || maximum === null || cubicInches <= threshold) return null;
    cap = maximum;
  }
  if (divisor === null || read(`${set}.dimensional_weight.weight_rounding`) === null) return null;
  return { cubicInches, divisor, pounds: Math.min(cap, Math.ceil(cubicInches / divisor)) };
}

function dimensional(charge: Charge, read: Read): Finding | null {
  const dim = dimWeight(charge, charge.yours.sides, read);
  if (!dim || dim.pounds * lb !== charge.theirs.oz) return null;
  return { id: "dimensional", side: "theirs", strength: "proof", rules: [], ...dim };
}

function sizeIsWeight(charge: Charge, read: Read): Finding | null {
  const { oz, sides } = charge.theirs;
  if (!sides || oz === null || oz <= charge.yours.oz) return null;
  const dim = dimWeight(charge, sides, read);
  if (!dim || dim.pounds * lb !== oz) return null;
  return { id: "size-is-weight", side: "note", strength: "strong", rules: [], ...dim };
}

interface Minimum {
  pounds: RulePath;
  thresholds: [number, RulePath][];
}

function minimums(charge: Charge, raw: Sides): Minimum[] {
  const { carrier } = charge;
  if (carrier === "usps") return [];
  const sides = rounded(raw);
  const large = carrier === "ups" ? "ups.flat_fees.large_package" : "fedex.flat_fees.oversize";
  const handling = `${carrier}.flat_fees.additional_handling` as const;
  const girth = lengthPlusGirth(sides);
  const cubic = volume(sides);
  const tiers: Minimum[] = [
    {
      pounds: `${large}.minimum_billable_weight`,
      thresholds: [
        [sides[0], `${large}.length_over`],
        [girth, `${large}.length_plus_girth_over`],
        [charge.yours.oz / lb, `${large}.weight_over`],
        [cubic, `${large}.cubic_inches_over`],
      ],
    },
    {
      pounds:
        carrier === "ups"
          ? "ups.flat_fees.additional_handling.minimum_billable_weight"
          : "fedex.flat_fees.additional_handling.minimum_billable_weight_dimension",
      thresholds: [
        [sides[0], `${handling}.longest_side_over`],
        [sides[1], `${handling}.second_side_over`],
        [girth, `${handling}.length_plus_girth_over`],
        [cubic, `${handling}.cubic_inches_over`],
      ],
    },
  ];
  if (carrier === "fedex")
    tiers.unshift({
      pounds: "fedex.limits.unauthorized_minimum_billable_weight",
      thresholds: [
        [sides[0], "fedex.limits.max_length"],
        [girth, "fedex.limits.max_length_plus_girth"],
        [charge.yours.oz / lb, "fedex.limits.max_weight"],
      ],
    });
  return tiers;
}

function triggered(tier: Minimum, read: Read) {
  return tier.thresholds.some(([value, path]) => {
    const limit = read(path);
    return typeof limit === "number" && value > limit;
  });
}

function minimumWeight(charge: Charge, read: Read): Finding | null {
  const { oz, sides } = charge.theirs;
  if (charge.carrier === "usps" || oz === null) return null;
  if (read(`${charge.carrier}.dimensional_weight.dimension_rounding`) === null) return null;
  const pounds = oz / lb;
  const yours = minimums(charge, charge.yours.sides).filter((tier) => read(tier.pounds) === pounds);
  if (!yours.length) return null;
  const base = { id: "minimum-weight", rules: [], pounds } as const;
  if (yours.some((tier) => triggered(tier, read)))
    return { ...base, side: "theirs", strength: "proof", trigger: "yours" };
  if (sides && !minimums(charge, sides).some((tier) => read(tier.pounds) === pounds && triggered(tier, read)))
    return null;
  return { ...base, side: "note", strength: "strong", trigger: sides ? "theirs" : "unknown" };
}

function noRoute(charge: Charge, read: Read): Finding | null {
  const billedOz = charge.theirs.oz;
  if (billedOz === null || billedOz <= charge.yours.oz) return null;
  const weight = roundedWeight(charge, read);
  const dim = dimWeight(charge, charge.yours.sides, read);
  if (weight === null) return null;
  let ceilingOz = Math.max(weight, (dim?.pounds ?? 0) * lb);
  for (const tier of minimums(charge, charge.yours.sides)) {
    if (!triggered(tier, read)) continue;
    const minimum = read(tier.pounds);
    if (typeof minimum !== "number") return null;
    ceilingOz = Math.max(ceilingOz, minimum * lb);
  }
  if (billedOz <= ceilingOz) return null;
  const times = billedOz / charge.yours.oz;
  const above = billedOz - ceilingOz;
  const strength = (above >= lb && times >= 1.5) || (above >= lb / 2 && times >= 4) ? "strong" : "hint";
  return { id: "no-route", side: "yours", strength, rules: [], billedOz, ceilingOz };
}

function outerSize({ yours, theirs }: Charge): Finding | null {
  const read = theirs.sides;
  if (!read) return null;
  const box = rounded(yours.sides);
  const differences = read.map((side, i) => side - box[i]!);
  if (differences.some((delta) => delta < 0 || delta > 1) || differences.every((delta) => delta === 0)) return null;
  return { id: "outer-size", side: "theirs", strength: "strong", rules: [], rounded: box, read };
}

function flatFee(charge: Charge, read: Read): Finding | null {
  const cents = charge.cents;
  if (cents === null) return null;
  const matches = fees[ruleSet(charge)].filter((path) => {
    const amount = read(path);
    return typeof amount === "number" && Math.round(amount * 100) === cents;
  });
  if (matches.length !== 1) return null;
  const path = matches[0]!;
  return {
    id: "flat-fee",
    side: "note",
    strength: "strong",
    rules: [path],
    fee: path.split(/\.flat_fees\.|\.limits\./).at(-1)!,
    cents,
  };
}

// One changed side can move to a different position in sorted order.
function changedSide(yours: Sides, read: Sides) {
  const rest = [...read];
  const unmatched = yours.filter((side) => {
    const index = rest.indexOf(side);
    if (index < 0) return true;
    rest.splice(index, 1);
    return false;
  });
  return unmatched.length === 1 ? { meant: unmatched[0]!, read: rest[0]! } : null;
}

function neighbour({ yours, theirs }: Charge): Finding | null {
  const extraOz = theirs.oz !== null && theirs.oz > yours.oz ? theirs.oz - yours.oz : null;
  let extraSides: Sides | null = null;
  if (theirs.sides) {
    const changed = changedSide(yours.sides, theirs.sides);
    if (!changed || changed.read - changed.meant < 2) return null;
    const other = [...yours.sides];
    other.splice(other.indexOf(changed.meant), 1);
    extraSides = sorted([other[0]!, other[1]!, changed.read - changed.meant]);
  } else if (extraOz === null) return null;
  return { id: "neighbour", side: "note", strength: "hint", rules: [], extraOz, extraSides };
}

function slip({ yours, theirs }: Charge): Finding | null {
  function hint(kind: SlipKind, read: number, meant: number): Finding {
    return { id: "slip", side: "note", strength: "hint", rules: [], kind, read, meant };
  }
  if (theirs.oz !== null) {
    if (theirs.oz === yours.oz * lb) return hint("ounces-as-pounds", theirs.oz, yours.oz);
    if (lostDecimal(theirs.oz, yours.oz)) return hint("lost-decimal", theirs.oz, yours.oz);
  }
  if (!theirs.sides) return null;
  const pair = changedSide(yours.sides, theirs.sides);
  if (!pair) return null;
  const { read, meant } = pair;
  if (Math.abs(read - meant * cmPerInch) < 1e-9 || Math.abs(meant - read * cmPerInch) < 1e-9)
    return hint("centimetres-as-inches", read, meant);
  return lostDecimal(read, meant) ? hint("lost-decimal", read, meant) : null;
}

function lostDecimal(read: number, meant: number) {
  return !Number.isInteger(meant) && Number(meant.toString().replace(".", "")) === read;
}

function checkService(charge: Charge) {
  const findings: Finding[] = [];
  const notChecked: Skipped[] = [];
  function check(id: FindingId, fn: (charge: Charge, read: Read) => Finding | null) {
    const { rules, missing, read } = trace(charge);
    const finding = fn(charge, read);
    for (const path of new Set(missing)) notChecked.push({ check: id, missing: path });
    if (!finding || (id === "no-route" && missing.length)) return null;
    const result = finding.rules.length ? finding : { ...finding, rules: [...new Set(rules)] };
    findings.push(result);
    return result;
  }

  const { oz } = charge.theirs;
  const gcm3 = oz === null ? null : (oz * gramsPerOunce) / outerCm3(charge.yours.sides);
  check("over-limit", overLimit);
  check("cannot-contain", cannotContain);
  if (oz !== null) {
    const minimum = check("minimum-weight", minimumWeight);
    const dim = check("dimensional", dimensional);
    const fromSize = check("size-is-weight", sizeIsWeight);
    check("rounding", rounding);
    if (!dim && !fromSize) {
      // A minimum billable weight never came from a scale, so it says nothing about density.
      if (!minimum) check("density", (c) => density(c, gcm3));
      check("no-route", noRoute);
    }
  }
  check("outer-size", outerSize);
  check("flat-fee", flatFee);
  check("neighbour", neighbour);
  check("slip", slip);
  return { findings, notChecked, gcm3 };
}

// Without a service, keep only conclusions that hold under both USPS price schedules.
export function checkCharge(charge: Charge) {
  if (charge.carrier !== "usps" || charge.service !== null) return checkService(charge);
  const ground = checkService({ ...charge, service: "ground-advantage" });
  const priority = checkService({ ...charge, service: "priority" });
  const findings: Finding[] = [];
  for (const a of ground.findings) {
    const b = priority.findings.find((f) => f.id === a.id);
    if (!b) continue;
    if (a.id === "flat-fee" && b.id === "flat-fee" && a.fee !== b.fee) continue;
    const conservative = a.id === "no-route" && b.id === "no-route" && b.ceilingOz > a.ceilingOz ? b : a;
    findings.push({ ...conservative, rules: [...a.rules, ...b.rules] });
  }
  return { findings, gcm3: ground.gcm3, notChecked: [...ground.notChecked, ...priority.notChecked] };
}
