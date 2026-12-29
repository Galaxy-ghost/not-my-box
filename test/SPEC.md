# Engine spec

One charge in, one ruling out. Pure functions, no network, no storage, no clock (the caller passes today's date).

## Input

`Charge`: carrier (`usps` | `ups` | `fedex`), label source (`ebay` | `etsy` | `pirateship` | `shopify` | `shippo` | `usps` | `carrier`), what you shipped (`Parcel`), what they read (`Reading`, every part optional), service where it matters (USPS: `ground-advantage` | `priority`), amount charged in cents (optional), ship date and date of the notice (both optional), evidence the seller holds (`receipt` | `scalePhoto` | `tapePhoto` | `sameItemBefore`).

`Parcel`: weight in ounces, three sides in inches, shape (`box` | `mailer` | `tube`).
`Reading`: weight in ounces, three sides in inches.

Units are converted at the edge. Inside the engine weight is ounces and length is inches, always.

## Findings

Each check returns zero or one `Finding`: `id`, `side` (`yours` when it helps the seller, `theirs` when it helps the carrier, `note`), `strength` (`proof` | `strong` | `hint`), the numbers it used, and the id of every carrier rule it used. Text is written from the finding in a separate module. No check writes prose.

| id               | fires when                                                                                                                                                                                                    | side, strength                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `over-limit`     | the reading breaks the carrier's own maximum weight, length, or length plus girth                                                                                                                             | yours, proof                                                                                                                                                           |
| `density`        | billed scale weight divided by the outer volume of your box is above 2.7 g/cm3 (solid aluminium)                                                                                                              | yours. proof above 22.59 (osmium, densest element), strong otherwise                                                                                                   |
| `cannot-contain` | your box cannot be inside the box they read in any orientation: their diagonal is shorter than your longest side, or their volume is smaller than yours                                                       | yours, proof                                                                                                                                                           |
| `minimum-weight` | billed weight equals the carrier's minimum billable weight for additional handling, large, oversize or unauthorized parcels (UPS and FedEx: 40, 90 lb, by date)                                               | theirs, proof when YOUR box triggers that rule. note, strong when only THEIR reading triggers it, or when no size was read                                             |
| `size-is-weight` | billed weight equals dimensional weight of the size THEY read, and is above your scale weight                                                                                                                 | note, strong. The weight did not come from a scale. Argue the size, not the weight                                                                                     |
| `dimensional`    | billed weight equals dimensional weight of YOUR OWN box under the carrier's rule                                                                                                                              | theirs, proof                                                                                                                                                          |
| `rounding`       | billed weight equals your weight after the carrier's rounding                                                                                                                                                 | theirs, proof                                                                                                                                                          |
| `outer-size`     | each side they read is 0 to 1 in above yours after rounding up, and at least one is above                                                                                                                     | theirs, strong. Printed box sizes are inside sizes                                                                                                                     |
| `no-route`       | billed scale weight is above the highest weight the carrier's own rules can bill for your parcel (the ceiling: the highest of rounding, dimensional weight and any minimum billable weight your box triggers) | yours. strong when it is at least 1 lb above the ceiling and 1.5 times your weight, or at least half a pound above the ceiling and 4 times your weight. hint otherwise |
| `flat-fee`       | the amount equals one flat fee exactly                                                                                                                                                                        | note, strong. Says which rule the fee belongs to, and that weight is the wrong argument                                                                                |
| `neighbour`      | their size equals yours with one side longer by at least 2 in, or billed weight is above yours and no size was read                                                                                           | note, hint. A second parcel of the leftover size and weight would explain it                                                                                           |
| `slip`           | one number becomes yours after one common slip: ounces read as pounds, inches and centimetres swapped, a lost decimal point                                                                                   | note, hint                                                                                                                                                             |

Rules for honesty:

- A hint never appears in the dispute text. It is shown as "would explain", never as "happened".
- Density uses the outer volume, so the real contents would have to be denser still. Say so once.
- Density of a mailer or tube uses the same outer volume. A mailer is squashed, so its finding drops to `hint` unless it is above 22.59.
- Rules are looked up by the ship date, or by the notice date when the ship date is empty. A value outside its dates counts as null.
- USPS commercial Priority Mail tubes: official pages disagree on the divisor (139 and 166). Treat it as null.
- UPS divisor: 166 for Pirate Ship labels, 139 for every other label source. UPS publishes 139 for daily and 166 for retail rates, and the stricter one keeps a dispute safe.
- If a rule value is null in `rules.json`, the check that needs it does not run and the ruling lists it under `notChecked`.
- Density compares with the heaviest solid the reading still beats: aluminium, titanium, steel, copper, silver, lead, gold, osmium. "Heavier than solid steel" is then always true.
- "Billed scale weight" means the billed weight when `size-is-weight` and `dimensional` did not fire. For density, `minimum-weight` must not have fired either.

## Ruling

One of four, first match wins:

1. `dispute`: at least one `yours` finding with strength proof or strong, and no `theirs` proof that explains the same number.
2. `pay`: a `theirs` proof or strong finding explains every number that differs.
3. `different-question`: `flat-fee` fired and nothing else explains the amount.
4. `ask`: everything else. Ask for the scan image and a second reading.

With mixed results (the weight is wrong but the size is right) the ruling is `dispute`, and the result names the part that is fair.

## Dispute text

Built only from `yours` findings of strength proof or strong, plus facts the seller typed. States numbers, asks for the scan image and a corrected charge, lists evidence only when the seller ticked it. Placeholders in square brackets for the tracking number and the USPS Revenue Assurance ID. Length limit comes from the dispute route in `rules.json`, and the text is cut by dropping the weakest finding, never mid sentence. For `pay` there is no dispute text. For `ask` the text asks for the scan image and claims nothing.
