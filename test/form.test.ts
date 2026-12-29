import assert from "node:assert/strict";
import test from "node:test";
import { examples } from "../src/page/examples.ts";
import { readSentences, sentences } from "../src/page/form.ts";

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
