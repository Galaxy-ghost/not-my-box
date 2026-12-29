const names: Record<string, string> = {
  additional_handling: "additional handling surcharge",
  oversize: "oversize charge",
  large_package: "large package surcharge",
  demand_surcharges: "peak season demand surcharge",
  unauthorized_demand_addition: "peak season surcharge for unauthorized packages",
  ground_unauthorized_package_charge: "unauthorized package charge",
  over_maximum_limits_charge: "over maximum limits charge",
  shipping_charge_correction_audit_fee: "shipping charge correction audit fee",
  overweight_or_oversize_item_fee: "overweight or oversize item fee",
  nonstandard_length_over_22_to_30_in: "nonstandard fee for a side over 22 in",
  nonstandard_length_over_30_in: "nonstandard fee for a side over 30 in",
  nonstandard_volume_over_2_cu_ft: "nonstandard fee for a box over 2 cubic feet",
  nonstandard_characteristics: "nonstandard characteristics fee",
  dimension_noncompliance: "dimension noncompliance fee",
  hazmat_noncompliance: "hazmat noncompliance fee",
};

/** Takes the `fee` of a flat-fee finding, such as "oversize.amount.zone_2". */
export function feeName(fee: string) {
  const name = names[fee.split(".")[0]!];
  if (!name) throw new Error(`No name for the fee ${fee}`);
  return name;
}
