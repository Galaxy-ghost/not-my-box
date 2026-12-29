import { disputeRoute } from "../engine/dispute.ts";
import type { Charge, Skipped } from "../engine/types.ts";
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

export function skippedRules(skipped: readonly Skipped[]) {
  return [
    ...new Set(
      skipped.map(({ missing }) => {
        const carrier = missing.startsWith("usps.") ? "usps" : missing.startsWith("ups.") ? "ups" : "fedex";
        const topic = missing.includes(".dimensional_weight.")
          ? "dimensional weight rules"
          : missing.includes(".weight_steps.")
            ? "weight rounding"
            : missing.includes(".limits.max_")
              ? "size and weight limits"
              : missing.endsWith("_over") || missing.includes("minimum_billable")
                ? "surcharge thresholds"
                : "surcharge amounts";
        return `${carrierNames[carrier]} ${topic}`;
      }),
    ),
  ];
}
