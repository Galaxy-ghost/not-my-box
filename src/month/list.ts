import { element } from "../page/letter.ts";
import {
  columnNames,
  groups,
  guide,
  leftOut,
  measurements,
  money,
  privacy,
  rowsWord,
  total,
  unreadRows,
} from "../words/month.ts";
import { byMoney, type Month, type Shipment } from "./plan.ts";

function escapeText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
export function writeList(
  month: Month,
  flat: boolean,
  show: (row: Shipment) => void,
  open: (row: Shipment) => void,
  copy: (row: Shipment, button: HTMLElement) => void,
) {
  const list = element("list");
  const visible = new Set(month.visible);
  const rows = new Map(month.rows.map((r) => [r.line, r]));
  const parts = [
    `<h2 id="listHead">${rowsWord(rows.size)}</h2><p>Most money first in each group. ${escapeText(columnNames(month))}</p>`,
  ];
  for (const [verdict, title] of groups) {
    const group = month.rows.filter((row) => row.verdict === verdict).sort(byMoney);
    if (!group.length) continue;
    parts.push(`<h3 id="group-${verdict}">${title}: ${group.length}, ${money(total(group))}</h3>
 <table aria-labelledby="group-${verdict}"><thead><tr><th>Row</th><th>You shipped</th><th>They read</th><th>Took</th><th>Why</th><th>Box</th></tr></thead><tbody>`);
    for (const row of group) {
      const { shipped, read, carrier } = measurements(row);
      const action = (name: string, label: string) =>
        `<button class="lnk" type="button" data-${name}="${row.line}" aria-label="${label}, row ${row.line}">${label}</button>`;
      parts.push(`<tr><td data-h="Row">${row.line}<span>${escapeText(row.tracking ?? "")}</span></td>
 <td data-h="You shipped">${shipped}</td><td>${carrier} read ${read}</td>
 <td class="took">${money(row.charge.cents)}</td><td>${escapeText(row.words.why)}</td>
 <td>${!flat && visible.has(row) ? action("show", "Show") : ""}${action("open", "Open this box")}${row.letter ? action("copy", row.words.copyLabel!) : ""}</td></tr>`);
    }
    parts.push("</tbody></table>");
  }
  if (leftOut(month)) parts.push(`<h3 id="left" tabindex="-1">${leftOut(month)}</h3>`);
  if (month.unread) parts.push(`<p>${unreadRows(month)}</p>`);
  if (month.refused.length) {
    parts.push(`
 <table aria-labelledby="left"><thead><tr><th>Line</th><th>What it said</th><th>Why it was left out</th></tr></thead><tbody>`);
    for (const row of month.refused)
      parts.push(
        `<tr><td data-h="Line">${row.line}</td><td>${escapeText(row.text)}</td><td>${escapeText(row.reason)}</td></tr>`,
      );
    parts.push("</tbody></table>");
  }
  parts.push(`<small>${flat ? "" : guide} ${privacy}</small>`);
  list.innerHTML = parts.join("");
  list.onclick = (event) => {
    const button = event.target;
    if (!(button instanceof HTMLButtonElement)) return;
    const data = button.dataset;
    if (data.show) show(rows.get(Number(data.show))!);
    if (data.open) open(rows.get(Number(data.open))!);
    if (data.copy) copy(rows.get(Number(data.copy))!, button);
  };
}
