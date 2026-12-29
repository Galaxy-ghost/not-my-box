import assert from "node:assert/strict";
import test from "node:test";
import { examples } from "../src/page/examples.ts";
import { readSentences, type Sentences, sentences } from "../src/page/form.ts";

const charges = examples("2026-12-29");

test("sentences preserve weights, sizes, charges and absent readings", () => {
  for (const charge of [...Object.values(charges), { ...charges.fifty, theirs: { oz: null, sides: null } }]) {
    const { shipped, today, noticed, evidence, source, service } = charge;
    for (const unit of ["oz", "lb"] as const) {
      const form = sentences(charge, unit, "lb");
      assert.deepEqual(readSentences(form, { shipped, today, noticed, evidence, source, service }), charge);
    }
  }
});

test("an unfinished carrier size never supplies invented measurements", () => {
  const form = sentences(charges.copper, "oz", "lb");
  form.readSize[0] = "7";
  assert.equal(readSentences(form, charges.copper), null);
});

test("commas separate groups of three digits only", () => {
  const form = sentences(charges.copper, "oz", "lb");
  assert.equal(readSentences({ ...form, fee: "1,875" }, charges.copper)?.cents, 187500);
  assert.equal(readSentences({ ...form, weight: "1,875.5" }, charges.copper)?.yours.oz, 1875.5);
  for (const fee of ["1,87", "1234,567", "1.8,75", ",875", "1,"]) {
    assert.equal(readSentences({ ...form, fee }, charges.copper), null);
  }
});

test("both parcels allow up to 1,000 inches per side and 10,000 pounds", () => {
  const form = sentences(charges.copper, "oz", "lb");
  form.size = form.readSize = ["1,000", "1000", "1000"];
  form.weight = "160,000";
  form.readWeight = "10,000";
  assert.ok(readSentences(form, charges.copper));
  const changes: Partial<Sentences>[] = [
    { weight: "160001" },
    { readWeight: "10000.01" },
    { size: ["1", "1001", "1"] },
    { readSize: ["999999999", "1", "1"] },
  ];
  for (const change of changes) {
    assert.equal(readSentences({ ...form, ...change }, charges.copper), null);
  }
});
