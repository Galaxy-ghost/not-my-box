export type Carrier = "usps" | "ups" | "fedex";
export type Service = "ground-advantage" | "priority";
export type LabelSource = "ebay" | "etsy" | "pirateship" | "shopify" | "shippo" | "carrier";
export type Shape = "box" | "mailer" | "tube";
export type Evidence = "receipt" | "scalePhoto" | "tapePhoto" | "sameItemBefore";

/** Inches. Order does not matter, the engine sorts. */
export type Sides = readonly [number, number, number];

export interface Parcel {
  readonly oz: number;
  readonly sides: Sides;
  readonly shape: Shape;
}

/** What the carrier says it read. Sellers often see only one of the two. */
export interface Reading {
  readonly oz: number | null;
  readonly sides: Sides | null;
}

export interface Charge {
  readonly carrier: Carrier;
  /** Only USPS rules differ by service here. Null for UPS and FedEx. */
  readonly service: Service | null;
  readonly source: LabelSource;
  readonly yours: Parcel;
  readonly theirs: Reading;
  readonly cents: number | null;
  /** ISO dates. */
  readonly shipped: string | null;
  readonly noticed: string | null;
  readonly today: string;
  readonly evidence: readonly Evidence[];
}

export type Side = "yours" | "theirs" | "note";
export type Strength = "proof" | "strong" | "hint";

/** A dotted path into rules.json, so the page can show the source and the quote. */
export type RuleRef = string;

interface FindingBase {
  readonly side: Side;
  readonly strength: Strength;
  readonly rules: readonly RuleRef[];
}

export type LimitKind = "weight" | "length" | "length-plus-girth";
export type SlipKind = "ounces-as-pounds" | "centimetres-as-inches" | "lost-decimal";

export type RateCondition = "daily" | "air" | null;

interface DimensionalWeight {
  readonly pounds: number;
  readonly cubicInches: number;
  readonly divisor: number;
  readonly condition: RateCondition;
}

export type Finding = FindingBase &
  (
    | { readonly id: "over-limit"; readonly kind: LimitKind; readonly read: number; readonly limit: number }
    | { readonly id: "density"; readonly gcm3: number; readonly material: Material; readonly blockOz: number }
    | {
        readonly id: "cannot-contain";
        readonly by: "diagonal" | "volume";
        readonly yours: number;
        readonly theirs: number;
      }
    | { readonly id: "no-route"; readonly billedOz: number; readonly ceilingOz: number }
    | { readonly id: "minimum-weight"; readonly pounds: number; readonly trigger: "yours" | "theirs" | "unknown" }
    | ({ readonly id: "size-is-weight" } & DimensionalWeight)
    | ({ readonly id: "dimensional" } & DimensionalWeight)
    | { readonly id: "rounding"; readonly fromOz: number; readonly toOz: number }
    | {
        readonly id: "outer-size";
        readonly rounded: Sides;
        readonly read: Sides;
        /** False when both sizes cost the same under the rules here. */
        readonly changesBill: boolean;
      }
    | { readonly id: "flat-fee"; readonly fee: string; readonly cents: number }
    | {
        readonly id: "possible-size";
        readonly sides: Sides;
        readonly pounds: number;
        readonly condition: RateCondition;
      }
    | { readonly id: "slip"; readonly kind: SlipKind; readonly read: number; readonly meant: number }
  );

export type FindingId = Finding["id"];

export interface Material {
  readonly name: string;
  readonly gcm3: number;
}

export type Verdict = "dispute" | "pay" | "different-question" | "ask";

export interface Skipped {
  readonly check: FindingId;
  readonly missing: RuleRef;
}

export interface Ruling {
  readonly verdict: Verdict;
  /** Strongest first. The first one carries the headline. */
  readonly findings: readonly Finding[];
  /** The part of the reading that is fair even when the verdict is dispute. */
  readonly fair: "weight" | "size" | null;
  /** Billed weight over the outer volume of the seller's box. Null when no weight was read. */
  readonly gcm3: number | null;
  readonly notChecked: readonly Skipped[];
}
