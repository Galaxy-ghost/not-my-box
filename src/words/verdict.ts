import { feeName } from "../engine/fees.ts";
import { explanations, part } from "../engine/rule.ts";
import type { Charge, Finding, Ruling, Sides, Verdict } from "../engine/types.ts";
import { formatWeight, ouncesPerPound, roundForPeople } from "../engine/units.ts";

export const carrierNames = { usps: "USPS", ups: "UPS", fedex: "FedEx" } as const;

const headlines: Record<Verdict | "likely", string> = {
  dispute: "Contest it.",
  pay: "Pay it.",
  likely: "They are probably right.",
  "different-question": "It may not be the weight.",
  ask: "Ask for a second look.",
};

const fixed = (value: number, digits: number) => String(Number(value.toFixed(digits)));
const size = (sides: Sides) => sides.map((side) => fixed(side, 2)).join(" × ");
const pounds = (value: number) => formatWeight(value * ouncesPerPound);

function count(value: number) {
  return Math.round(value).toLocaleString("en-US");
}

function objection(finding: Finding, charge: Charge, showBilled: boolean): string {
  const carrier = carrierNames[charge.carrier];
  switch (finding.id) {
    case "over-limit": {
      if (finding.kind === "weight")
        return `${carrier} read ${formatWeight(finding.read)}. The limit is ${formatWeight(finding.limit)}.`;
      if (finding.kind === "length") return `${fixed(finding.read, 2)} in is past the ${finding.limit} in limit.`;
      const [a, b, c] = charge.yours.sides;
      return `The length plus girth they recorded is ${fixed(finding.read, 2)} in. The limit is ${finding.limit} in. Yours comes to ${fixed(a + 2 * (b + c), 2)} in.`;
    }
    case "cannot-contain":
      return finding.by === "diagonal"
        ? `Your box is ${fixed(finding.yours, 2)} in long. Nothing that long fits in the box they measured, even corner to corner.`
        : `The box they measured holds ${count(finding.theirs)} cubic inches. Yours takes up ${count(finding.yours)}.`;
    case "density":
      return `A solid block of ${finding.material.name} the size of your parcel would weigh about ${formatWeight(roundForPeople(finding.blockOz))}. ${carrier} says ${formatWeight(charge.theirs.oz!)}.`;
    case "no-route": {
      const ceiling = `Under ${carrier} rules, the most they can bill for your parcel is ${formatWeight(finding.ceilingOz)}${charge.theirs.sides ? "" : ", even with an inch added to every side"}.`;
      return showBilled ? `${ceiling} They billed ${formatWeight(finding.billedOz)}.` : ceiling;
    }
    default:
      return "";
  }
}

function explanation(finding: Finding, charge: Charge): string {
  const carrier = carrierNames[charge.carrier];
  switch (finding.id) {
    case "possible-size": {
      const article = /^(8|11|18|8[0-9])$/.test(String(finding.sides[0])) ? "an" : "a";
      const parcel = `${article} ${size(finding.sides)} ${charge.yours.shape}`;
      const weight = pounds(finding.pounds);
      if (finding.condition === "air")
        return `UPS could bill ${parcel} at ${weight} if it went by air. Ask which size and service they used.`;
      if (finding.condition === "daily")
        return `${weight} matches ${parcel} at UPS daily rates. The divisor your account uses may differ. Ask which size they read.`;
      return `${weight} is what ${parcel} costs, an inch more on each side. Ask which size they read.`;
    }
    case "rounding":
      return `${formatWeight(Math.round(finding.toOz))} is the right step for ${formatWeight(finding.fromOz)}.`;
    case "dimensional":
    case "size-is-weight": {
      const subject = finding.id === "dimensional" ? "Your rounded size" : "The size they read";
      const sum = `${subject} comes to ${count(finding.cubicInches)} cubic inches. Dividing by ${finding.divisor} gives ${fixed(finding.cubicInches / finding.divisor, 2)} lb.`;
      const bill = `${carrier} bills that as ${pounds(finding.pounds)}`;
      if (finding.condition === "daily")
        return `${sum} ${bill} at daily rates. The divisor your account uses may differ.`;
      if (finding.condition === "air")
        return `${sum} That would be ${pounds(finding.pounds)} if it went by air. Pirate Ship exempts Ground and 3 Day Select at this size.`;
      return `${sum} ${bill}.`;
    }
    case "outer-size":
      if (finding.strength === "proof")
        return `Rounding each side up to a whole inch turns ${size(charge.yours.sides)} into ${size(finding.read)}.`;
      return `Carriers measure the sealed parcel at its widest points. That could explain the change from ${size(charge.yours.sides)} to ${size(finding.read)} inches.`;
    case "minimum-weight":
      if (finding.trigger === "yours")
        return `A box that size is billed as at least ${pounds(finding.pounds)}, whatever it weighs.`;
      return finding.trigger === "theirs"
        ? `${pounds(finding.pounds)} is the least ${carrier} bills for a box the size they read.`
        : `${pounds(finding.pounds)} is also the least ${carrier} bills for a box over its size limits. Ask which size they read.`;
    case "flat-fee": {
      const amount = (finding.cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
      const fee = `${amount} matches the ${carrier} ${feeName(finding.fee)} to the cent.`;
      return finding.fee === "hazmat_noncompliance"
        ? `${fee} An old battery or hazmat label left on a reused box can trigger it.`
        : fee;
    }
    case "slip":
      if (finding.kind === "ounces-as-pounds") return "Ounces typed as pounds would give this number.";
      if (finding.kind === "centimetres-as-inches") return "Centimetres typed as inches would give this number.";
      return "A lost decimal point would give this number.";
    default:
      return "";
  }
}

function unproven({ yours, theirs, carrier }: Charge) {
  const name = carrierNames[carrier];
  if (theirs.oz === null && !theirs.sides)
    return "You have not typed what they read, and the amount matches no fee we know. Ask which weight and size they used.";
  if (theirs.oz !== null && theirs.oz > yours.oz)
    return `${name} billed ${formatWeight(theirs.oz)}. You shipped ${formatWeight(yours.oz)}. Ask for the scan and a second reading.`;
  if (theirs.sides) {
    const [a, b, c] = theirs.sides;
    const [x, y, z] = yours.sides;
    if (a * b * c < x * y * z && a <= x && b <= y && c <= z)
      return "The size they read is smaller than yours, which cannot raise the price. Ask what the charge is for.";
    return `${name} recorded ${size(theirs.sides)} inches. Ask for the scan and a second reading.`;
  }
  return `${name} read what you shipped, or less. Ask what the charge is called.`;
}

/** The size is fair and costs nothing extra, so it cannot be what the charge is for. */
function freeSize({ yours, theirs }: Charge, reasons: Finding[]) {
  if (theirs.oz !== null && theirs.oz !== yours.oz) return;
  return reasons.find((f) => f.id === "outer-size" && !f.changesBill);
}

function why(charge: Charge, { verdict, findings, fair }: Ruling, reasons: Finding[], first: boolean): string {
  switch (verdict) {
    case "dispute": {
      const objections = findings.filter((f) => f.side === "yours" && f.strength !== "hint" && part(f) !== fair);
      if (first) return objection(objections[0]!, charge, true);
      const billedShown = objections.some((f) => f.id === "density" || (f.id === "over-limit" && f.kind === "weight"));
      const said = objections.map((f) => objection(f, charge, !billedShown));
      if (fair === "size" && charge.theirs.sides) said.push("The size they read is fair. Contest only the weight.");
      if (fair === "weight" && charge.theirs.oz !== null)
        said.push("The weight they read is fair. Contest only the size.");
      return said.join(" ");
    }
    case "pay":
      return (first ? reasons.slice(0, 1) : reasons).map((f) => explanation(f, charge)).join(" ");
    case "different-question":
      return explanation(findings.find((f) => f.id === "flat-fee")!, charge);
    case "ask": {
      const free = freeSize(charge, reasons);
      if (free)
        return `${explanation(free, charge)} That does not change the billed weight under the rules here. Ask what the charge is for.`;
      if (charge.theirs.oz === null) return unproven(charge);
      const possible = findings.find((f) => f.id === "possible-size");
      if (possible) return explanation(possible, charge);
      const step = reasons.find((f) => f.id === "rounding");
      if (step)
        return `${explanation(step, charge)} If your label said ${formatWeight(step.fromOz)}, you already paid for it. Ask what the extra charge is for.`;
      const clue = findings.find((f) => f.id === "minimum-weight" || f.id === "size-is-weight" || f.id === "slip");
      return [unproven(charge), !first && clue && explanation(clue, charge)].filter(Boolean).join(" ");
    }
  }
}

export interface Words {
  readonly headline: string;
  readonly why: string;
  /** Null when there is nothing to send. */
  readonly copyLabel: string | null;
}

/** The charge must have its sides sorted, longest first, as `sortCharge` returns it. */
export function verdictWords(charge: Charge, ruling: Ruling): Words {
  const label = { dispute: "Copy the dispute", "different-question": "Copy the question", ask: "Copy the question" };
  const { size, weight } = explanations(charge, ruling.findings);
  const reasons = [size, weight].filter((f) => f !== undefined);
  const likely = ruling.verdict === "pay" && reasons.some((f) => f.strength !== "proof");
  const unnamed = ruling.verdict === "ask" && (weight?.id === "rounding" || freeSize(charge, reasons));
  return {
    headline: unnamed ? "Ask what it was for." : headlines[likely ? "likely" : ruling.verdict],
    why: why(charge, ruling, reasons, false),
    copyLabel: ruling.verdict === "pay" ? null : label[ruling.verdict],
  };
}

export function firstReason(charge: Charge, ruling: Ruling) {
  const { size, weight } = explanations(charge, ruling.findings);
  return why(
    charge,
    ruling,
    [size, weight].filter((f) => f !== undefined),
    true,
  );
}

export function nextTimeWords(charge: Charge, ruling: Ruling) {
  const outside = ruling.findings.find((f) => f.id === "outer-size")?.read ?? charge.yours.sides;
  const lines = [
    "Measure the sealed parcel on the outside. Round each side up to a whole inch.",
    `For these measurements, enter ${outside.map(Math.ceil).join(" × ")} inches.`,
  ];
  if (charge.theirs.oz !== null) lines.push(`The billed weight is ${formatWeight(charge.theirs.oz)}.`);
  lines.push("If your label already said this, the extra charge is for something else. Ask what.");
  if (charge.cents !== null) lines.push("This page checks weight and size. It does not know your rates.");
  return lines.join(" ");
}
