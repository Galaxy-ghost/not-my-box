import type { Carrier, Charge, Shape, Sides } from "../engine/types.ts";
import { ouncesPerPound, toOunces } from "../engine/units.ts";

type Unit = "oz" | "lb";
type Dimensions = [string, string, string];
export interface Sentences {
  weight: string;
  unit: Unit;
  shape: Shape;
  size: Dimensions;
  carrier: Carrier;
  readWeight: string;
  readUnit: Unit;
  readSize: Dimensions;
  fee: string;
}

export type Details = Omit<Charge, "carrier" | "yours" | "theirs" | "cents">;

export function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function inUnit(oz: number, unit: Unit) {
  return unit === "lb" ? oz / ouncesPerPound : oz;
}

function sidesText(sides: Sides | null): Dimensions {
  return sides ? [String(sides[0]), String(sides[1]), String(sides[2])] : ["", "", ""];
}

export function sentences({ yours, theirs, carrier, cents }: Charge, unit: Unit, readUnit: Unit): Sentences {
  return {
    weight: String(inUnit(yours.oz, unit)),
    unit,
    shape: yours.shape,
    size: sidesText(yours.sides),
    carrier,
    readWeight: theirs.oz === null ? "" : String(inUnit(theirs.oz, readUnit)),
    readUnit,
    readSize: sidesText(theirs.sides),
    fee: cents === null ? "" : (cents / 100).toFixed(2),
  };
}

export function numberValue(raw: string) {
  const value = raw.trim();
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(value)) return 0;
  const number = Number(value.replaceAll(",", ""));
  return Number.isFinite(number) ? number : 0;
}

export function invalidNumbers(input: Sentences) {
  const values = [input.weight, input.readWeight, ...input.size, ...input.readSize];
  return (
    (!!input.fee && !numberValue(input.fee) && !/^0+(?:\.0*)?$/.test(input.fee.trim())) ||
    values.some((value) => value && !numberValue(value)) ||
    [...input.size, ...input.readSize].some((value) => numberValue(value) > 1000) ||
    toOunces(numberValue(input.weight), input.unit) > 10000 * ouncesPerPound ||
    toOunces(numberValue(input.readWeight), input.readUnit) > 10000 * ouncesPerPound
  );
}

function sides([length, width, height]: Dimensions): Sides | null {
  const result: Sides = [numberValue(length), numberValue(width), numberValue(height)];
  return result.every((n) => n > 0) ? result : null;
}

export function readSentences(input: Sentences, details: Details): Charge | null {
  const size = sides(input.size);
  const weight = numberValue(input.weight);
  const readSize = sides(input.readSize);
  const readWeight = numberValue(input.readWeight);
  const fee = numberValue(input.fee);
  if (!size || !weight || (!readSize && input.readSize.some(Boolean)) || invalidNumbers(input)) return null;
  return {
    ...details,
    service: input.carrier === "usps" ? details.service : null,
    carrier: input.carrier,
    yours: { oz: toOunces(weight, input.unit), shape: input.shape, sides: size },
    theirs: { oz: readWeight ? toOunces(readWeight, input.readUnit) : null, sides: readSize },
    cents: input.fee ? Math.round(fee * 100) : null,
  };
}
