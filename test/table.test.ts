import assert from "node:assert/strict";
import test from "node:test";
import { rule } from "../src/engine/rule.ts";
import { readTable, type TableContext } from "../src/engine/table.ts";

const context: TableContext = { carrier: "usps", source: "ebay", today: "2026-12-29" };

test("an eBay sheet keeps tracking numbers as text and gives the engine enough for a dispute", () => {
  const table = readTable(
    [
      "\uFEFFCarrier Adjustments, Date",
      "",
      "Order number,Tracking number,Entered weight,Actual weight,Entered dimensions,Actual dimensions,Adjustment",
      '"Blue, ""large""',
      'set",1ZBOX0000000000001,3 lb,60 lb,14 × 10 × 6 in,,$27.00',
      'A2,00001234567890123456,2 lb 3 oz,,12x10x6,11x8x6,"1,204.50"',
    ].join("\r\n"),
    context,
  );
  assert.deepEqual(table.ignored, ["Order number"]);
  assert.equal(table.columns["theirs.dimensions"], "Actual dimensions");
  assert.deepEqual(table.refused, []);
  assert.equal(table.rows.length, 2);
  const [first, second] = table.rows;
  assert.ok(first && second);
  assert.deepEqual(first, {
    line: 4,
    tracking: "1ZBOX0000000000001",
    charge: {
      ...context,
      carrier: "ups",
      service: null,
      yours: { oz: 48, sides: [14, 10, 6], shape: "box" },
      theirs: { oz: 960, sides: null },
      cents: 2700,
      shipped: null,
      noticed: null,
      evidence: [],
    },
  });
  assert.equal(rule(first.charge).verdict, "dispute");
  assert.equal(second.line, 6);
  assert.equal(second.tracking, "00001234567890123456");
  assert.equal(second.charge.carrier, "usps");
  assert.equal(second.charge.yours.oz, 35);
  assert.deepEqual(second.charge.theirs, { oz: null, sides: [11, 8, 6] });
  assert.equal(second.charge.cents, 120450);
});

test("Pirate Ship aliases accept split sides, header units and explicit units in the same column", () => {
  const table = readTable(
    [
      "Carrier Adjustments",
      "Tracking #\tEntered Weight (oz)\tOld Dimensions (cm)\tActual/New/Measured Weight (lb)\tMeasured Length\tMeasured Width (cm)\tMeasured Height\tCarrier\tService",
      "1ZBOX0000000000002\t35\t25.4x12.7x5.08\t2.5\t12\t25.4\t6\tUSPS\tUSPS Ground Advantage",
      "000012340012\t900 g\t12x10x6 in\t35 oz\t\t\t\tFedEx\tPriority",
    ].join("\n"),
    { ...context, source: "pirateship" },
  );
  assert.deepEqual(table.refused, []);
  assert.deepEqual(table.ignored, []);
  const [first, second] = table.rows.map((row) => row.charge);
  assert.ok(first && second);
  assert.equal(first.source, "pirateship");
  assert.equal(first.carrier, "usps");
  assert.equal(first.service, "ground-advantage");
  assert.equal(first.yours.oz, 35);
  assert.deepEqual(first.yours.sides.map(Math.round), [10, 5, 2]);
  assert.equal(first.theirs.oz, 40);
  assert.deepEqual(first.theirs.sides?.map(Math.round), [12, 10, 6]);
  assert.equal(second.carrier, "fedex");
  assert.equal(second.service, null);
  assert.equal(second.yours.oz.toFixed(3), "31.747");
  assert.deepEqual(second.yours.sides, [12, 10, 6]);
  assert.deepEqual(second.theirs, { oz: 35, sides: null });
});

test("US dates, leap years and impossible dates in a semicolon export", () => {
  const { rows } = readTable(
    [
      "Declared weight;Shipped length;My Width;Original Height;Carrier Dimensions;Ship date;Adjustment Date;Service",
      "2.5 lb;4;3;2;30x25x15 cm;2/29/24;03/04/2026;Priority Mail",
      "35 oz;4;3;2;4x3x2;02/29/2025;2026-04-31;",
      "35 oz;4;3;2;4x3x2;2026-12-15;12/18/26;",
    ].join("\n"),
    context,
  );
  assert.deepEqual(
    rows.map(({ charge }) => [charge.shipped, charge.noticed]),
    [
      ["2024-02-29", "2026-03-04"],
      [null, null],
      ["2026-12-15", "2026-12-18"],
    ],
  );
  assert.equal(rows[0]!.charge.service, "priority");
  assert.equal(rows[0]!.charge.yours.oz, 40);
  assert.deepEqual(rows[0]!.charge.yours.sides, [4, 3, 2]);
  assert.deepEqual(
    rows[0]!.charge.theirs.sides?.map((side) => side.toFixed(2)),
    ["11.81", "9.84", "5.91"],
  );
});

test("each incomplete record has a reason, a physical line number and the pasted text", () => {
  const long = `  4 oz,8x6x3,${"1".repeat(50_000)} lb`;
  const { rows, refused } = readTable(
    [
      "Old Weight,Entered Dimensions,Corrected Weight,Actual Dimensions",
      "2.5,12x10x6,4 lb",
      "",
      "3 lb,12x10x6,2.5,12x10x6",
      ",12x10x6,4 lb",
      long,
      "3 lb,0x10x6,4 lb",
      "3 lb,12x10x6,,",
      "3 lb,12x10x6,4 lb",
      '3 lb,12x10x6,"4 lb',
    ].join("\r\n"),
    context,
  );
  assert.deepEqual(
    rows.map((row) => row.line),
    [9],
  );
  assert.deepEqual(
    refused.map((row) => row.line),
    [2, 4, 5, 6, 7, 8, 10],
  );
  assert.match(refused[0]!.reason, /weight.*unit/);
  assert.match(refused[1]!.reason, /carrier.*weight.*unit/);
  assert.match(refused[2]!.reason, /weight/);
  assert.equal(refused[3]!.text, long.slice(0, 120));
  assert.match(refused[4]!.reason, /dimensions/);
  assert.match(refused[5]!.reason, /carrier/);
  assert.match(refused[6]!.reason, /quote/);
});

test("parenthesized and negative amounts and explicit credits are refunds", () => {
  const { rows, refused } = readTable(
    [
      "Old/Entered/Original Weight (oz),Original size,Billed weight (lbs),Adjustment amount,Type",
      "12,8x6x4,2,(27.00),",
      "12,8x6x4,2,-27,",
      "12,8x6x4,2,$27,Credit",
      "12,8x6x4,2,$0.29,Debit",
    ].join("\n"),
    context,
  );
  assert.deepEqual(
    refused.map((row) => row.reason),
    Array(3).fill("This one is a refund."),
  );
  assert.equal(rows[0]!.charge.cents, 29);
});

test("a transaction report with no measurements yields refusals, not invented readings", () => {
  const table = readTable("Order number,Amount\n101,$8\n102,$9", context);
  assert.equal(table.rows.length, 0);
  assert.deepEqual(
    table.refused.map((r) => r.line),
    [2, 3],
  );
  assert.deepEqual(readTable("\uFEFF\r\n   ", context), {
    rows: [],
    refused: [],
    columns: {},
    ignored: [],
    unread: 0,
  });
});

test("a full export keeps each of 5,000 parcels in order", () => {
  const header = "Tracking Number,Entered Weight (oz),Entered Dimensions,Actual Weight (lb),Adjustment";
  const lines = Array.from({ length: 5000 }, (_, i) => `1ZSAMPLE${i},35,12x10x6,5,$27.00`);
  const table = readTable([header, ...lines].join("\n"), context);
  assert.equal(table.rows.length, 5000);
  assert.equal(table.refused.length, 0);
  assert.equal(table.rows.at(-1)?.tracking, "1ZSAMPLE4999");
});

test("pounds and ounces in two columns add up, and an unreadable half refuses the row", () => {
  const table = readTable(
    `Declared Weight (lb),Declared Weight (oz),Actual Weight (lb),Actual Weight (oz),Dimensions
1,4,2,0,8x6x4
,9,30,,8x6x4
1,x,2,,8x6x4`,
    context,
  );
  assert.deepEqual(
    table.rows.map(({ charge }) => [charge.yours.oz, charge.theirs.oz]),
    [
      [20, 32],
      [9, 480],
    ],
  );
  assert.equal(table.refused[0]?.line, 4);
});

test("an export that writes every charge as money out still reads them as charges", () => {
  const table = readTable(
    `Weight,Dimensions,Billed weight,Amount
9 oz,8x6x2,30 lb,-12.50
9 oz,8x6x2,1 lb,-0.50
9 oz,8x6x2,1 lb,3.00`,
    context,
  );
  assert.deepEqual(
    table.rows.map(({ charge }) => charge.cents),
    [1250, 50],
  );
  assert.equal(table.refused[0]?.reason, "This one is a refund.");
});

const header = "Weight (oz),Dimensions,Billed weight (oz)";
test("length units convert to thousandths of an inch and unknown units refuse the row", () => {
  for (const [unit, n] of [
    ["mm", 330.2],
    ["cm", 33.02],
    ["m", 0.3302],
    ["ft", 13 / 12],
  ]) {
    const t = readTable(`Weight (oz),Dimensions (${unit}),Billed weight (oz)\n9,${n}x${n}x${n},30`, context);
    assert.deepEqual(t.rows[0]?.charge.yours.sides, [13, 13, 13]);
  }
  const feet = readTable("Weight (oz),Length (ft),Width (ft),Height (ft),Billed weight (oz)\n9,1,1,1,30", context);
  assert.deepEqual(feet.rows[0]?.charge.yours.sides, [12, 12, 12]);
  for (const unit of ["yd", "km", "furlongs"]) {
    const t = readTable(`Weight (oz),Dimensions (${unit}),Billed weight (oz)\n9,3x2x1,30`, context);
    assert.equal(t.refused.length, 1);
  }
});

test("duplicate pound and ounce totals count once, with either column first", () => {
  for (const [units, values, invalid] of [
    ["Weight (lb),Weight (oz)", "2,32", "2,31"],
    ["Weight (oz),Weight (lb)", "32,2", "31,2"],
  ]) {
    const t = readTable(`${units},Dimensions,Billed weight (lb)\n${values},8x6x2,5\n${invalid},8x6x2,5`, context);
    assert.deepEqual(
      t.rows.map((r) => r.charge.yours.oz),
      [32],
    );
    assert.equal(t.refused[0]?.line, 3);
  }
});

test("ignore identifiers, old amounts and derived weights in either order", () => {
  for (const field of [
    "Adjustment ID",
    "Charge number",
    "Charge code",
    "Adjustment reason",
    "Charge status",
    "Original amount",
    "Old amount",
    "Label amount",
  ]) {
    const t = readTable(`${field},${header},Adjustment amount\n123456789,9,8x6x2,30,4.50`, context);
    assert.equal(t.rows[0]?.charge.cents, 450);
  }
  for (const field of ["Dim weight", "Dimensional weight", "Billable weight", "Original billable weight"]) {
    const t = readTable(`${field} (lb),Weight (lb),Dimensions,Adjusted weight (lb)\n16,2,8x6x2,30`, context);
    assert.equal(t.rows[0]?.charge.yours.oz, 32);
    assert.equal(t.rows[0]?.charge.theirs.oz, 480);
  }
});

test("read USD in either position and refuse unreadable or foreign amounts", () => {
  const t = readTable(
    [
      `${header},Amount`,
      ...["USD 4.50", "4.50 USD", "€4.50", "CAD 4.50", "4.505", "unknown"].map((amount) => `9,8x6x2,30,${amount}`),
    ].join("\n"),
    context,
  );
  assert.deepEqual(
    t.rows.map((r) => r.charge.cents),
    [450, 450],
  );
  assert.equal(t.refused.length, 4);
});

test("keep the written day in timestamps, month names and unambiguous day-first dates", () => {
  const t = readTable(
    [
      `${header},Date`,
      ...[
        "2026-11-01 10:22",
        "2026-11-01T23:22:00-04:00",
        '"Nov 1, 2026"',
        "1 Nov 2026",
        "25/11/2026",
        "unreadable",
      ].map((date) => `9,8x6x2,30,${date}`),
    ].join("\n"),
    context,
  );
  assert.deepEqual(
    t.rows.map((r) => r.charge.noticed),
    ["2026-11-01", "2026-11-01", "2026-11-01", "2026-11-01", "2026-11-25", null],
  );
});

test("use carriers named in services and refuse unsupported carriers", () => {
  const t = readTable(`${header},Service\n9,8x6x2,30,UPS Ground\n9,8x6x2,30,FedEx Home Delivery`, context);
  assert.deepEqual(
    t.rows.map((r) => r.charge.carrier),
    ["ups", "fedex"],
  );
  const named = readTable(`${header},Carrier\n9,8x6x2,30,DHL\n9,8x6x2,30,United Parcel Service`, context);
  assert.equal(named.refused[0]?.line, 2);
  assert.equal(named.rows[0]?.charge.carrier, "ups");
});

test("a partial or unreadable measured size cannot disappear behind a weight", () => {
  const t = readTable(
    `${header},Billed length,Billed width,Billed height\n9,8x6x2,30,96,16,\n9,8x6x2,30,ninety,16,15\n9,8x6x2,30,,,`,
    context,
  );
  assert.deepEqual(
    t.refused.map((r) => r.line),
    [2, 3],
  );
  assert.equal(t.rows[0]?.line, 4);
});

test("a currency column or header cannot turn a foreign charge into dollars", () => {
  const table = readTable(`${header},Amount,Currency\n9,8x6x2,30,4.50,EUR\n9,8x6x2,30,4.50,USD`, context);
  assert.deepEqual(
    table.rows.map((r) => r.line),
    [3],
  );
  assert.equal(table.refused[0]?.line, 2);
  assert.equal(readTable(`${header},Amount (CHF)\n9,8x6x2,30,4.50`, context).refused.length, 1);
});

test("the clearer of two similar columns wins, whichever comes first", () => {
  const heads = ["Weight", "Size", "Actual weight", "Billed weight", "Shipping charge", "Adjustment amount"];
  const cells = ["9 oz", "8x6x4", "9 oz", "30 lb", "7.80", "360.00"];
  for (const order of [heads, heads.toReversed()]) {
    const table = readTable(
      [order, order.map((head) => cells[heads.indexOf(head)])].map((r) => r.join("\t")).join("\n"),
      context,
    );
    assert.equal(table.rows[0]?.charge.theirs.oz, 480);
    assert.equal(table.rows[0]?.charge.cents, 36000);
    assert.deepEqual(new Set(table.ignored), new Set(["Actual weight", "Shipping charge"]));
  }
});

test("a header after a report title is found, and a total row is no parcel", () => {
  const table = readTable(
    "Report\nFrom December 1\n\nWeight,Size,Billed weight,Amount\n9 oz,8x6x4,30 lb,7.80\nGrand total,1x1x1,30 lb,7.80",
    context,
  );
  assert.equal(table.rows.length, 1);
  assert.match(table.refused.at(-1)!.reason, /total/);
});

test("pounds and ounces come from the same weight in any column order", () => {
  const heads = ["Billed weight (lb)", "Actual weight (oz)", "Billed weight (oz)", "Actual weight (lb)"];
  const cells = ["2", "10", "0", "0"];
  for (const order of [
    [0, 1, 2, 3],
    [3, 2, 1, 0],
    [1, 0, 3, 2],
    [2, 1, 0, 3],
  ]) {
    const text = `Weight,Size,${order.map((i) => heads[i])},Amount\n1 lb,8x6x2,${order.map((i) => cells[i])},5`;
    assert.equal(readTable(text, context).rows[0]?.charge.theirs.oz, 32);
  }
});

test("a cost next to the adjustment is not the adjustment", () => {
  for (const other of ["Additional insurance", "Additional handling", "Adjustment tax", "Adjustment description"]) {
    const text = `Weight,Size,Billed weight,${other},Adjustment amount\n1 lb,8x6x2,2 lb,1.25,50`;
    assert.equal(readTable(text, context).rows[0]?.charge.cents, 5000);
  }
});

test("a weight written in whole grams lands on the ounce it was rounded from", () => {
  for (const billed of ["1361 g", "1360.78 g", "1.361 kg"]) {
    const table = readTable(`Weight,Size,Billed weight\n2 lb,4x2x2,${billed}`, context);
    assert.equal(table.rows[0]?.charge.theirs.oz, 48);
  }
});
