import type { Charge } from "../engine/types.ts";

export function examples(today: string) {
  const common = {
    shipped: null,
    noticed: "2026-12-29",
    today,
    evidence: [],
    service: null,
    source: "ebay",
    carrier: "fedex",
  } as const;
  return {
    copper: {
      ...common,
      yours: { oz: 9, sides: [8, 6, 2], shape: "box" },
      theirs: { oz: 480, sides: null },
      cents: null,
    },
    long: {
      ...common,
      carrier: "usps",
      service: "ground-advantage",
      source: "etsy",
      yours: { oz: 48, sides: [13.8, 9, 15.8], shape: "box" },
      theirs: { oz: null, sides: [96, 16, 15] },
      cents: 36000,
    },
    right: {
      ...common,
      yours: { oz: 14, sides: [5, 5, 5], shape: "box" },
      theirs: { oz: 32, sides: [6, 6, 6] },
      cents: 350,
    },
    fifty: {
      ...common,
      carrier: "usps",
      yours: { oz: 20, sides: [12, 10, 5], shape: "box" },
      theirs: { oz: 19.52, sides: null },
      cents: 5000,
    },
  } satisfies Record<string, Charge>;
}
