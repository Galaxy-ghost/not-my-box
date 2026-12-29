import type { Sides } from "./types.ts";

export const ouncesPerPound = 16;
export const cmPerInch = 2.54;
export const gramsPerOunce = 28.349523125;

export function toOunces(weight: number, unit: "oz" | "lb" | "g" | "kg") {
  switch (unit) {
    case "oz":
      return weight;
    case "lb":
      return weight * ouncesPerPound;
    case "g":
      return weight / gramsPerOunce;
    case "kg":
      return (weight * 1000) / gramsPerOunce;
  }
}

export function toInches(length: number, unit: "in" | "cm") {
  return unit === "in" ? length : length / cmPerInch;
}

export function formatWeight(oz: number) {
  // USPS writes the top step below a pound as 15.999 oz. Labels show it as 1 lb.
  const rounded = Number(oz.toFixed(3)) === 15.999 ? ouncesPerPound : Number(oz.toFixed(3));
  if (rounded < ouncesPerPound) return `${rounded} oz`;
  const pounds = Math.floor(rounded / ouncesPerPound);
  const remainder = Number((rounded % ouncesPerPound).toFixed(3));
  return remainder ? `${pounds} lb ${remainder} oz` : `${pounds} lb`;
}

export function formatSides(sides: Sides) {
  return `${sides.map((side) => Number(side.toFixed(3))).join(" x ")} in`;
}

/** Whole pounds above 2 lb, whole ounces below. Rounded down, so a claim built on it stays true. */
export function roundForPeople(oz: number) {
  return oz >= 2 * ouncesPerPound ? Math.floor(oz / ouncesPerPound) * ouncesPerPound : Math.floor(oz);
}
