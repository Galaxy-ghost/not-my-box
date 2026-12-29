import assert from "node:assert/strict";
import test from "node:test";
import { readTable } from "../src/engine/table.ts";
import { bottom, layoutMonth, planLanding, readMonth } from "../src/month/plan.ts";
import { sample } from "../src/month/sample.ts";
import { layers } from "../src/sea/scene.ts";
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
  const roundTrip = readTable(output, context);
  assert.deepEqual(roundTrip.refused, []);
  assert.deepEqual(
    roundTrip.rows.map((r) => r.tracking),
    ['a, "b"', "'=1", "'+2", "'-3", "'@4"],
  );
  assert.ok(roundTrip.rows.every((r) => r.charge.cents === null));
  assert.equal(billed(month, month.disputes).summary, "5 rows have no amount.");
});

const views = [
  { width: 1440, height: 900, margin: 65, labelWidth: 115, skyBottom: 48, words: { width: 730, height: 270 } },
  { width: 390, height: 844, margin: 20, labelWidth: 105, skyBottom: 99, words: { width: 292, height: 275 } },
];
const many = readMonth(
  [header, ...Array.from({ length: 5000 }, (_, i) => `${i}\t9 oz\t8x6x${(i % 6) + 1}\t30 lb\t${i}`)].join("\n"),
  context,
);
test("the list keeps 5,000 rulings and only the largest 400 sail", () => {
  assert.equal(many.rows.length, 5000);
  assert.equal(many.visible.length, 400);
  assert.equal(many.visible[0]!.charge.cents, 460000);
  assert.equal(many.disputes[0]!.charge.cents, 499900);
});
for (const view of views)
  for (const { visible } of [sampleMonth, many]) {
    test(`${visible.length} boxes at ${view.width}: flags, depth, clearance and timing`, () => {
      const place = layoutMonth(visible, view);
      const { boxes, tops } = place;
      const plan = planLanding(boxes, view);
      assert.ok(plan.end <= 5.25);
      assert.ok(Math.abs(plan.bill - plan.afloat - 0.62) < 1e-6);
      const flags = boxes.filter((b) => b.flag);
      assert.equal(new Set(flags.map((b) => b.flag!.tile)).size, flags.length);
      const drops = flags
        .sort((a, b) => plan.strips[a.index]!.bill - plan.strips[b.index]!.bill)
        .map((b) => b.row.charge.cents!);
      assert.deepEqual(
        drops,
        drops.toSorted((a, b) => a - b),
      );
      for (const box of boxes) {
        const { row } = box;
        assert.equal(!!box.flag, row.verdict === "dispute");
        const layer = layers.findIndex((m, i) => i > 0 && m.gcm3 > row.billedDensity);
        const floor = bottom(box, place);
        const h = row.billedSize[2] * place.scale * box.far;
        assert.ok(floor >= tops[layer]! && floor <= tops[layer]! + h);
        if (!box.flag || !box.sinks) continue;
        assert.ok(box.x - place.ropeWidth > view.margin + view.labelWidth);
        if (floor - h > place.wordsY) assert.ok(box.x - place.ropeWidth > view.margin + view.words.width);
      }
    });
  }
