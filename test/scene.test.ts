import assert from "node:assert/strict";
import test from "node:test";
import { rule, sortCharge } from "../src/engine/rule.ts";
import { gramsPerOunce } from "../src/engine/units.ts";
import { examples } from "../src/page/examples.ts";
import { boxes, Motion } from "../src/sea/motion.ts";
import { description, layers, projection, scene, volume } from "../src/sea/scene.ts";

const cases = examples("2026-12-29");
const desktop = {
  unit: "oz" as const,
  readUnit: "lb" as const,
  width: 1440,
  height: 900,
  formBottom: 165,
  ruleWidth: 700,
  ruleHeight: 260,
};
const phone = {
  unit: "oz" as const,
  readUnit: "lb" as const,
  width: 390,
  height: 844,
  formBottom: 196,
  ruleWidth: 350,
  ruleHeight: 240,
};

for (const [index, layer] of layers.entries()) {
  if (!index) continue;
  test(`a reading half way to ${layer.name} displaces half a box there`, () => {
    const density = (layers[index - 1]!.gcm3 + layer.gcm3) / 2;
    const charge = {
      ...cases.copper,
      theirs: { oz: (density * volume(cases.copper.yours.sides)) / gramsPerOunce, sides: null },
    };
    const target = scene(charge, rule(charge), desktop);
    const motion = new Motion(target);
    motion.open();
    for (let frame = 0; frame < 360; frame++) motion.step(1 / 60);
    const expected = target.tops[index]! + (target.theirs[2] * target.scale) / 2;
    assert.ok(Math.abs(motion.pose.bottom - expected) < 0.1);
  });
}

for (const [name, example] of Object.entries(cases)) {
  for (const viewport of [desktop, phone]) {
    test(`${name} at ${viewport.width}px leaves room for the words`, () => {
      const charge = sortCharge(example);
      const view =
        viewport === desktop
          ? desktop
          : { ...phone, formBottom: name === "copper" ? 196 : 268, ruleHeight: name === "right" ? 370 : 260 };
      const target = scene(charge, rule(charge), view);
      const [own, read, outline] = boxes(new Motion(target));
      assert.ok(target.ruleTop + view.ruleHeight <= view.height);
      for (const box of [own, read, outline]) {
        const roof = box.center[1] - box.height - (box.center[2] + box.depth) * projection;
        assert.ok(roof - 34 >= view.formBottom);
        assert.ok(
          box.center[1] + box.height <= target.ruleTop ||
            box.center[0] - box.width >= target.margin + view.ruleWidth ||
            roof - 34 >= target.ruleTop + view.ruleHeight,
        );
      }
    });
  }
}

test("copy takes the reading up through the layers and lets it sink back", () => {
  const target = scene(cases.copper, rule(cases.copper), desktop);
  const motion = new Motion(target);
  const start = motion.pose.bottom;
  motion.knockBack();
  for (let frame = 0; frame < 120; frame++) motion.step(1 / 60);
  assert.ok(motion.pose.bottom < target.tops[2]!);
  for (let frame = 0; frame < 360; frame++) motion.step(1 / 60);
  assert.ok(Math.abs(motion.pose.bottom - start) < 0.1);
});

test("the copy rebound clears the phone form even at its peak", () => {
  const motion = new Motion(scene(cases.copper, rule(cases.copper), phone));
  motion.knockBack();
  for (let frame = 0; frame < 120; frame++) {
    motion.step(1 / 60);
    const [, read] = boxes(motion);
    const roof = read.center[1] - read.height - (read.center[2] + read.depth) * projection;
    assert.ok(roof >= phone.formBottom);
  }
});

test("a charge alone describes the comparison at the seller's weight", () => {
  const charge = { ...cases.copper, cents: 1234, theirs: { oz: null, sides: null } };
  const words = description(scene(charge, rule(charge), phone));
  assert.match(words, /at your weight/);
  assert.doesNotMatch(words, /reading/);
});
