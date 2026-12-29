import assert from "node:assert/strict";
import test from "node:test";
import { disputeRoute, disputeText } from "../src/engine/dispute.ts";
import { feeName } from "../src/engine/fees.ts";
import { rule } from "../src/engine/rule.ts";
import { feeKey, fees, lookup } from "../src/engine/rules.ts";
import type { Charge, FindingId } from "../src/engine/types.ts";

const ground: Charge = {
  carrier: "usps",
  source: "ebay",
  service: "ground-advantage",
  yours: { oz: 16, sides: [8, 6, 2], shape: "box" },
  theirs: { oz: 32, sides: null },
  cents: null,
  shipped: null,
  noticed: "2026-12-29",
  today: "2027-01-20",
  evidence: [],
};

function finding(charge: Charge, id: FindingId) {
  return rule(charge).findings.find((f) => f.id === id);
}

test("a whole pound stays there, the next fraction goes up", () => {
  assert.equal(finding(ground, "rounding"), undefined);
  assert.equal(finding({ ...ground, theirs: { oz: 16, sides: null } }, "rounding")?.strength, "proof");
  assert.equal(finding({ ...ground, yours: { ...ground.yours, oz: 16.01 } }, "rounding")?.strength, "proof");
});

test("Ground Advantage rounds to the next listed ounce step, including the 15.999 oz tier", () => {
  for (const [oz, billed] of [
    [4, 4],
    [4.01, 8],
    [12.1, 15.999],
  ] as const) {
    assert.equal(
      finding({ ...ground, yours: { ...ground.yours, oz }, theirs: { oz: billed, sides: null } }, "rounding")?.strength,
      "proof",
    );
  }
});

test("exactly 1728 cubic inches is exempt, but rounding each side up can cross the threshold", () => {
  const cube: Charge = {
    ...ground,
    yours: { ...ground.yours, sides: [12, 12, 12] },
    theirs: { oz: 13 * 16, sides: null },
  };
  assert.equal(finding(cube, "dimensional"), undefined);
  const larger: Charge = {
    ...cube,
    yours: { ...cube.yours, sides: [12.01, 12, 12] },
    theirs: { oz: 14 * 16, sides: null },
  };
  assert.equal(rule(larger).verdict, "pay");
  assert.equal(finding(larger, "density"), undefined);
  assert.equal(finding(larger, "no-route"), undefined);
});

test("the longest side plus girth may equal the limit", () => {
  const atLimit: Charge = { ...ground, theirs: { oz: null, sides: [10, 50, 30] } };
  assert.equal(finding(atLimit, "over-limit"), undefined);
  const over = finding({ ...atLimit, theirs: { oz: null, sides: [10, 51, 30] } }, "over-limit");
  assert.ok(over?.id === "over-limit");
  assert.equal(over.kind, "length-plus-girth");
  assert.equal(over.read, 131);
  assert.equal(over.limit, 130);
});

test("a diagonal fit remains possible even when the longest recorded side is shorter", () => {
  const thin: Charge = {
    ...ground,
    yours: { ...ground.yours, sides: [1, 1, 10] },
    theirs: { oz: null, sides: [8, 6, 1] },
  };
  assert.equal(finding(thin, "cannot-contain"), undefined);
  const short = finding({ ...thin, theirs: { oz: null, sides: [8, 5, 1] } }, "cannot-contain");
  assert.ok(short?.id === "cannot-contain" && short.by === "diagonal");
  const narrow = finding({ ...thin, theirs: { oz: null, sides: [11, 1, 0.5] } }, "cannot-contain");
  assert.ok(narrow?.id === "cannot-contain" && narrow.by === "volume");
});

test("a lead fishing weight can be dense and still have a fair rounded charge", () => {
  const lead: Charge = {
    ...ground,
    yours: { oz: 15, sides: [2, 2, 1], shape: "box" },
    theirs: { oz: 15.999, sides: null },
  };
  assert.equal(finding(lead, "density")?.strength, "strong");
  const result = rule(lead);
  assert.equal(result.verdict, "pay");
  assert.equal(disputeText(lead, result), null);
});

test("FedEx changes its dimension minimum on January 18, with ship date taking precedence", () => {
  const box: Charge = {
    ...ground,
    carrier: "fedex",
    service: null,
    yours: { ...ground.yours, sides: [49, 2, 2] },
    theirs: { oz: 40 * 16, sides: null },
    shipped: "2027-01-17",
    noticed: "2027-01-18",
  };
  assert.equal(finding(box, "minimum-weight")?.side, "theirs");
  const later = { ...box, shipped: null };
  assert.equal(finding(later, "minimum-weight"), undefined);
  assert.equal(finding({ ...later, theirs: { oz: 50 * 16, sides: null } }, "minimum-weight")?.side, "theirs");
});

test("UPS labels use the stricter published divisor, except the ones Pirate Ship sells", () => {
  const ups: Charge = {
    ...ground,
    carrier: "ups",
    service: null,
    yours: { ...ground.yours, sides: [20, 12, 10] },
    theirs: { oz: 18 * 16, sides: null },
  };
  assert.equal(rule(ups).verdict, "pay", "2400 / 139 rounds up to 18 lb");
  assert.equal(finding({ ...ups, source: "pirateship" }, "dimensional"), undefined);
  assert.equal(rule({ ...ups, source: "pirateship", theirs: { oz: 15 * 16, sides: null } }).verdict, "pay");
});

test("a minimum billable weight is no evidence of density", () => {
  const small: Charge = {
    ...ground,
    carrier: "fedex",
    service: null,
    yours: { oz: 9, sides: [8, 6, 2], shape: "box" },
    theirs: { oz: 40 * 16, sides: null },
  };
  assert.equal(finding(small, "minimum-weight")?.side, "note");
  assert.equal(finding(small, "density"), undefined);
  assert.equal(rule(small).verdict, "dispute");
});

test("conflicting Priority Mail tube rules cannot establish a dimensional charge", () => {
  const tube: Charge = {
    ...ground,
    service: "priority",
    yours: { oz: 16, sides: [30, 10, 10], shape: "tube" },
    theirs: { oz: 15 * 16, sides: null },
  };
  const result = rule(tube);
  assert.ok(result.notChecked.some((s) => s.check === "dimensional" && s.missing.endsWith(".divisor_nonrectangular")));
  assert.equal(result.verdict, "ask");
  assert.equal(rule({ ...tube, service: "ground-advantage", theirs: { oz: 17 * 16, sides: null } }).verdict, "pay");
});

test("expired fees stay unknown, even if today has a different price", () => {
  const path = "usps.ground_advantage_commercial.flat_fees.hazmat_noncompliance";
  assert.equal(lookup(path, "2027-01-16"), 50);
  assert.equal(lookup(path, "2027-01-17"), null);
  assert.equal(lookup(path, null), null);
  const charge = { ...ground, noticed: "2027-01-17", cents: 5000, theirs: { oz: null, sides: null } };
  assert.ok(rule(charge).notChecked.some((s) => s.check === "flat-fee" && s.missing === path));
  assert.equal(finding(charge, "flat-fee"), undefined);
});

test("a fair size and an unexplained weight lead to a weight dispute with selected evidence only", () => {
  const mixed: Charge = { ...ground, theirs: { oz: 80, sides: [2, 9, 6] }, evidence: ["receipt", "scalePhoto"] };
  const result = rule(mixed);
  assert.equal(result.verdict, "dispute");
  assert.equal(result.fair, "size");
  const text = disputeText(mixed, result);
  assert.ok(text);
  assert.match(text, /receipt/);
  assert.match(text, /scale/);
  assert.doesNotMatch(text, /earlier shipment|photo showing|—|!/);
  assert.equal(disputeRoute(mixed)?.link, "https://apvdisputes.usps.com");
  assert.equal(disputeRoute(mixed)?.deadline, 60);
});

test("hints only prompt a request for another reading", () => {
  const charge: Charge = {
    ...ground,
    yours: { ...ground.yours, oz: 0.5 },
    theirs: { oz: 8, sides: null },
    service: "priority",
  };
  assert.equal(finding(charge, "slip")?.strength, "hint");
  const result = rule(charge);
  assert.equal(result.verdict, "ask");
  const request = disputeText(charge, result);
  assert.ok(request);
  assert.match(request, /scan image and a second reading/);
  assert.doesNotMatch(request, /0.5|8 oz|slip|neighbour/);
});

test("matching sides in a different order still count as fair in a weight dispute", () => {
  const charge: Charge = { ...ground, theirs: { oz: 80, sides: [2, 8, 6] } };
  const result = rule(charge);
  assert.equal(result.verdict, "dispute");
  assert.equal(result.fair, "size");
});

test("a disputed size does not reopen a weight explained by rounding", () => {
  const charge: Charge = {
    ...ground,
    yours: { oz: 15, sides: [2, 2, 1], shape: "box" },
    theirs: { oz: 15.999, sides: [1, 1, 1] },
  };
  const result = rule(charge);
  assert.equal(result.verdict, "dispute");
  assert.equal(result.fair, "weight");
  const text = disputeText(charge, result);
  assert.ok(text);
  assert.match(text, /diagonal/);
  assert.doesNotMatch(text, /denser/);
});

test("every flat fee has a name a seller can read", () => {
  for (const paths of Object.values(fees)) for (const path of paths) assert.ok(feeName(feeKey(path)));
});

test("the $50 question names the fee and leaves the contents for the seller to state", () => {
  const charge: Charge = { ...ground, theirs: { oz: 15.52, sides: null }, cents: 5000 };
  const result = rule(charge);
  assert.equal(result.verdict, "different-question");
  const text = disputeText(charge, result);
  assert.ok(text);
  assert.match(text, /hazmat noncompliance fee/);
  assert.match(text, /\[what was inside\]/);
});

test("a UPS weight far above what the box can be billed at is a dispute", () => {
  const charge: Charge = {
    ...ground,
    carrier: "ups",
    service: null,
    yours: { oz: 48, sides: [14, 10, 6], shape: "box" },
    theirs: { oz: 960, sides: null },
  };
  assert.equal(rule(charge).verdict, "dispute");
});
