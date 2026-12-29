import { materials } from "./materials.ts";
import { feeKey, fees, type RulePath, ruleSet, trace } from "./rules.ts";
import type { Charge, Finding, FindingId, LimitKind, RateCondition, Sides, Skipped, SlipKind } from "./types.ts";
import { cmPerInch, gramsPerOunce, ouncesPerPound as lb } from "./units.ts";

export function sorted(sides: Sides): Sides {
  return sides.toSorted((a, b) => b - a) as [number, number, number];
}

function rounded([a, b, c]: Sides): Sides {
  return [Math.ceil(a), Math.ceil(b), Math.ceil(c)];
}

export function volume([a, b, c]: Sides) {
  return a * b * c;
}

function outerCm3(sides: Sides) {
  return volume(sides) * cmPerInch ** 3;
}

function lengthPlusGirth([a, b, c]: Sides) {
  return a + 2 * (b + c);
}

type Read = ReturnType<typeof trace>["read"];

function fairReading({ yours, theirs }: Charge) {
  const box = rounded(yours.sides);
  return theirs.sides?.every((x, i) => x >= box[i]! && x <= box[i]! + 1) ?? false;
}

function fairSides(charge: Charge): Sides {
  const [a, b, c] = rounded(charge.yours.sides);
  if (!charge.theirs.sides) return [a + 1, b + 1, c + 1];
  return fairReading(charge) ? charge.theirs.sides : [a, b, c];
}

/** A billed step is rounded up. The parcel may have weighed barely more than the step below. */
function leastWeight(billedOz: number) {
  const oz = billedOz === 15.999 ? lb : billedOz;
  const step = oz > lb ? lb : 4;
  return oz % step === 0 ? oz - step : oz;
}

function overLimit(charge: Charge, read: Read): Finding | null {
  const prefix = ruleSet(charge);
  const {
    yours,
    theirs: { oz, sides },
  } = charge;
  const limits: [LimitKind, number, number, RulePath][] = [];
  if (oz !== null) limits.push(["weight", oz, yours.oz, `${prefix}.limits.max_weight`]);
  if (sides && !fairReading(charge)) {
    if (prefix === "ups" || prefix === "fedex")
      limits.push(["length", sides[0], yours.sides[0], `${prefix}.limits.max_length`]);
    limits.push([
      "length-plus-girth",
      lengthPlusGirth(sides),
      lengthPlusGirth(yours.sides),
      `${prefix}.limits.max_length_plus_girth`,
    ]);
  }
  for (const [kind, value, own, path] of limits) {
    const maximum = read(path);
    if (typeof maximum !== "number") continue;
    const limit = kind === "weight" ? maximum * lb : maximum;
    if (value <= limit || own > limit) continue;
    // A dimensional bill can exceed the scale limit without the parcel exceeding it.
    if (
      kind === "weight" &&
      (!sides || fairReading(charge)) &&
      (dimWeight(charge, fairSides(charge), read)?.pounds ?? 0) * lb >= value
    )
      continue;
    return { id: "over-limit", side: "yours", strength: "strong", rules: [path], kind, read: value, limit };
  }
  return null;
}

// Many honest parcels sink in water or honey. Below granite the weight alone says nothing.
const solids = materials.filter((m) => m.gcm3 >= 2.7);
const densest = solids.at(-1)!;

function density(charge: Charge, gcm3: number | null): Finding | null {
  if (gcm3 === null) return null;
  const leastGcm3 = (leastWeight(charge.theirs.oz!) * gramsPerOunce) / outerCm3(charge.yours.sides);
  // The heaviest one the reading still beats, so "heavier than solid steel" is always true.
  const material = solids.findLast((m) => m.gcm3 < leastGcm3);
  if (!material) return null;
  const strength = material === densest ? "proof" : charge.yours.shape === "mailer" ? "hint" : "strong";
  const blockOz = (material.gcm3 * outerCm3(charge.yours.sides)) / gramsPerOunce;
  if (blockOz < 1 || blockOz <= charge.yours.oz) return null;
  return { id: "density", side: "yours", strength, rules: [], gcm3, material, blockOz };
}

function cannotContain({ yours, theirs }: Charge): Finding | null {
  if (!theirs.sides) return null;
  const diagonal = Math.hypot(...theirs.sides);
  const base = {
    id: "cannot-contain",
    side: "yours",
    strength: yours.shape === "box" ? "strong" : "hint",
    rules: [],
  } as const;
  if (diagonal + 1 < yours.sides[0]) return { ...base, by: "diagonal", yours: yours.sides[0], theirs: diagonal };
  const a = volume(yours.sides);
  const b = volume(theirs.sides);
  return b < 0.85 * a ? { ...base, by: "volume", yours: a, theirs: b } : null;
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
  if (toOz === null) return null;
  // Ground Advantage labels can display the 15.999 oz step as one pound.
  if (toOz !== charge.theirs.oz && !(toOz === 15.999 && charge.theirs.oz === lb)) return null;
  return { id: "rounding", side: "theirs", strength: "proof", rules: [], fromOz: charge.yours.oz, toOz };
}

function dimWeight(charge: Charge, sides: Sides, read: Read) {
  const set = ruleSet(charge);
  let cubicInches = volume(rounded(sides));
  let divisor: number | null;
  let cap = Infinity;
  let condition: RateCondition = null;
  if (set === "ups" || set === "fedex") {
    const rounding = read(`${set}.dimensional_weight.dimension_rounding`);
    const pirateShip = set === "ups" && charge.source === "pirateship";
    if (rounding === null) return null;
    if (set === "fedex") {
      const threshold = read("fedex.dimensional_weight.threshold");
      if (threshold === null || cubicInches <= threshold) return null;
    } else if (pirateShip) {
      const threshold = read("ups.dimensional_weight.threshold_ground_and_3_day_pirate_ship");
      if (threshold === null || cubicInches <= threshold) condition = "air";
    } else condition = "daily";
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
  return { condition, cubicInches, divisor, pounds: Math.min(cap, Math.ceil(cubicInches / divisor)) };
}

function dimensional(charge: Charge, read: Read): Finding | null {
  const dim = dimWeight(charge, charge.yours.sides, read);
  if (!dim || dim.pounds * lb !== charge.theirs.oz) return null;
  return { id: "dimensional", side: "theirs", strength: dim.condition ? "strong" : "proof", rules: [], ...dim };
}

function sizeIsWeight(charge: Charge, read: Read): Finding | null {
  const { oz, sides } = charge.theirs;
  if (!sides || oz === null || oz <= charge.yours.oz) return null;
  const dim = dimWeight(charge, sides, read);
  if (!dim || dim.pounds * lb !== oz) return null;
  return { id: "size-is-weight", side: "note", strength: "strong", rules: [], ...dim };
}

interface Minimum {
  kind: "handling" | "large" | "unauthorized";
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
      kind: "large",
      pounds: `${large}.minimum_billable_weight`,
      thresholds: [
        [sides[0], `${large}.length_over`],
        [girth, `${large}.length_plus_girth_over`],
        [charge.yours.oz / lb, `${large}.weight_over`],
        [cubic, `${large}.cubic_inches_over`],
      ],
    },
    {
      kind: "handling",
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
      kind: "unauthorized",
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
  return {
    ...base,
    side: fairReading(charge) ? "theirs" : "note",
    strength: "strong",
    trigger: sides ? "theirs" : "unknown",
  };
}

function billFor(charge: Charge, sides: Sides, dimPounds: number, read: Read) {
  let oz = Math.max(roundedWeight(charge, read) ?? charge.yours.oz, dimPounds * lb);
  for (const tier of minimums(charge, sides)) {
    if (!triggered(tier, read)) continue;
    const minimum = read(tier.pounds);
    if (typeof minimum !== "number") return null;
    oz = Math.max(oz, minimum * lb);
  }
  return oz;
}

function billingCeiling(charge: Charge, read: Read): Finding | null {
  const billedOz = charge.theirs.oz;
  if (billedOz === null || billedOz <= charge.yours.oz) return null;
  const weight = roundedWeight(charge, read);
  if (weight === null || billedOz <= weight) return null;
  const sides = fairSides(charge);
  const dim = dimWeight(charge, sides, read);
  const ceilingOz = billFor(charge, sides, dim?.pounds ?? 0, read);
  if (ceilingOz === null) return null;
  if (billedOz === ceilingOz && !charge.theirs.sides)
    return {
      id: "possible-size",
      side: "note",
      strength: "strong",
      rules: [],
      sides,
      pounds: billedOz / lb,
      condition: dim?.pounds === billedOz / lb ? dim.condition : null,
    };
  if (billedOz <= ceilingOz) return null;
  const times = leastWeight(billedOz) / charge.yours.oz;
  const above = billedOz - ceilingOz;
  const strength = (above >= lb && times >= 1.5) || (above >= lb / 2 && times >= 4) ? "strong" : "hint";
  return { id: "no-route", side: "yours", strength, rules: [], billedOz, ceilingOz };
}

/** A fair size that leaves every charge the same cannot be the reason for an extra charge. */
function sizeChangesBill(charge: Charge, read: Read) {
  const charges = (sides: Sides) => {
    const parcel: Charge = { ...charge, yours: { ...charge.yours, sides }, theirs: { oz: null, sides: null } };
    const dim = dimWeight(parcel, sides, read);
    const bill = billFor(parcel, sides, dim && dim.condition !== "air" ? dim.pounds : 0, read);
    return [bill, ...fees[ruleSet(charge)].filter((path) => feeApplies(parcel, feeKey(path), read))].join();
  };
  return charges(charge.yours.sides) !== charges(charge.theirs.sides!);
}

function outerSize(charge: Charge, read: Read): Finding | null {
  const { yours, theirs } = charge;
  const sides = theirs.sides;
  if (!sides || !fairReading(charge)) return null;
  if (sides.every((side, i) => side === yours.sides[i])) return null;
  const box = rounded(yours.sides);
  const strength = sides.every((side, i) => side === box[i]) ? "proof" : "strong";
  const changesBill = sizeChangesBill(charge, read);
  return { id: "outer-size", side: "theirs", strength, rules: [], rounded: box, read: sides, changesBill };
}

function feeApplies(charge: Charge, fee: string, read: Read) {
  const { yours, theirs } = charge;
  const sizes = theirs.sides ? [yours.sides, theirs.sides] : [yours.sides];
  const weight = Math.max(yours.oz, theirs.oz ?? 0) / lb;
  const set = ruleSet(charge);
  if (set !== "ups" && set !== "fedex") {
    switch (fee) {
      case "nonstandard_length_over_22_to_30_in":
        return sizes.some(([length]) => length > 22 && length <= 30);
      case "nonstandard_length_over_30_in":
        return sizes.some(([length]) => length > 30);
      case "nonstandard_volume_over_2_cu_ft": {
        if (!read(`${set}.flat_fees.nonstandard_volume_dimension_rounding`)) return false;
        const factor = yours.shape === "tube" ? read(`${set}.dimensional_weight.nonrectangular_factor`) : 1;
        return (
          factor !== null && sizes.some(([a, b, c]) => Math.round(a) * Math.round(b) * Math.round(c) * factor > 3456)
        );
      }
      case "nonstandard_characteristics":
        return yours.shape === "tube";
      case "dimension_noncompliance":
        return (
          !!read(`${set}.flat_fees.dimension_noncompliance_trigger`) &&
          sizes.some((sides) => sides[0] > 22 || volume(sides) > 1728)
        );
      case "overweight_or_oversize_item_fee":
        return weight > 70 || sizes.some((sides) => lengthPlusGirth(sides) > 130);
      default:
        return fee === "hazmat_noncompliance";
    }
  }
  const tiers = sizes.flatMap((sides) => minimums(charge, sides));
  const exceeds = (path: RulePath, value: number) => {
    const limit = read(path);
    return typeof limit === "number" && value > limit;
  };
  if (fee.includes("unauthorized") || fee.includes("over_maximum_limits"))
    return (
      exceeds(`${set}.limits.max_weight`, weight) ||
      sizes.some(
        (s) =>
          exceeds(`${set}.limits.max_length`, s[0]) ||
          exceeds(`${set}.limits.max_length_plus_girth`, lengthPlusGirth(s)),
      )
    );
  if (fee.includes("large_package") || fee.includes("oversize")) {
    const path = set === "ups" ? "ups.flat_fees.large_package.weight_over" : "fedex.flat_fees.oversize.weight_over";
    return exceeds(path, weight) || tiers.some((t) => t.kind === "large" && triggered(t, read));
  }
  if (!fee.includes("additional_handling")) return false;
  const handling = `${set}.flat_fees.additional_handling` as const;
  const bySize = () => tiers.some((t) => t.kind === "handling" && triggered(t, read));
  const byWeight = () => exceeds(`${handling}.weight_over`, weight);
  const byPackaging = () => {
    if (yours.shape === "tube") return !!read(`${handling}.packaging`);
    if (yours.shape !== "mailer") return false;
    const soft = read(`${handling}.soft_pack_over`);
    return soft && sizes.some((s) => s.some((x, i) => x > soft[i]!));
  };
  if (fee.includes("amount_dimension")) return bySize();
  if (fee.includes("amount_weight")) return byWeight();
  if (fee.includes("amount_packaging")) return byPackaging();
  return bySize() || byWeight() || byPackaging();
}

function flatFee(charge: Charge, read: Read): Finding | null {
  const cents = charge.cents;
  if (cents === null) return null;
  const matches = fees[ruleSet(charge)].filter((path) => {
    const amount = read(path);
    return typeof amount === "number" && Math.round(amount * 100) === cents;
  });
  const eligible = matches.filter((path) => feeApplies(charge, feeKey(path), read));
  if (eligible.length !== 1) return null;
  const path = eligible[0]!;
  return {
    id: "flat-fee",
    side: "note",
    strength: "strong",
    rules: [path],
    fee: feeKey(path),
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
  if (oz !== null && oz >= charge.yours.oz) {
    const minimum = check("minimum-weight", minimumWeight);
    const dim = check("dimensional", dimensional);
    const fromSize = check("size-is-weight", sizeIsWeight);
    const step = check("rounding", rounding);
    if (!dim && !fromSize && !step && minimum?.side !== "theirs") {
      const ceiling = check("no-route", billingCeiling);
      // A missing rule may hold a minimum that has nothing to do with the scale.
      const unknown = notChecked.some((skipped) => skipped.check === "no-route");
      // A hidden size can explain a billed weight below the ceiling. It need not be a scale reading.
      if (!minimum && !unknown && (charge.theirs.sides || ceiling?.id === "no-route"))
        check("density", (c) => density(c, gcm3));
    }
  }
  check("outer-size", outerSize);
  check("flat-fee", flatFee);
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
