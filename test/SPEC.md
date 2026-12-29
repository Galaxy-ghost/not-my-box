# Engine spec

One charge in, one ruling out. The caller supplies today's date. The engine uses no clock, storage, or network.

## Input and coverage

A `Charge` identifies the carrier, label source, service, seller's parcel, and carrier's reading. The parcel has a weight in ounces, three sides in inches, and a shape (box, mailer, or tube). The reading can omit weight, size, or both. The adjustment in cents, ship date, and notice date are optional. Evidence can include a receipt, scale photo, tape photo, or an earlier shipment of the same item.

Use the ship date, then the notice date, then today to look up rules. A missing notice date gives no dispute deadline. A missing or expired value disables the calculation that needs it. Name the specific missing rule in `notChecked`.

`scopeWords` describes the US services covered by the quotes in `rules.json`. For commercial USPS Ground Advantage and Priority Mail, keep only conclusions true for both when the service is unknown. Neither has a separate length limit. Conflicting sources leave Priority Mail tube dimensional weight unknown. FedEx covers Ground and Home Delivery. UPS uses the domestic services Pirate Ship sells and the published daily rate divisor.

## Size and weight

Compare sides longest first. Round the seller's sides up to whole inches. A reading is fair if every side is between that rounded side and one inch more, inclusive. Use the fair reading for the billing ceiling. If the carrier gave no size, add one inch to each rounded side. For any other reading, use the rounded seller's size.

The ceiling is the highest of the rounded weight, dimensional weight, and all applicable minimum billable weights at that size. For UPS, use 139 for daily rates and 166 for Pirate Ship. Other accounts can have a different divisor. Pirate Ship's 1,728 cubic inch exemption covers Ground and 3 Day Select. Allow for air service in the ceiling.

## Findings

A `Finding` records an id, side, strength, numbers, and rule references. The words come from those facts.

| Finding          | When it applies                                                                                                                                                                                                                            | Side and strength                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `over-limit`     | The reading exceeds a weight, length, or length plus girth limit that the seller's typed parcel meets. Ignore fair size readings for size limits.                                                                                          | Yours, strong                                                                                                                           |
| `density`        | The billed scale weight exceeds the heaviest matching solid block the size of the whole parcel, starting with granite. The block weighs at least 1 oz and more than the seller's parcel. Exclude dimensional and minimum billable weights. | Yours, proof above osmium, otherwise strong for boxes and tubes or hint for mailers                                                     |
| `cannot-contain` | The recorded diagonal falls more than 1 in short of the longest side, or recorded volume is below 85% of the seller's. Only supports a dispute if the billed weight exceeds the shipped weight.                                            | Yours, strong for boxes and hint for mailers and tubes                                                                                  |
| `minimum-weight` | The charge equals a minimum for handling, large, oversize, or unauthorized parcels.                                                                                                                                                        | Theirs, proof for the seller's size. A fair reading also explains the charge. Otherwise a note                                          |
| `dimensional`    | The seller's size explains the billed weight.                                                                                                                                                                                              | Theirs, proof. Strong for UPS daily rates and Pirate Ship matches that need air service                                                 |
| `size-is-weight` | The recorded size explains a weight above the seller's scale weight.                                                                                                                                                                       | Note, strong                                                                                                                            |
| `possible-size`  | The carrier gave no size and adding an inch to each rounded side explains the higher bill at the ceiling. Give the sides and pounds and ask which size they read.                                                                          | Note, strong                                                                                                                            |
| `rounding`       | The charge matches the seller's weight step. A correct label already paid for that step.                                                                                                                                                   | Theirs, proof of the step only                                                                                                          |
| `outer-size`     | A fair reading differs from the seller's dimensions.                                                                                                                                                                                       | Theirs, proof for rounding alone, strong for up to one extra inch                                                                       |
| `no-route`       | The billed weight exceeds the ceiling and the recorded size does not explain it as dimensional weight. If no size was read, mention the extra inch in the reason and letter.                                                               | Yours, strong at least 1 lb above the ceiling and 1.5 times the weight, or at least 0.5 lb above and 4 times the weight. Otherwise hint |
| `flat-fee`       | Exactly one fee matches the cents and its trigger can hold for the seller's or carrier's figures. Check USPS length, volume, and dimension noncompliance thresholds, handling, oversize, and maximum limits.                               | Note, strong                                                                                                                            |
| `slip`           | Swapping ounces and pounds, inches and centimetres, or dropping a decimal point explains a number.                                                                                                                                         | Note, hint                                                                                                                              |

## Ruling and text

Use the first applicable verdict.

1. `dispute` when a strong or proven objection stands after accounting for fair readings. Name any fair part. The letter gives the numbers, requests the scan and correction, and includes only selected evidence. Hints never enter the letter.
2. `different-question` when one applicable fee matches. Ask which fee the carrier applied and why.
3. `pay` when every changed measurement has an explanation beyond weight rounding alone. Say "They are probably right." if any necessary explanation falls short of proof. Otherwise say "Pay it." Give the rounded outside size and billed weight when known. If the label already said that, ask about the extra charge. With a typed amount, explain that account rates are unknown. There is no letter.
4. `ask` otherwise. For weight rounding alone, ask what the charge was for and leave the label weight blank in the letter. A smaller size alone cannot raise the price. With only an unmatched amount, ask for the weight and size. Make no unsupported claim.

Letters include placeholders for the tracking number and, for USPS, the Revenue Assurance ID. The route includes email and phone where known.

## Pasted tables

Read inches, cm, mm, ft, and m. Round converted lengths to 0.001 in. Refuse unknown units and partial measured sizes. In split weight columns, ounces of 16 or more must equal the pounds converted to ounces. Count that total once. Exclude seller dimensional and billable weights.

Ignore adjustment and charge metadata and original, old, or label amounts. Accept dollars and USD before or after the amount. Refuse other currencies and unreadable amounts. Refuse unsupported named carriers. Use the service to identify the carrier if the carrier is missing.

Accept ISO dates with optional times, English month names in either order, and US numeric dates. Read 25/11/2026 as November 25. Keep missing and unreadable dates null.
