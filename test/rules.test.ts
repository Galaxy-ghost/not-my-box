import assert from "node:assert/strict";
import test from "node:test";
import { disputeRoute, disputeText } from "../src/engine/dispute.ts";
import { feeName } from "../src/engine/fees.ts";
import { rule } from "../src/engine/rule.ts";
import { feeKey, fees, lookup, ruleDate } from "../src/engine/rules.ts";
import type { Charge, FindingId } from "../src/engine/types.ts";
import * as routes from "../src/words/route.ts";
import * as words from "../src/words/verdict.ts";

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
  const short = finding({ ...thin, theirs: { oz: null, sides: [7, 5, 1] } }, "cannot-contain");
  assert.ok(short?.id === "cannot-contain" && short.by === "diagonal");
  const narrow = finding({ ...thin, theirs: { oz: null, sides: [11, 1, 0.5] } }, "cannot-contain");
  assert.ok(narrow?.id === "cannot-contain" && narrow.by === "volume");
});

test("a dense item already above the comparison block still needs an explanation", () => {
  const lead: Charge = {
    ...ground,
    yours: { oz: 15, sides: [2, 2, 1], shape: "box" },
    theirs: { oz: 15.999, sides: null },
  };
  assert.equal(finding(lead, "density"), undefined);
  const result = rule(lead);
  assert.equal(result.verdict, "ask");
  assert.match(disputeText(lead, result)!, /weight on the label/);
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
  assert.doesNotMatch(request, /0.5|8 oz|slip/);
});

test("matching sides in a different order still count as fair in a weight dispute", () => {
  const charge: Charge = { ...ground, theirs: { oz: 80, sides: [2, 8, 6] } };
  const result = rule(charge);
  assert.equal(result.verdict, "dispute");
  assert.equal(result.fair, "size");
});

test("a size read too small is no dispute when the billed weight is only rounded", () => {
  for (const theirs of [
    { oz: 32, sides: [11, 8, 4] as const },
    { oz: 15.999, sides: [11, 8, 4] as const },
  ]) {
    const charge: Charge = { ...ground, yours: { oz: theirs.oz - 0.9, sides: [12, 9, 4], shape: "box" }, theirs };
    assert.equal(rule(charge).verdict, "ask");
    assert.equal(resultFor(charge).headline, "Ask what it was for.");
  }
});

test("one weight step above the scale is a question, two are a dispute", () => {
  const charge = (oz: number): Charge => ({
    ...ground,
    yours: { oz: 32, sides: [10, 8, 4], shape: "box" },
    theirs: { oz, sides: null },
  });
  assert.equal(rule(charge(48)).verdict, "ask");
  assert.equal(rule(charge(64)).verdict, "dispute");
});

test("a fair size that costs the same does not explain a charge", () => {
  const charge: Charge = {
    ...ground,
    yours: { oz: 30, sides: [10.2, 7.7, 3.1], shape: "box" },
    theirs: { oz: null, sides: [11, 8, 4] },
    cents: 36000,
  };
  assert.equal(rule(charge).verdict, "ask");
  assert.match(resultFor(charge).why, /does not change the billed weight/);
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

const cube: Charge = {
  ...ground,
  yours: { oz: 32, sides: [12, 12, 12], shape: "box" },
  theirs: { oz: 256, sides: null },
};
function resultFor(c: Charge) {
  const ruling = rule(c);
  return { ...ruling, ...words.verdictWords(c, ruling), letter: disputeText(c, ruling) };
}

test("a missing size can explain 16 lb without proving it", () => {
  const result = resultFor(cube);
  assert.equal(result.verdict, "ask");
  assert.equal(
    result.why,
    "16 lb is what a 13 × 13 × 13 box costs, an inch more on each side. Ask which size they read.",
  );
  const possible = finding(cube, "possible-size");
  assert.ok(possible?.id === "possible-size");
  assert.deepEqual(possible.sides, [13, 13, 13]);
  assert.equal(possible.pounds, 16);
  assert.equal(possible.side, "note");
  assert.equal(finding(cube, "no-route"), undefined);
  assert.equal(resultFor({ ...cube, theirs: { oz: 224, sides: null } }).verdict, "ask");
  const above = resultFor({ ...cube, theirs: { oz: 288, sides: null } });
  assert.equal(above.verdict, "dispute");
  for (const text of [above.why, above.letter]) assert.match(text!, /16 lb.*even with an inch added to every side/);
  const fair: Charge = { ...cube, theirs: { oz: 288, sides: [13, 12, 12] } };
  const ceiling = finding(fair, "no-route");
  assert.ok(ceiling?.id === "no-route" && ceiling.ceilingOz === 224);
  assert.doesNotMatch(resultFor(fair).letter!, /inch added/);
});

test("fair sides can trigger a handling minimum, even when the notice omits the size", () => {
  for (const carrier of ["ups", "fedex"] as const) {
    const c: Charge = {
      ...ground,
      carrier,
      service: null,
      yours: { ...ground.yours, oz: 80, sides: [48, 6, 6] },
      theirs: { oz: 640, sides: [49, 7, 7] },
    };
    const result = resultFor(c);
    assert.equal(result.headline, "They are probably right.");
    assert.match(result.why, /40 lb/);
    assert.equal(finding(c, "no-route"), undefined);
    const hidden = { ...c, theirs: { oz: 640, sides: null } };
    assert.equal(resultFor(hidden).verdict, "ask");
    assert.equal(finding(hidden, "possible-size")?.side, "note");
  }
});

test("limits ignore fair dimensions and limits the seller already exceeded", () => {
  const c: Charge = {
    ...ground,
    yours: { ...ground.yours, sides: [40, 22, 22] },
    theirs: { oz: null, sides: [41, 23, 23] },
  };
  assert.equal(finding(c, "over-limit"), undefined);
  assert.equal(rule(c).notChecked.length, 0);
  assert.equal(
    finding({ ...c, service: "priority", theirs: { oz: null, sides: [50, 30, 30] } }, "over-limit"),
    undefined,
  );
  assert.equal(
    finding(
      { ...c, carrier: "ups", yours: { ...c.yours, sides: [109, 5, 5] }, theirs: { oz: null, sides: [115, 5, 5] } },
      "over-limit",
    ),
    undefined,
  );
  assert.equal(
    finding({ ...ground, yours: { ...ground.yours, oz: 1136 }, theirs: { oz: 1152, sides: null } }, "over-limit"),
    undefined,
  );
});

test("rounding fractional sides to whole inches is proof", () => {
  const c: Charge = {
    ...ground,
    carrier: "fedex",
    service: null,
    yours: { ...ground.yours, sides: [11.5, 8.5, 3.5] },
    theirs: { oz: 64, sides: [12, 9, 4] },
  };
  assert.equal(finding(c, "outer-size")?.strength, "proof");
  assert.equal(resultFor(c).headline, "Pay it.");
  assert.doesNotMatch(resultFor(c).why, /contest/i);
  assert.equal(resultFor({ ...c, theirs: { oz: null, sides: [13, 10, 5] } }).headline, "They are probably right.");
  const advice = words.nextTimeWords(c, rule(c));
  assert.match(
    advice,
    /12 × 9 × 4.*4 lb.*If your label already said this, the extra charge is for something else. Ask what\./,
  );
  assert.doesNotMatch(advice, /rates/);
  assert.match(
    words.nextTimeWords({ ...c, cents: 300 }, rule({ ...c, cents: 300 })),
    /This page checks weight and size. It does not know your rates\.$/,
  );
});

test("rounding can explain the step but cannot explain an adjustment", () => {
  for (const [carrier, service, oz] of [
    ["usps", "ground-advantage", 15.999],
    ["usps", "ground-advantage", 16],
    ["usps", "priority", 16],
    ["fedex", null, 16],
  ] as const) {
    const c: Charge = { ...ground, carrier, service, yours: { ...ground.yours, oz: 14 }, theirs: { oz, sides: null } };
    const result = resultFor(c);
    assert.equal(result.verdict, "ask");
    assert.equal(result.headline, "Ask what it was for.");
    assert.equal(
      result.why,
      "1 lb is the right step for 14 oz. If your label said 14 oz, you already paid for it. Ask what the extra charge is for.",
    );
    assert.match(result.letter!, /My label said \[weight on the label\]\./);
  }
});

test("an exact applicable fee takes priority over an explained size or weight", () => {
  for (const theirs of [
    { oz: 256, sides: [13, 13, 13] as const },
    { oz: null, sides: [13, 13, 13] as const },
    { oz: 32, sides: null },
  ]) {
    const result = resultFor({ ...cube, theirs, cents: 5000 });
    assert.equal(result.verdict, "different-question");
    assert.match(result.why, /hazmat/);
  }
  const only = { ...ground, theirs: { oz: null, sides: null }, cents: 300 };
  assert.equal(
    resultFor(only).why,
    "You have not typed what they read, and the amount matches no fee we know. Ask which weight and size they used.",
  );
});

test("fees require compatible length, volume, weight or handling on either side", () => {
  for (const [carrier, cents, sides] of [
    ["usps", 300, [23, 6, 2]],
    ["usps", 300, [13, 12, 12]],
    ["usps", 450, [24, 6, 2]],
    ["usps", 1000, [31, 6, 2]],
    ["usps", 2100, [20, 18, 10]],
    ["fedex", 2950, [49, 6, 6]],
    ["fedex", 25500, [97, 6, 6]],
    ["ups", 875, [49, 6, 6]],
    ["fedex", 187500, [109, 6, 6]],
  ] as const) {
    const c: Charge = { ...ground, carrier, cents, theirs: { oz: null, sides: null } };
    assert.equal(finding(c, "flat-fee"), undefined, String(cents));
    assert.ok(finding({ ...c, yours: { ...c.yours, sides } }, "flat-fee"), String(cents));
    assert.ok(finding({ ...c, theirs: { oz: null, sides } }, "flat-fee"), String(cents));
  }
  assert.equal(finding({ ...ground, cents: 4600, carrier: "fedex" }, "flat-fee"), undefined);
  assert.ok(finding({ ...ground, cents: 4600, carrier: "fedex", theirs: { oz: 816, sides: null } }, "flat-fee"));
  assert.equal(
    finding({ ...ground, cents: 450, yours: { ...ground.yours, sides: [31, 6, 2] } }, "flat-fee"),
    undefined,
  );
});

test("a smaller reading needs a real gap and an impossible weight to support a dispute", () => {
  const small: Charge = {
    ...ground,
    yours: { ...ground.yours, sides: [10, 10, 10] },
    theirs: { oz: null, sides: [10, 10, 8] },
  };
  assert.equal(resultFor(small).verdict, "ask");
  assert.equal(
    resultFor(small).why,
    "The size they read is smaller than yours, which cannot raise the price. Ask what the charge is for.",
  );
  assert.equal(finding({ ...small, theirs: { oz: null, sides: [10, 10, 8.5] } }, "cannot-contain"), undefined);
  const heavy: Charge = { ...small, theirs: { oz: 20, sides: [10, 10, 8] } };
  assert.equal(finding(heavy, "cannot-contain")?.strength, "strong");
  assert.equal(rule(heavy).verdict, "ask");
  assert.equal(rule({ ...heavy, theirs: { ...heavy.theirs, oz: 960 } }).verdict, "dispute");
  for (const shape of ["mailer", "tube"] as const) {
    const c = { ...heavy, yours: { ...heavy.yours, shape } };
    assert.equal(finding(c, "cannot-contain")?.strength, "hint");
    assert.equal(rule(c).verdict, "ask");
  }
  assert.equal(
    finding(
      { ...ground, yours: { ...ground.yours, sides: [10, 1, 1] }, theirs: { oz: null, sides: [8, 5, 1] } },
      "cannot-contain",
    ),
    undefined,
  );
});

test("UPS account and air assumptions qualify dimensional explanations", () => {
  for (const source of ["ebay", "etsy", "shopify", "shippo", "carrier"] as const) {
    const c: Charge = { ...cube, carrier: "ups", service: null, source, theirs: { oz: 208, sides: null } };
    assert.equal(finding(c, "dimensional")?.strength, "strong");
    assert.equal(resultFor(c).headline, "They are probably right.");
    assert.match(resultFor(c).why, /139.*divisor.*account.*differ/i);
  }
  const air: Charge = {
    ...cube,
    carrier: "ups",
    service: null,
    source: "pirateship",
    yours: { ...cube.yours, sides: [12, 12, 6] },
    theirs: { oz: 96, sides: null },
  };
  assert.equal(finding(air, "dimensional")?.strength, "strong");
  assert.match(resultFor(air).why, /if it went by air/);
  assert.equal(resultFor(air).headline, "They are probably right.");
  assert.equal(rule({ ...air, theirs: { oz: 112, sides: null } }).verdict, "ask");
});

test("density excludes tiny blocks and parcels already heavier than the block", () => {
  for (const [oz, sides, billed] of [
    [0.1, [1, 1, 0.01], 1],
    [82, [4, 4, 2], 112],
  ] as const) {
    assert.equal(
      finding({ ...ground, yours: { ...ground.yours, oz, sides }, theirs: { oz: billed, sides: null } }, "density"),
      undefined,
    );
  }
});

test("missing dates use today's rules without starting a deadline", () => {
  const undated = { ...ground, noticed: null };
  assert.equal(ruleDate(undated), ground.today);
  assert.equal(routes.routeWords(undated).deadline, null);
  assert.equal(ruleDate(ground), ground.noticed);
  assert.equal(ruleDate({ ...ground, shipped: "2026-10-31" }), "2026-10-31");
  assert.match(routes.scopeWords("fedex"), /FedEx Ground and Home Delivery.*US/);
  assert.match(routes.scopeWords("usps"), /Ground Advantage.*Priority Mail/);
  assert.match(routes.scopeWords("ups"), /UPS.*Pirate Ship/);
  const skipped = routes.skippedRules([
    { check: "minimum-weight", missing: "fedex.flat_fees.oversize.weight_over" },
    { check: "dimensional", missing: "usps.priority_mail_commercial.dimensional_weight.divisor_nonrectangular" },
  ]);
  assert.match(skipped[0]!, /oversize.*weight/i);
  assert.match(skipped[1]!, /Priority Mail.*divisor/i);
});

test("a possible UPS size keeps the rate or air qualification when no size was read", () => {
  const c: Charge = { ...cube, carrier: "ups", service: null, theirs: { oz: 256, sides: null } };
  assert.match(resultFor(c).why, /divisor.*account.*differ/i);
  const air: Charge = {
    ...c,
    source: "pirateship",
    yours: { ...c.yours, sides: [10, 10, 10] },
    theirs: { oz: 144, sides: null },
  };
  assert.match(resultFor(air).why, /if it went by air/);
});

test("USPS does not skip a separate length check on an oversized reading", () => {
  for (const service of ["ground-advantage", "priority"] as const) {
    const result = rule({ ...ground, service, theirs: { oz: null, sides: [96, 16, 15] } });
    assert.equal(result.verdict, "dispute");
    assert.deepEqual(result.notChecked, []);
  }
});

test("a lower billed weight cannot justify an extra charge even if it matches a size or a minimum", () => {
  for (const [sides, oz] of [
    [[8, 6, 2], 16],
    [[49, 6, 6], 640],
  ] as const) {
    const result = resultFor({
      ...ground,
      carrier: "fedex",
      service: null,
      yours: { ...ground.yours, oz: 800, sides },
      theirs: { oz, sides: null },
    });
    assert.equal(result.verdict, "ask");
    assert.match(result.why, /or less/);
  }
});

test("a reading smaller than the parcel is a dispute only beside an impossible weight", () => {
  const charge = (sides: [number, number, number], theirs: Charge["theirs"]): Charge => ({
    ...ground,
    carrier: "fedex",
    service: null,
    yours: { oz: 32, sides, shape: "box" },
    theirs,
  });
  assert.equal(rule(charge([7, 5, 3], { oz: 48, sides: [6, 4, 3] })).verdict, "ask");
  assert.equal(rule(charge([14, 10, 6], { oz: 80, sides: [11, 10, 6] })).verdict, "ask");
  assert.equal(rule(charge([7, 5, 3], { oz: 480, sides: [6, 4, 3] })).verdict, "dispute");
  assert.equal(rule(charge([30, 3, 3], { oz: null, sides: [12, 12, 12] })).verdict, "dispute");
});
