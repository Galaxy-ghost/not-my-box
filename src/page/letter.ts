import { disputeText } from "../engine/dispute.ts";
import data from "../engine/rules.json" with { type: "json" };
import { ruleAt, ruleDate } from "../engine/rules.ts";
import type { Charge, Evidence, Ruling } from "../engine/types.ts";
import { formatWeight } from "../engine/units.ts";
import { bands, ink, layerName, layers } from "../sea/scene.ts";
import { routeWords, skippedRules, writtenDate } from "../words/route.ts";

export const element = (id: string) => document.getElementById(id)!;
export const field = (id: string) => document.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
export const body = document.querySelector("textarea")!;
const evidence = document.querySelectorAll<HTMLInputElement>("#evidence input");

export function details(today: string) {
  return {
    today,
    shipped: null,
    noticed: field("noticed").value || null,
    service: (field("service").value || null) as Charge["service"],
    source: field("source").value as Charge["source"],
    evidence: [...evidence].filter((input) => input.checked).map((input) => input.value as Evidence),
  };
}

export function setDetails(charge: Charge) {
  field("noticed").value = charge.noticed ?? "";
  field("service").value = charge.service ?? "";
  field("source").value = charge.source;
  for (const input of evidence) input.checked = charge.evidence.includes(input.value as Evidence);
}

export function grow() {
  body.style.height = "auto";
  body.style.height = `${body.scrollHeight}px`;
}

function link(text: string, url: string) {
  const anchor = document.createElement("a");
  anchor.textContent = text;
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noreferrer";
  return anchor;
}
function paragraph(text: string) {
  const line = document.createElement("p");
  line.textContent = text;
  return line;
}

function destination(charge: Charge) {
  const output = element("destination");
  output.replaceChildren();
  const { handler, link: url, due, unknown, fields } = routeWords(charge);
  if (handler) {
    const line = paragraph("Send it to ");
    if (url?.startsWith("https://")) line.append(link(handler, url), ".");
    else line.append(handler, ".", url ? ` Use the ${url}.` : "");
    if (due) line.append(" ", due);
    output.append(line);
  } else if (due) output.append(paragraph(due));
  if (fields) {
    output.append(paragraph("Have these ready."));
    const list = document.createElement("ul");
    for (const name of fields) {
      const item = document.createElement("li");
      item.textContent = name;
      list.append(item);
    }
    output.append(list);
  }
  if (unknown) output.append(paragraph(unknown));
}

function sources(charge: Charge, ruling: Ruling) {
  const references = element("sources");
  references.replaceChildren();
  const seen = new Set<string>();
  for (const path of ruling.findings.flatMap((finding) => finding.rules)) {
    const rule = ruleAt(path, ruleDate(charge));
    if (!rule) continue;
    const key = [rule.quote, rule.source].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const quote = document.createElement("blockquote");
    quote.textContent = rule.quote ? `“${rule.quote}”` : "The exact wording could not be confirmed.";
    const footer = document.createElement("footer");
    const checked = "checked" in rule && typeof rule.checked === "string" ? rule.checked : data.meta.checked;
    footer.append(
      rule.source ? link(new URL(rule.source).hostname, rule.source) : "Source unavailable",
      ` · Checked ${writtenDate(checked)}`,
    );
    quote.append(footer);
    references.append(quote);
  }
  if (!seen.size) references.append(paragraph("No published carrier rule was used for this result."));
  const skipped = skippedRules(ruling.notChecked);
  const unchecked = element("unchecked");
  unchecked.hidden = !skipped.length;
  unchecked.textContent = `We could not check ${new Intl.ListFormat("en-US").format(skipped)}.`;
}

export function strata(last: number) {
  const skipped = element("skipped");
  skipped.replaceChildren();
  for (let index = last + 1; index < layers.findIndex((layer) => layer.name === "lead"); index++) {
    const band = document.createElement("div");
    band.style.backgroundColor = bands[index]!;
    band.style.color = ink[index]!;
    band.textContent = `${layerName(index)}  ${layers[index]!.gcm3.toFixed(2)}`;
    skipped.append(band);
  }
  for (const [offset, id] of ["letter", "gold", "osmium"].entries()) {
    const layer = layers.length - 3 + offset;
    const section = element(id);
    section.dataset.material = `${layerName(layer)}  ${layers[layer]!.gcm3.toFixed(2)}`;
  }
}

const evidenceNames: Record<Evidence, string> = {
  receipt: "the receipt",
  scalePhoto: "a photo of the parcel on the scale",
  tapePhoto: "a photo showing the measurements",
  sameItemBefore: "a record of an earlier shipment of the same item",
};
let previousEvidence = "";
let generated = "";
export function letter(charge: Charge, ruling: Ruling, fresh: boolean) {
  const text = disputeText(charge, ruling);
  element("sendTitle").textContent = text ? "What to send" : "What to enter next time";
  element("draft").hidden = !text;
  element("next").hidden = !!text;
  if (text) {
    const sentence = charge.evidence.length
      ? `I can provide ${new Intl.ListFormat("en-US").format(charge.evidence.map((name) => evidenceNames[name]))}.`
      : "";
    const draft = sentence && !text.includes(sentence) ? `${text} ${sentence}` : text;
    if (fresh || body.value === generated) body.value = draft;
    else if (previousEvidence && body.value.includes(previousEvidence))
      body.value = body.value.replace(previousEvidence, sentence).trim();
    else if (sentence && sentence !== previousEvidence) body.value = `${body.value.trim()} ${sentence}`;
    previousEvidence = sentence;
    generated = draft;
    grow();
  } else {
    const size = ruling.findings.find((finding) => finding.id === "outer-size")?.read ?? charge.yours.sides;
    const weight = charge.theirs.oz;
    element("next").textContent =
      `Measure the sealed parcel on the outside. Round each side up to a whole inch. For these measurements, enter ${size.map(Math.ceil).join(" × ")} inches.${weight ? ` The billed weight is ${formatWeight(weight)}.` : ""}`;
  }
  element("serviceChoice").hidden = charge.carrier !== "usps";
  destination(charge);
  sources(charge, ruling);
}
