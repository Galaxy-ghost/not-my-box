import { disputeRoute } from "../engine/dispute.ts";
import type { Carrier, Charge, Skipped } from "../engine/types.ts";
import { carrierNames } from "./verdict.ts";

export function writtenDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
}

export function routeWords(charge: Charge) {
  const route = disputeRoute(charge);
  const missing: string[] = [];
  if (!route?.handler) missing.push("who handles it");
  if (!route?.link) missing.push("where to send it");
  const fields = route?.requiredFields;
  if (!fields) missing.push("which details are required");
  let deadline: string | null = null;
  if (route?.deadline && charge.noticed) {
    const day = new Date(charge.noticed);
    day.setUTCDate(day.getUTCDate() + route.deadline);
    deadline = day.toISOString().slice(0, 10);
  } else missing.push("the deadline");
  const start = route?.deadlineStarts;
  const due =
    deadline && start?.includes("invoice")
      ? `Send by ${writtenDate(deadline)} if the date above is the ${start}.`
      : deadline
        ? `Send by ${writtenDate(deadline)}.`
        : null;
  return {
    deadline,
    due,
    handler: route?.handler,
    link: route?.link,
    fields,
    unknown: missing.length
      ? `We could not confirm ${new Intl.ListFormat("en-US", { type: "disjunction" }).format(missing)}.`
      : null,
  };
}

export function scopeWords(carrier: Carrier) {
  switch (carrier) {
    case "fedex":
      return "These rules cover FedEx Ground and Home Delivery inside the US.";
    case "usps":
      return "These rules cover commercial USPS Ground Advantage and Priority Mail inside the US.";
    case "ups":
      return "These rules cover domestic UPS services sold by Pirate Ship, with a separate divisor for daily rates.";
  }
}

function missingRule(path: string) {
  const service = path.startsWith("usps.priority")
    ? "USPS Priority Mail"
    : path.startsWith("usps.")
      ? "USPS Ground Advantage"
      : path.startsWith("ups.")
        ? carrierNames.ups
        : carrierNames.fedex;
  const topic = path
    .replace(/^usps\.[^.]+\.|^[^.]+\./, "")
    .replace(/^(flat_fees|limits)\./, "")
    .replace("cu_ft", "cubic feet")
    .replace("dimension_rounding", "side rounding")
    .replace("under_1_lb", "below 1 lb")
    .replace("from_1_lb", "from 1 lb")
    .replace("minimum_billable_weight_dimension", "minimum billable weight by size")
    .replace("weight_steps.", "weight rounding ")
    .replace("dimensional_weight.", "dimensional weight ")
    .replace("nonrectangular", "for tubes")
    .replace("max_", "maximum ")
    .replace(/_over$/, " threshold")
    .replace(/[_.]/g, " ");
  return `${service} ${topic}`;
}

export function skippedRules(skipped: readonly Skipped[]) {
  return [...new Set(skipped.map(({ missing }) => missingRule(missing)))];
}
