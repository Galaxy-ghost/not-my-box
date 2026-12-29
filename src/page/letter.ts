import { disputeRoute, disputeText, evidenceSentence } from "../engine/dispute.ts";
import data from "../engine/rules.json" with { type: "json" };
import { ruleAt, ruleDate } from "../engine/rules.ts";
import type { Charge, Evidence, Ruling } from "../engine/types.ts";
import { bands, ink, layerName, layers } from "../sea/scene.ts";
import { routeWords, scopeWords, skippedRules, writtenDate } from "../words/route.ts";
import { nextTimeWords } from "../words/verdict.ts";

export const element = (id: string) => document.getElementById(id)!;
export const field = (id: string) => document.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
export const body = document.querySelector<HTMLTextAreaElement>("#body")!;
const evidence = document.querySelectorAll<HTMLInputElement>("#evidence input");

export function details(today: string) {
  return {
    today,
    shipped: field("shipped").value || null,
    noticed: field("noticed").value || null,
    service: (field("service").value || null) as Charge["service"],
    source: field("source").value as Charge["source"],
    evidence: [...evidence].filter((input) => input.checked).map((input) => input.value as Evidence),
  };
}

export function setDetails(charge: Charge) {
  field("tracking").value = "";
  field("adjustment").value = "";
  field("shipped").value = charge.shipped ?? "";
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
  const route = disputeRoute(charge);
  if (!charge.noticed) output.append(paragraph("Enter the day you were told to see the last day to send this."));
  if (route?.email) {
    const contact = paragraph("Email ");
    contact.append(link(route.email, `mailto:${route.email}`), ".");
    output.append(contact);
  }
  if (route?.phone) {
    const contact = paragraph("Call ");
    contact.append(link(route.phone, `tel:${route.phone.replace(/[^+0-9]/g, "")}`), ".");
    output.append(contact);
  }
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
  if (unknown && (!route?.deadline || !fields || !handler || !url)) output.append(paragraph(unknown));
}

function sources(charge: Charge, ruling: Ruling) {
  const references = element("sources");
  references.replaceChildren();
  const groups = new Map<string | null, { quotes: Set<string>; checked: Set<string> }>();
  for (const path of ruling.findings.flatMap((finding) => finding.rules)) {
    const rule = ruleAt(path, ruleDate(charge));
    if (!rule) continue;
    const group = groups.get(rule.source) ?? { quotes: new Set<string>(), checked: new Set<string>() };
    group.quotes.add(rule.quote ? `“${rule.quote}”` : "The exact wording could not be confirmed.");
    group.checked.add("checked" in rule && typeof rule.checked === "string" ? rule.checked : data.meta.checked);
    groups.set(rule.source, group);
  }
  for (const [source, { quotes, checked }] of groups) {
    const quote = document.createElement("blockquote");
    for (const text of quotes) quote.append(paragraph(text));
    const footer = document.createElement("footer");
    footer.append(
      source ? link(new URL(source).hostname, source) : "Source unavailable",
      ` · Checked ${[...checked].map(writtenDate).join(", ")}`,
    );
    quote.append(footer);
    references.append(quote);
  }
  if (!groups.size) references.append(paragraph("No published carrier rule was used for this result."));
  const skipped = skippedRules(ruling.notChecked);
  const unchecked = element("unchecked");
  unchecked.hidden = !skipped.length;
  unchecked.textContent = `We could not check ${new Intl.ListFormat("en-US").format(skipped)}.`;
}

const thin = element("skipped");
const lead = layers.findIndex((layer) => layer.name === "lead");

export function materials(
  paint: (index: number, image: HTMLCanvasElement, textRight: number) => boolean,
  draw: () => void,
) {
  const images = new Map<Element, number>();
  const observer = new ResizeObserver((entries) => {
    let painted = false;
    for (const { target } of entries) {
      const index = images.get(target)!;
      const textRight = index < lead ? 230 : target.parentElement!.querySelector("h2")!.getBoundingClientRect().right;
      if (paint(index, target as HTMLCanvasElement, textRight)) painted = true;
    }
    // Material snapshots share the hero's drawing buffer.
    if (painted) draw();
  });
  const sections = [element("letter"), element("gold"), element("osmium")];
  for (let index = 2; index < layers.length; index++) {
    const section = index < lead ? document.createElement("div") : sections[index - lead]!;
    const name = `${layerName(index)}  ${layers[index]!.gcm3.toFixed(2)}`;
    if (index < lead) {
      section.textContent = name;
      thin.append(section);
    } else section.dataset.material = name;
    section.style.backgroundColor = bands[index]!;
    section.style.color = ink[index]!;
    const image = document.createElement("canvas");
    image.setAttribute("aria-hidden", "true");
    section.append(image);
    images.set(image, index);
    observer.observe(image);
  }
}

export function strata(last: number) {
  for (const [offset, band] of [...thin.children].entries()) {
    (band as HTMLElement).hidden = offset + 2 <= last;
  }
}

let previous: { template: string; generated: string; ids: string; evidence: string } | null = null;
const rewritten = element("rewritten");

function writeDraft(template: string, charge: Charge, fresh: boolean) {
  const usps = charge.carrier === "usps";
  element("adjustmentField").hidden = !usps;
  const tracking = field("tracking").value.trim() || "[tracking number]";
  const adjustment = field("adjustment").value.trim() || "[USPS Revenue Assurance ID]";
  const ids = usps ? `${tracking}, ${adjustment}` : tracking;
  const text = template.replace(/\[tracking number\](?:, \[USPS Revenue Assurance ID\])?/, () => ids);
  const evidence = evidenceSentence(charge.evidence);
  const generated = evidence ? `${text} ${evidence}` : text;
  if (!previous || body.value === previous.generated) {
    body.value = generated;
  } else if (fresh || previous.template !== template) {
    const saved = body.value;
    rewritten.hidden = false;
    element("restore").onclick = () => {
      body.value = saved;
      rewritten.hidden = true;
      grow();
      body.focus();
    };
    body.value = generated;
  } else {
    if (previous.ids !== ids) body.value = body.value.replace(`for ${previous.ids}.`, () => `for ${ids}.`);
    if (previous.evidence !== evidence) {
      if (previous.evidence && body.value.includes(previous.evidence))
        body.value = body.value.replace(previous.evidence, evidence).trim();
      else if (evidence) body.value = `${body.value.trim()} ${evidence}`;
    }
  }
  previous = { template, generated, ids, evidence };
  grow();
}

export function letter(charge: Charge, ruling: Ruling, fresh: boolean) {
  const text = disputeText({ ...charge, evidence: [] }, ruling);
  element("sendTitle").textContent = text ? "What to send" : "What to enter next time";
  element("draft").hidden = !text;
  element("next").hidden = !!text;
  if (text) writeDraft(text, charge, fresh);
  else element("next").textContent = nextTimeWords(charge, ruling);
  element("scope").textContent = scopeWords(charge.carrier);
  element("serviceChoice").hidden = charge.carrier !== "usps";
  destination(charge);
  sources(charge, ruling);
}
