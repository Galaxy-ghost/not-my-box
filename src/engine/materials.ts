import type { Material } from "./types.ts";

/** Handbook densities, g/cm3, lightest first. The page draws these layers and the dispute names them. */
export const materials = [
  { name: "water", gcm3: 1 },
  { name: "honey", gcm3: 1.42 },
  { name: "granite", gcm3: 2.7 },
  { name: "diamond", gcm3: 3.51 },
  { name: "steel", gcm3: 7.85 },
  { name: "copper", gcm3: 8.96 },
  { name: "lead", gcm3: 11.34 },
  { name: "gold", gcm3: 19.3 },
  { name: "osmium", gcm3: 22.59 },
] as const satisfies readonly Material[];

export type MaterialName = (typeof materials)[number]["name"];
