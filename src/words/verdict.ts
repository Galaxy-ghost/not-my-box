import { feeName } from "../engine/fees.ts";
import { part } from "../engine/rule.ts";
import type { Charge, Finding, Ruling, Sides, Verdict } from "../engine/types.ts";
import { formatWeight, ouncesPerPound, roundForPeople } from "../engine/units.ts";

export const carrierNames = { usps: "USPS", ups: "UPS", fedex: "FedEx" } as const;

const headlines: Record<Verdict | "likely", string> = {
  dispute: "Contest it.",
  pay: "Pay it.",
  likely: "They are probably right.",
  "different-question": "It is not the weight.",
  ask: "Ask for a second look.",
};

const fixed = (value: number, digits: number) => String(Number(value.toFixed(digits)));
const size = (sides: Sides) => sides.map((side) => fixed(side, 2)).join(" × ");
const pounds = (value: number) => formatWeight(value * ouncesPerPound);

function count(value: number) {
  return Math.round(value).toLocaleString("en-US");
}

function objection(finding: Finding, charge: Charge, leads: boolean): string {
  const carrier = carrierNames[charge.carrier];
  switch (finding.id) {
    case "over-limit": {
      if (finding.kind === "weight")
        return `${carrier} read ${formatWeight(finding.read)}. The limit is ${formatWeight(finding.limit)}.`;
      if (finding.kind === "length") return `${fixed(finding.read, 2)} in is past the ${finding.limit} in limit.`;
      const [length, width, height] = charge.theirs.sides!;
      const [a, b, c] = charge.yours.sides;
      return `That reading is ${fixed(length, 2)} in long plus ${fixed(2 * (width + height), 2)} around: ${fixed(finding.read, 2)} in all. The limit is ${finding.limit}. Yours comes to ${fixed(a + 2 * (b + c), 2)}.`;
    }
    case "cannot-contain":
      return finding.by === "diagonal"
        ? `Your box is ${fixed(finding.yours, 2)} in long. Nothing that long fits in the box they measured, even corner to corner.`
        : `The box they measured holds ${count(finding.theirs)} cubic inches. Yours takes up ${count(finding.yours)}.`;
    case "density":
      return `Made of solid ${finding.material.name}, your whole box would weigh ${formatWeight(roundForPeople(finding.blockOz))}. ${carrier} says ${formatWeight(charge.theirs.oz!)}.`;
    case "no-route": {
      const ceiling = `By ${carrier}'s own rules a parcel like yours can be billed at ${formatWeight(finding.ceilingOz)} at most.`;
      return leads ? `${ceiling} They billed ${formatWeight(finding.billedOz)}.` : ceiling;
    }
    default:
      return "";
  }
}

function explanation(finding: Finding, charge: Charge): string {
  const carrier = carrierNames[charge.carrier];
  switch (finding.id) {
    case "rounding":
      return `You shipped ${formatWeight(finding.fromOz)}. ${carrier} bills in steps and always rounds up, so ${formatWeight(Math.round(finding.toOz))} is right.`;
    case "dimensional":
      return `${carrier} bills by size when size costs more. Your box takes up ${count(finding.cubicInches)} cubic inches with every side rounded up. Divided by ${finding.divisor} that is ${fixed(finding.cubicInches / finding.divisor, 2)}, billed as ${pounds(finding.pounds)}.`;
    case "size-is-weight":
      return `The ${pounds(finding.pounds)} did not come from a scale. It is their size, ${count(finding.cubicInches)} cubic inches, divided by ${finding.divisor}.`;
    case "outer-size":
      return `Carriers measure the outside of the box at its widest, bulges included, and round every side up. That turns ${size(charge.yours.sides)} into ${size(finding.read)}.`;
    case "minimum-weight":
      if (finding.trigger === "yours")
        return `A box your size is billed as at least ${pounds(finding.pounds)}, whatever it weighs.`;
      return finding.trigger === "theirs"
        ? `${pounds(finding.pounds)} did not come from a scale. It is the least ${carrier} bills for a box the size they read.`
        : `${pounds(finding.pounds)} may not have come from a scale. It is the least ${carrier} bills for a box over its size limits. Ask which size they read.`;
    case "flat-fee": {
      const amount = (finding.cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
      const fee = `${amount} matches the ${carrier} ${feeName(finding.fee)} to the cent.`;
      return finding.fee === "hazmat_noncompliance"
        ? `${fee} Turn the box over and look for an old battery or hazmat label on all six sides.`
        : fee;
    }
    case "slip":
      if (finding.kind === "ounces-as-pounds") return "Ounces typed as pounds would give this number.";
      if (finding.kind === "centimetres-as-inches") return "Centimetres typed as inches would give this number.";
      return "A lost decimal point would give this number.";
    case "neighbour":
      return "Two parcels touching on the belt would read like this.";
    default:
      return "";
  }
}

function unproven({ yours, theirs, carrier }: Charge) {
  const name = carrierNames[carrier];
  if (theirs.oz !== null && theirs.oz > yours.oz)
    return `${formatWeight(theirs.oz)} is ${fixed(theirs.oz / yours.oz, 1)} times what you shipped, but a box like that can exist. Nothing here proves ${name} wrong, so ask for the scan.`;
  if (theirs.sides)
    return `A box of ${size(theirs.sides)} can exist. Nothing here proves ${name} wrong, so ask for the scan.`;
  return `${name} read what you shipped, or less. Ask what the charge is called.`;
}

function payReasons(charge: Charge, findings: readonly Finding[]) {
  const reasons = findings.filter((f) => f.strength !== "hint" && f.side !== "yours" && f.id !== "flat-fee");
  // Rounding alone settles the weight, so the longer sum adds nothing.
  const settled = reasons.some((f) => f.id === "rounding");
  const outer = reasons.find((f) => f.id === "outer-size");
  const weight = reasons.find((f) => f !== outer && !(settled && f.id === "dimensional"));
  const said = [outer, weight].flatMap((f) => (f ? [explanation(f, charge)] : []));
  // The size is a likely story, not a proven one. A tape measure can still overturn it.
  if (outer)
    said.push(`If a tape measure around your sealed box says ${size(charge.yours.sides)} or less, contest it.`);
  return said;
}

function why(charge: Charge, { verdict, findings, fair }: Ruling): string {
  switch (verdict) {
    case "dispute": {
      const objections = findings.filter((f) => f.side === "yours" && f.strength !== "hint" && part(f) !== fair);
      const said = objections.slice(0, 2).map((f, i) => objection(f, charge, i === 0));
      if (fair === "size" && charge.theirs.sides) said.push("The size they read is fair. Contest only the weight.");
      if (fair === "weight" && charge.theirs.oz !== null)
        said.push("The weight they read is fair. Contest only the size.");
      return said.join(" ");
    }
    case "pay":
      return payReasons(charge, findings).join(" ");
    case "different-question":
      return explanation(findings.find((f) => f.id === "flat-fee")!, charge);
    case "ask": {
      const clue = findings.find((f) => f.id === "minimum-weight" || f.id === "size-is-weight" || f.id === "slip");
      return [unproven(charge), clue && explanation(clue, charge)].filter(Boolean).join(" ");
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
  const likely = ruling.verdict === "pay" && ruling.findings.some((f) => f.id === "outer-size");
  return {
    headline: headlines[likely ? "likely" : ruling.verdict],
    why: why(charge, ruling),
    copyLabel: ruling.verdict === "pay" ? null : label[ruling.verdict],
  };
}
