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
  const sizeExplained = findings.some((f) => f.id === "outer-size");
  const weightProof = findings.some((f) => f.side === "theirs" && f.strength === "proof" && part(f) === "weight");
  const weightExplained = weightProof || (sizeExplained && findings.some((f) => f.id === "size-is-weight"));
  const disputed = findings.some(
    (f) => f.side === "yours" && f.strength !== "hint" && (part(f) === "size" || (weightChanged && !weightProof)),
  );
  if (disputed) {
    const fair = weightProof
      ? "weight"
      : sizeExplained && !findings.some((f) => f.side === "yours" && part(f) === "size")
        ? "size"
        : null;
    return { verdict: "dispute", fair };
  }
  const explained =
    (weightChanged || sizeChanged) && (!weightChanged || weightExplained) && (!sizeChanged || sizeExplained);
  const verdict: Verdict = explained ? "pay" : findings.some((f) => f.id === "flat-fee") ? "different-question" : "ask";
  return { verdict, fair: null };
}

export function rule(input: Charge): Ruling {
  const charge = {
    ...input,
    yours: { ...input.yours, sides: sorted(input.yours.sides) },
    theirs: { ...input.theirs, sides: input.theirs.sides && sorted(input.theirs.sides) },
  };
  const { findings, gcm3, notChecked } = checkCharge(charge);
  const decision = decide(charge, findings);
  const preferred = decision.verdict === "dispute" ? "yours" : "theirs";
  findings.sort(
    (a, b) => rank[a.strength] - rank[b.strength] || Number(b.side === preferred) - Number(a.side === preferred),
  );
  return { ...decision, findings, gcm3, notChecked };
}
