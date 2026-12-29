import { feeName } from "./fees.ts";
import { part } from "./rule.ts";
import data from "./rules.json" with { type: "json" };
import { lookup, ruleDate } from "./rules.ts";
import type { Charge, Evidence, Finding, LabelSource, Ruling } from "./types.ts";
import { formatSides, formatWeight, roundForPeople } from "./units.ts";

const labels: Record<Exclude<LabelSource, "carrier">, string> = {
  ebay: "eBay",
  etsy: "Etsy",
  pirateship: "Pirate Ship",
  shopify: "Shopify Shipping",
  shippo: "Shippo",
};

const carriers = { usps: "USPS", ups: "UPS", fedex: "FedEx" };

export interface DisputeRoute {
  handler: string | null;
  link: string | null;
  email: string | null;
  phone: string | null;
  requiredFields: readonly string[] | null;
  deadline: number | null;
  deadlineStarts: string | null;
}

export function disputeRoute(charge: Charge): DisputeRoute | null {
  const carrier = carriers[charge.carrier];
  const label =
    charge.source !== "carrier"
      ? labels[charge.source]
      : charge.carrier === "usps"
        ? "USPS Click-N-Ship"
        : `Direct ${carrier} account`;
  const index = data.disputes.findIndex((d) => d.carrier === carrier && d.label_source === label);
  if (index < 0) return null;
  const date = ruleDate(charge);
  const path = `disputes.${index}` as const;
  return {
    handler: lookup(`${path}.handler`, date),
    link: lookup(`${path}.link`, date),
    email: lookup(`${path}.email`, date),
    phone: lookup(`${path}.phone`, date),
    requiredFields: lookup(`${path}.required_fields`, date),
    deadline: lookup(`${path}.deadline`, date),
    deadlineStarts: lookup(`${path}.deadline_starts`, date),
  };
}

function reason(f: Finding, charge: Charge) {
  switch (f.id) {
    case "over-limit": {
      if (f.kind === "weight") return `The billed weight exceeds the ${formatWeight(f.limit)} limit.`;
      const measure = f.kind === "length" ? "length" : "length plus girth";
      return `That puts the ${measure} at ${f.read} in. The limit is ${f.limit} in.`;
    }
    case "cannot-contain":
      if (f.by === "diagonal")
        return `The recorded diagonal is only ${Number(f.theirs.toFixed(2))} in. My longest side was ${f.yours} in.`;
      return `The recorded volume is ${Number(f.theirs.toFixed(2))} cubic inches. My parcel took up ${Number(f.yours.toFixed(2))} cubic inches.`;
    case "density":
      return `A solid block of ${f.material.name} the size of my whole parcel weighs about ${formatWeight(roundForPeople(f.blockOz))}.`;
    case "no-route":
      return `Under your rules, the most you can bill for my parcel is ${formatWeight(f.ceilingOz)}${charge.theirs.sides ? "" : ", even with an inch added to every side"}.`;
    default:
      return "";
  }
}

const evidenceNames: Record<Evidence, string> = {
  receipt: "the receipt",
  scalePhoto: "a photo of the parcel on the scale",
  tapePhoto: "a photo showing the measurements",
  sameItemBefore: "a record of an earlier shipment of the same item",
};

export function evidenceSentence(evidence: readonly Evidence[]) {
  if (!evidence.length) return "";
  return `I can provide ${new Intl.ListFormat("en-US").format(evidence.map((item) => evidenceNames[item]))}.`;
}

function facts({ yours, theirs, evidence }: Charge) {
  const statements = [`My ${yours.shape} weighed ${formatWeight(yours.oz)} and measured ${formatSides(yours.sides)}.`];
  if (theirs.sides) statements.push(`The recorded size was ${formatSides(theirs.sides)}.`);
  if (theirs.oz !== null) statements.push(`I was billed for ${formatWeight(theirs.oz)}.`);
  if (evidence.length) statements.push(evidenceSentence(evidence));
  return statements;
}

export function disputeText(charge: Charge, ruling: Ruling): string | null {
  if (ruling.verdict === "pay") return null;
  const ids = charge.carrier === "usps" ? "[tracking number], [USPS Revenue Assurance ID]" : "[tracking number]";
  const amount = charge.cents === null ? "" : ` $${(charge.cents / 100).toFixed(2)}`;
  const start = `Please review the${amount} adjustment for ${ids}.`;
  const details: string[] = [];
  let request = "Could you send the scan image and a second reading?";
  const fee = ruling.findings.find((f) => f.id === "flat-fee");
  if (ruling.verdict === "different-question" && fee) {
    details.push(`That is the exact amount of your ${feeName(fee.fee)}.`);
    // The seller has to state what was inside. Nothing typed into the page can vouch for it.
    if (fee.fee === "hazmat_noncompliance")
      details.push('The box held [what was inside]. The markings were [describe any markings or write "none"].');
    request = "Is that the fee you applied, and what triggered it? Please send the scan image.";
  }
  if (ruling.verdict === "dispute") {
    details.push(...facts(charge));
    for (const f of ruling.findings) {
      if (f.side === "yours" && f.strength !== "hint" && part(f) !== ruling.fair) details.push(reason(f, charge));
    }
    request = "Please send the scan image and correct the charge.";
  }
  if (ruling.verdict === "ask") {
    const step = ruling.findings.find((f) => f.id === "rounding");
    if (step && step.fromOz !== charge.theirs.oz) {
      details.push(`My parcel weighed ${formatWeight(step.fromOz)}. My label said [weight on the label].`);
      request = `If the label weight was correct, I already paid for the ${formatWeight(Math.round(step.toOz))} step. What was the extra charge for?`;
    } else if (ruling.findings.some((f) => f.id === "possible-size")) {
      request = `Which size did you use to bill me for ${formatWeight(charge.theirs.oz!)}? Please send the scan image.`;
    } else if (!charge.theirs.sides && charge.theirs.oz === null) {
      request = "Which weight and size did you use? Please send the scan image.";
    } else if (charge.theirs.sides && charge.theirs.oz === null) {
      request = "What was the extra charge for? Please send the scan image and a second reading.";
    }
  }
  return [start, ...details, request].join(" ");
}
