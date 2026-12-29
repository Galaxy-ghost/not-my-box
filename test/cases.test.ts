import assert from "node:assert/strict";
import test from "node:test";
import { rule } from "../src/engine/rule.ts";
import type { Charge, Sides } from "../src/engine/types.ts";
import data from "./cases.json" with { type: "json" };

function sides(values: number[]): Sides {
  assert.equal(values.length, 3);
  return [values[0]!, values[1]!, values[2]!];
}

// The posts give December 2026, but no exact ship or notice dates.
const noticed = "2026-12-29";

for (const c of data.cases) {
  test(c.id, () => {
    const charge: Charge = {
      carrier: c.carrier as Charge["carrier"],
      source: c.via as Charge["source"],
      service: (c.service ?? null) as Charge["service"],
      yours: { oz: c.yours.oz, sides: sides(c.yours.in), shape: c.yours.shape as Charge["yours"]["shape"] },
      theirs: { oz: c.theirs.oz ?? null, sides: c.theirs.in ? sides(c.theirs.in) : null },
      cents: c.cents,
      shipped: null,
      noticed,
      today: noticed,
      evidence: [],
    };
    const result = rule(charge);
    const ids = result.findings.map((f) => f.id);
    for (const id of c.expect.has)
      assert.ok(
        ids.some((got) => got === id),
        `missing ${id}`,
      );
    for (const id of c.expect.not) assert.ok(!ids.some((got) => got === id), `unexpected ${id}`);
    if (c.expect.gcm3) {
      assert.ok(result.gcm3 !== null);
      assert.ok(result.gcm3 >= c.expect.gcm3[0]! && result.gcm3 <= c.expect.gcm3[1]!);
    }
    assert.equal(result.verdict, c.expect.ruling);
  });
}
