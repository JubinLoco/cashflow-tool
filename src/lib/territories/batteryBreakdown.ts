// Splits Skatteverket's monthly battery installations into what they actually were. The source
// only reports totals, so this rests on stated assumptions:
//   - every new solar installation comes with a battery,
//   - of the batteries beyond that, `retrofitShare` were added to existing solar and the rest
//     extend an existing battery,
//   - `incompatibleShare` of homes with solar but no battery already have a Huawei or Growatt
//     hybrid inverter, so FoxESS can't be fitted there.
// In months with more solar than battery installations (mostly 2021–2023, before batteries
// were standard) every battery counts as part of a new system.

export type Assumptions = { retrofitShare: number; incompatibleShare: number };
export const DEFAULT_ASSUMPTIONS: Assumptions = { retrofitShare: 0.7, incompatibleShare: 0.5 };

export type MonthInstalls = { month: string; solar: number; battery: number };

export type BatteryMonth = {
  month: string; // "YYYY-MM"
  solar: number;
  battery: number;
  newWithSolar: number;
  retrofit: number; // battery added to existing solar
  extension: number; // extra capacity on an existing battery
  addressable: number; // installs that could have been a FoxESS system
  masters: number | null; // DSEG FoxESS systems sold; null before sales data starts
  share: number | null; // masters / addressable
  withoutBattery: number; // solar homes still without a battery, cumulative to this month
  foxessPossible: number; // of those, the ones FoxESS can be fitted to
};

/** `installs` must be in month order, starting where the data starts (the running totals are
 * built from it). `masters` is DSEG's unit sales per month, or null when not comparable. */
export function batteryBreakdown(
  installs: MonthInstalls[],
  assumptions: Assumptions,
  masters: Record<string, number> | null,
): BatteryMonth[] {
  const firstSale = masters ? Object.keys(masters).sort()[0] : undefined;
  let withoutBattery = 0;
  return installs.map(({ month, solar, battery }) => {
    const newWithSolar = Math.min(solar, battery);
    const beyondNew = battery - newWithSolar;
    const retrofit = beyondNew * assumptions.retrofitShare;
    const addressable = newWithSolar + retrofit * (1 - assumptions.incompatibleShare);
    const sold = masters && firstSale && month >= firstSale ? (masters[month] ?? 0) : null;
    withoutBattery = Math.max(0, withoutBattery + solar - newWithSolar - retrofit);
    return {
      month,
      solar,
      battery,
      newWithSolar,
      retrofit,
      extension: beyondNew - retrofit,
      addressable,
      masters: sold,
      share: sold != null && addressable > 0 ? sold / addressable : null,
      withoutBattery,
      foxessPossible: withoutBattery * (1 - assumptions.incompatibleShare),
    };
  });
}
