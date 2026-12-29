import assert from "node:assert/strict";
import test from "node:test";
import { examples } from "../src/page/examples.ts";
import { routeWords } from "../src/words/route.ts";

const charge = examples("2026-12-29").fifty;
test("USPS counts 60 calendar days from notification across the year boundary", () => {
  const result = routeWords(charge);
  assert.equal(result.deadline, "2027-02-27");
  assert.match(result.due!, /February 27, 2027/);
});
test("Shopify has no confirmed deadline or destination", () => {
  const result = routeWords({ ...charge, source: "shopify" });
  assert.equal(result.deadline, null);
  assert.match(result.unknown!, /could not confirm.*where to send it.*deadline/);
});

test("examples retain the original notice date even next year", () => {
  const later = examples("2027-05-01").fifty;
  assert.equal(later.noticed, "2026-12-29");
  assert.equal(routeWords(later).deadline, "2027-02-27");
});

test("shipping date alone never starts the dispute deadline", () => {
  const result = routeWords({ ...charge, shipped: "2026-12-20", noticed: null });
  assert.equal(result.due, null);
  assert.equal(result.deadline, null);
});
