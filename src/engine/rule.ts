import { checkCharge, sorted, volume } from "./checks.ts";
import type { Charge, Finding, Ruling, Strength } from "./types.ts";

const rank: Record<Strength, number> = { proof: 0, strong: 1, hint: 2 };

export function part(finding: Finding) {
  switch (finding.id) {
    case "over-limit":
      return finding.kind === "weight" ? "weight" : "size";
    case "outer-size":
    case "cannot-contain":
      return "size";
    case "flat-fee":
      return "amount";
    default:
      return "weight";
  }
}

export function explanations({ yours, theirs }: Charge, findings: readonly Finding[]) {
  const size = findings.find((f) => f.id === "outer-size");
  const sizeChanged = theirs.sides?.some((side, i) => side !== yours.sides[i]) ?? false;
  const weightChanged = theirs.oz !== null && yours.oz !== theirs.oz;
  const step = findings.find((f) => f.id === "rounding");
  const bySize =
    findings.find((f) => f.id === "minimum-weight" && f.side === "theirs") ??
    findings.find((f) => f.id === "dimensional") ??
    findings.find((f) => f.id === "size-is-weight" && (!sizeChanged || size));
  const weight = weightChanged ? (step ?? bySize) : undefined;
  return { size, sizeChanged, weight, weightChanged };
}

function decide(charge: Charge, findings: Finding[]): Pick<Ruling, "verdict" | "fair"> {
  const { yours, theirs } = charge;
  const { size, sizeChanged, weight, weightChanged } = explanations(charge, findings);
  const sizeExplained = theirs.sides !== null && (!sizeChanged || !!size);
  const objections = findings.filter((f) => f.side === "yours" && f.strength !== "hint");
  // A reading smaller than the parcel cannot raise the price, so on its own it is no ground for a dispute.
  const larger = theirs.sides !== null && volume(theirs.sides) > volume(yours.sides);
  const sizeDisputed = objections.some((f) => part(f) === "size" && (f.id !== "cannot-contain" || larger));
  if (sizeDisputed) return { verdict: "dispute", fair: weight || theirs.oz === yours.oz ? "weight" : null };
  if (weightChanged && !weight && objections.some((f) => part(f) === "weight"))
    return { verdict: "dispute", fair: sizeExplained ? "size" : null };
  if (findings.some((f) => f.id === "flat-fee")) return { verdict: "different-question", fair: null };
  const cause = (size?.id === "outer-size" && size.changesBill) || (weight && weight.id !== "rounding");
  const explained = (!weightChanged || weight) && (!sizeChanged || size) && cause;
  return { verdict: explained ? "pay" : "ask", fair: null };
}

export function sortCharge(charge: Charge): Charge {
  return {
    ...charge,
    yours: { ...charge.yours, sides: sorted(charge.yours.sides) },
    theirs: { ...charge.theirs, sides: charge.theirs.sides && sorted(charge.theirs.sides) },
  };
}

export function rule(input: Charge): Ruling {
  const charge = sortCharge(input);
  const { findings, gcm3, notChecked } = checkCharge(charge);
  const decision = decide(charge, findings);
  const preferred = decision.verdict === "dispute" ? "yours" : "theirs";
  findings.sort(
    (a, b) => rank[a.strength] - rank[b.strength] || Number(b.side === preferred) - Number(a.side === preferred),
  );
  return { ...decision, findings, gcm3, notChecked };
}
