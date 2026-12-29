import assert from "node:assert/strict";
import test from "node:test";
import { readTable } from "../src/engine/table.ts";
import { readMonth } from "../src/month/plan.ts";
import { sample } from "../src/month/sample.ts";
import { billed, copyAll, csv, shipped } from "../src/words/month.ts";

const context = { source: "ebay", carrier: "usps", today: "2026-12-29" } as const;
const sampleMonth = readMonth(sample, context);
const header = "Tracking\tWeight\tSize\tBilled weight\tAmount";
const dispute = "9 oz\t8x6x4\t30 lb";
test("the sample is a table with a missing unit and a refund", () => {
  const { rows, refused } = readTable(sample, context);
  assert.equal(rows.length, 31);
  assert.deepEqual(
    refused.map((r) => r.line),
    [14, 29],
  );
  assert.match(refused[0]!.reason, /unit/);
  assert.match(refused[1]!.reason, /refund/);
  assert.equal(shipped(sampleMonth).headline, "You shipped 31.");
  assert.equal(
    sampleMonth.rows.every((r) => r.words.why && r.reason),
    true,
  );
});
test("copy all includes only disputes, with literal tracking numbers in the heading and letter", () => {
  const month = readMonth(
    [header, `A$&\t${dispute}\t2`, "B\t12 oz\t9x6x2\t12 oz\t1", `C\t${dispute}\t3`].join("\n"),
    context,
  );
  const [a, b, c] = month.rows;
  assert.match(a!.letter!, /for A\$&,/);
  assert.match(b!.letter!, /for B,/);
  assert.equal(copyAll(month), `C\n${c!.letter}\n\nA$&\n${a!.letter}`);
});
test("CSV preserves quotes and commas, neutralizes formula prefixes and leaves missing prices empty", () => {
  const tracking = ['"a, ""b"""', "=1", "+2", "-3", "@4"];
  const month = readMonth([header, ...tracking.map((id) => `${id}\t${dispute}\t`)].join("\n"), context);
  const output = csv(month);
  assert.match(output, /^2,"a, ""b""",USPS,9,8 x 6 x 4,480,,,Contest it\.,"Under USPS/m);
  for (const id of tracking.slice(1)) assert.ok(output.includes(`,'${id},`));
  assert.equal(billed(month, month.disputes).summary, "5 rows have no amount.");
});
