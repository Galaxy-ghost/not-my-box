<p align="center">
  <a href="https://galaxy-ghost.github.io/not-my-box/">
    <img src="docs/not-my-box.webp" alt="Boxes float on the sea at the weights the seller typed. The billed weights arrive, and a few boxes sink through honey, granite and steel. Red flags show the charges to contest." width="100%">
  </a>
</p>

<h1 align="center">Would your box sink?</h1>

<p align="center">
  <a href="https://galaxy-ghost.github.io/not-my-box/"><b>Open Not My Box</b></a> · <a href="README.zh-CN.md">中文</a>
</p>

You ship a 9 oz box. FedEx says it was 30 lb and takes more money. A solid block of steel the size of that box weighs 27 lb.

Not My Box checks a shipping adjustment in the United States. You type what you shipped and what the carrier read. Your box floats at its real density, and theirs sinks to the material it would have to be made of. Then the page tells you to contest the charge, pay it, or ask what it was for. It writes the letter, and says where to send it and by which date when the carrier or the label seller publishes that.

It is free and open source. It has no server and no account. Nothing you type leaves the page.

## A whole month

Paste a table of adjustments, or drop a CSV file on the page. Every box floats first at the weight you typed. Then the billed weights arrive. The boxes that would be denser than water sink, and each charge to contest gets a flag with its price.

You can copy all the letters at once, or save the rulings as a CSV file.

## What it checks

| Check | Example |
| --- | --- |
| Density | A 9 oz box of 8 × 6 × 2 inches was billed as 30 lb. Steel that size weighs 27 lb. |
| Carrier limits | USPS recorded a length plus girth of 158 inches. Its limit is 130. |
| Highest possible bill | A 3 lb box of 14 × 10 × 6 inches was billed as 40 lb. USPS rules allow 3 lb at most, even with an inch added to every side. |
| Size as weight | A box of 2,106 cubic inches divided by 139 is 15.15 lb. A bill for 16 lb is right, and the page says so. |
| Flat fees | A charge of exactly $50.00 matches the USPS fee for hazmat labels. The page asks about that fee. |

Sometimes the carrier is right. A sealed box is often larger than the size printed on it, and carriers round each side up. The page tells you when that explains the charge, and which size to type next time.

## What it does not know

- It cannot see your parcel. It compares numbers.
- It does not know your rates, so it cannot say whether the amount is right.
- We found no figures on how often a dispute succeeds, so the page gives no odds.
- The rules were read on December 29, 2026. USPS changes its prices on January 17, 2027. The new fee amounts are not included yet.
- UPS surcharge amounts and the Shopify dispute steps are missing, because we could not confirm them on an official page.
- The table reader was tested with tables we wrote. It has not seen a real export from eBay or Pirate Ship. The page names the columns it used and lists the rows it left out, so check those first.

Each rule on the page links to its source. For USPS and FedEx that is the carrier. Most UPS rules come from the help pages of Pirate Ship, which sells UPS labels. The rules are in `src/engine/rules.json`, with the quote, the link and the date.

## Run it yourself

You need Node 22.18 or newer.

```sh
npm install
npm run dev
```

| Folder | Content |
| ------------ | ------------------------------------------------------ |
| `src/engine` | The rules, the checks, the letter and the table reader |
| `src/words` | Every sentence the page says |
| `src/sea` | The layers and the boxes, drawn in WebGL2 |
| `src/page` | The page for one box |
| `src/month` | The page for a table |

## Contribute

If a ruling is wrong, [open an issue](https://github.com/Galaxy-ghost/not-my-box/issues/new) with the weight, the size and the carrier. Leave out the tracking number and the address. If your export file is not understood, send its header row.

Before you send a pull request, run `npm run lint` and `npm run build`.

## Licence

The code is under the [MIT licence](LICENSE). The font is a subset of [Mona Sans](https://github.com/github/mona-sans) under the SIL Open Font License, and its licence is in `public/fonts`. Not My Box has no connection with USPS, UPS or FedEx.
