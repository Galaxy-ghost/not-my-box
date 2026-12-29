import type { TableContext } from "../engine/table.ts";
import { today } from "../page/form.ts";
import { element } from "../page/letter.ts";
import { columns, exampleTable, fileError } from "../words/month.ts";
import { type Month, readMonth } from "./plan.ts";
import { sample } from "./sample.ts";

export function input(land: (month: Month, sample: boolean) => void, drag: (x: number | null) => void) {
  const sheet = document.querySelector<HTMLDialogElement>("#sheet")!;
  const text = document.querySelector<HTMLTextAreaElement>("#pasted")!;
  const file = document.querySelector<HTMLInputElement>("#file")!;
  const submit = document.querySelector<HTMLButtonElement>("#land")!;
  const select = (id: string, from: string, value: string) => {
    const menu = document.querySelector<HTMLSelectElement>(id)!;
    for (const option of document.querySelectorAll(from)) menu.append(option.cloneNode(true));
    menu.value = value;
    return menu;
  };
  const carrier = select("#defaultCarrier", "#carrier option", "usps");
  const source = select("#labelSource", "#source option", "ebay");
  element("exampleTable").textContent = exampleTable;
  let timer = 0;
  let parsed: Month | null = null;
  function open() {
    if (!sheet.open) sheet.showModal();
    text.focus();
  }
  function read() {
    clearTimeout(timer);
    const context = { carrier: carrier.value, source: source.value, today: today() } as TableContext;
    parsed = readMonth(text.value, context);
    element("columns").textContent = text.value.trim() ? columns(parsed) : "";
    element("exampleTable").hidden = !text.value.trim() || !!Object.keys(parsed.columns).length;
    submit.disabled = !parsed.rows.length;
    return parsed;
  }
  function check() {
    const month = parsed ?? read();
    if (!month.rows.length) return open();
    sheet.close();
    land(month, text.value === sample);
  }
  function load(value: string) {
    text.value = value;
    read();
    check();
  }
  async function upload(blob: File) {
    let contents: string;
    try {
      contents = await blob.text();
    } catch {
      open();
      element("columns").textContent = fileError;
      return;
    }
    if (sheet.open) {
      text.value = contents;
      read();
    } else load(contents);
  }
  submit.disabled = true;
  submit.onclick = check;
  text.oninput = () => {
    parsed = null;
    clearTimeout(timer);
    submit.disabled = !text.value.trim();
    timer = window.setTimeout(read, 200);
  };
  source.onchange = carrier.onchange = read;
  element("whole").onclick = () => load(sample);
  for (const id of ["paste", "pasteAgain", "yourTable"]) element(id).onclick = open;
  element("sheetClose").onclick = () => sheet.close();
  element("choose").onclick = () => file.click();
  file.onchange = () => {
    const selected = file.files?.[0];
    if (selected) void upload(selected);
    file.value = "";
  };
  document.addEventListener("paste", (event) => {
    if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]")) return;
    const data = event.clipboardData;
    const value = data?.getData("text/plain") ?? "";
    if (data?.files[0]) {
      event.preventDefault();
      void upload(data.files[0]);
    } else if (/[\t,;]/.test(value) && /[\n\r]/.test(value)) {
      event.preventDefault();
      load(value);
    }
  });
  window.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!sheet.open) drag(event.clientX);
  });
  window.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) drag(null);
  });
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    drag(null);
    const data = event.dataTransfer;
    if (data?.files[0]) void upload(data.files[0]);
    else if (data?.getData("text/plain")) load(data.getData("text/plain"));
  });
}
