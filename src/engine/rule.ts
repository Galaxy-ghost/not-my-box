import { checkCharge, sorted } from "./checks.ts";
import type { Charge, Finding, Ruling, Strength, Verdict } from "./types.ts";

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

function decide({ yours, theirs }: Charge, findings: Finding[]): Pick<Ruling, "verdict" | "fair"> {
  const weightChanged = theirs.oz !== null && yours.oz !== theirs.oz;
  const sizeChanged = theirs.sides?.some((side, i) => side !== yours.sides[i]) ?? false;
  const sizeExplained = theirs.sides !== null && (!sizeChanged || findings.some((f) => f.id === "outer-size"));
  const weightProof = findings.some((f) => f.side === "theirs" && f.strength === "proof" && part(f) === "weight");
  const weightExplained = weightProof || (sizeExplained && findings.some((f) => f.id === "size-is-weight"));
  const objections = findings.filter((f) => f.side === "yours" && f.strength !== "hint");
  const sizeDisputed = objections.some((f) => part(f) === "size");
  const weightDisputed = weightChanged && !weightProof && objections.some((f) => part(f) === "weight");
  if (sizeDisputed) {
    return { verdict: "dispute", fair: weightProof || theirs.oz === yours.oz ? "weight" : null };
  }
  if (weightDisputed) return { verdict: "dispute", fair: sizeExplained ? "size" : null };
  const explained =
    (weightChanged || sizeChanged) && (!weightChanged || weightExplained) && (!sizeChanged || sizeExplained);
  const verdict: Verdict = explained ? "pay" : findings.some((f) => f.id === "flat-fee") ? "different-question" : "ask";
  return { verdict, fair: null };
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
