import type { Charge } from "../engine/types.ts";
import { ouncesPerPound, toOunces } from "../engine/units.ts";
import { clamp, layers } from "../sea/scene.ts";
import { inUnit, numberValue, type Sentences, sentences } from "./form.ts";
import { element, field, setDetails } from "./letter.ts";

const own = ["length", "width", "height"] as const;
const read = ["readLength", "readWidth", "readHeight"] as const;
const scalar = ["weight", "unit", "shape", "carrier", "readWeight", "readUnit", "fee"] as const;
const form = element("say");
const fields = [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input,select")];

export function fill(charge: Charge, empty: boolean) {
  const values = sentences(charge, charge.yours.oz % ouncesPerPound === 0 ? "lb" : "oz", "lb");
  for (const name of scalar) field(name).value = values[name];
  own.forEach((id, index) => {
    field(id).value = values.size[index]!;
  });
  read.forEach((id, index) => {
    field(id).value = values.readSize[index]!;
  });
  if (empty) for (const control of fields) if (control instanceof HTMLInputElement) control.value = "";
  setDetails(empty ? { ...charge, shipped: null, noticed: null } : charge);
}

const value = (id: string) => field(id).value;
export function inputs(): Sentences {
  return {
    weight: value("weight"),
    unit: value("unit") as Sentences["unit"],
    shape: value("shape") as Sentences["shape"],
    carrier: value("carrier") as Sentences["carrier"],
    readWeight: value("readWeight"),
    readUnit: value("readUnit") as Sentences["readUnit"],
    fee: value("fee"),
    size: [value("length"), value("width"), value("height")],
    readSize: [value("readLength"), value("readWidth"), value("readHeight")],
  };
}

function measure(control: HTMLInputElement | HTMLSelectElement) {
  const sample = element("msr");
  const style = getComputedStyle(control);
  for (const property of ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "fontVariantNumeric"] as const)
    sample.style[property] = style[property];
  const select = control instanceof HTMLSelectElement;
  sample.textContent = select ? control.selectedOptions[0]!.text : control.value || control.placeholder;
  control.style.width = `${Math.ceil(sample.getBoundingClientRect().width + (select ? 3 : 5))}px`;
}

function heft(density: number) {
  const copper = layers.find((layer) => layer.name === "copper")!;
  return String(Math.round(480 + 420 * clamp(Math.log(density / 0.05) / Math.log(copper.gcm3 / 0.05), 0, 1)));
}

export function dress(data: Sentences, ownDensity: number, readDensity: number) {
  const oz = toOunces(numberValue(data.weight), data.unit);
  field("weight").style.fontWeight = heft(ownDensity);
  field("readWeight").style.fontWeight = heft(readDensity);
  for (const control of fields) if (control instanceof HTMLInputElement) control.placeholder = "?";
  for (const [index, id] of read.entries()) (field(id) as HTMLInputElement).placeholder = data.size[index] || "?";
  (field("readWeight") as HTMLInputElement).placeholder = oz
    ? String(Number(inUnit(oz, data.readUnit).toFixed(3)))
    : "?";
  fields.forEach(measure);
  const header = document.querySelector("header")!;
  form.style.top = `${Math.max(innerWidth < 760 ? 0 : 57, header.offsetHeight + 4)}px`;
}

export function keyboard() {
  for (const form of document.forms) {
    form.addEventListener("submit", (event) => event.preventDefault());
    form.addEventListener("keydown", (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement)) return;
      if (event.key === "Enter") {
        event.preventDefault();
        const controls = [...document.querySelectorAll<HTMLElement>("button,input,select,textarea,a")].filter(
          (control) => control.offsetWidth,
        );
        controls[controls.indexOf(input) + 1]?.focus();
      }
      if (!(input instanceof HTMLInputElement) || input.inputMode !== "decimal") return;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const step = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
      const next = numberValue(input.value || input.placeholder) + step;
      input.value = next > 0 ? String(Number(next.toFixed(3))) : "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.select();
    });
  }
  for (const control of fields)
    if (control instanceof HTMLInputElement) {
      control.maxLength = 9;
      control.addEventListener("focus", () => control.select());
    }
}
