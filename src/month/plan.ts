import { disputeText } from "../engine/dispute.ts";
import { rule, sortCharge } from "../engine/rule.ts";
import { readTable, type TableContext } from "../engine/table.ts";
import { density, layerOf } from "../sea/scene.ts";
import { firstReason, verdictWords } from "../words/verdict.ts";

export const seaLimit = 400;
export function readMonth(text: string, context: TableContext) {
  const table = readTable(text, context, 5000);
  const rows = table.rows.map((row) => {
    const charge = sortCharge(row.charge);
    const ruling = rule(charge);
    const { yours, theirs } = charge;
    const billedOz = theirs.oz ?? yours.oz;
    const billedSize = theirs.sides ?? yours.sides;
    const shippedDensity = density(yours.oz, yours.sides);
    const billedDensity = density(billedOz, billedSize);
    const letter =
      disputeText(charge, ruling)?.replace("[tracking number]", () => row.tracking ?? "[tracking number]") ?? null;
    return {
      ...row,
      charge,
      verdict: ruling.verdict,
      words: verdictWords(charge, ruling),
      reason: firstReason(charge, ruling),
      letter,
      shippedDensity,
      billedDensity,
      billedOz,
      billedSize,
    };
  });
  const ranked = rows.toSorted(byMoney);
  const visible = rows.length > seaLimit ? ranked.slice(0, seaLimit).sort((a, b) => a.line - b.line) : rows;
  return {
    ...table,
    rows,
    visible,
    disputes: ranked.filter((r) => r.verdict === "dispute"),
    questions: rows.filter((r) => r.verdict === "ask" || r.verdict === "different-question").length,
    missing: rows.filter((r) => r.charge.cents === null).length,
    floating: rows.filter((r) => layerOf(r.shippedDensity) === 1).length,
  };
}
export type Month = ReturnType<typeof readMonth>;
export type Shipment = Month["rows"][number];
export function byMoney(a: { charge: { cents: number | null }; line: number }, b: typeof a) {
  return (b.charge.cents ?? -1) - (a.charge.cents ?? -1) || a.line - b.line;
}
