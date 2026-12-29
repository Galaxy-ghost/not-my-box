import { input } from "./month/input.ts";
import { monthPage } from "./month/screen.ts";
import { element } from "./page/letter.ts";
import { singlePage } from "./page/screen.ts";
import { painter } from "./sea/paint.ts";

await document.fonts.load('800 40px "Parcel Sans"').catch(() => []);
const paint = painter(document.querySelector("canvas")!);
const single = singlePage(paint);
const month = monthPage(paint, (row) => {
  month.hide();
  single.show(row);
});
input(
  (data, sample) => {
    single.hide();
    month.show(data, sample);
  },
  (x) => {
    month.drag(x);
    single.drag(x);
  },
);
element("back").onclick = () => {
  single.hide();
  month.show();
};
element("firstPage").onclick = () => {
  month.hide();
  single.show();
};
single.show();
