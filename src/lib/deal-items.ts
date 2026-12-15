import { isWeightUnit, quantityLabel, unitInfo } from "./measurement-units";

/** An additional commodity on a deal; the deal's own columns hold the first one. */
export type DealItemDraft = {
  id: string | null; commodity_id: string; quantity_unit: string; expected_quantity: number | null;
  purchase_rate: number; purchase_rate_unit: string; selling_rate: number; selling_rate_unit: string;
  p_gst_pct: number; p_tax_inclusive: boolean; p_hsn: string;
  s_gst_pct: number; s_tax_inclusive: boolean; s_hsn: string;
};

export function emptyItem(): DealItemDraft {
  return { id: null, commodity_id: "", quantity_unit: "quintal", expected_quantity: null, purchase_rate: 0, purchase_rate_unit: "quintal",
    selling_rate: 0, selling_rate_unit: "quintal", p_gst_pct: 0, p_tax_inclusive: false, p_hsn: "", s_gst_pct: 0, s_tax_inclusive: false, s_hsn: "" };
}

/** Price for one of the commodity's own units. Mirrors public.item_unit_rate in the database. */
export function unitRate(rate: number, rateUnit: string, unit: string): number {
  if (!isWeightUnit(unit)) return rate;
  return (rate * unitInfo(unit).scale) / unitInfo(isWeightUnit(rateUnit) ? rateUnit : unit).scale;
}

/** Expected trade margin of one line: (selling − purchase) × expected quantity, before GST, freight and expenses. */
export function itemMargin(i: Pick<DealItemDraft, "expected_quantity" | "purchase_rate" | "purchase_rate_unit" | "selling_rate" | "selling_rate_unit" | "quantity_unit">): number {
  const spread = unitRate(Number(i.selling_rate) || 0, i.selling_rate_unit, i.quantity_unit) - unitRate(Number(i.purchase_rate) || 0, i.purchase_rate_unit, i.quantity_unit);
  return Math.round((Number(i.expected_quantity) || 0) * spread * 100) / 100;
}

/** First reason the extra commodities cannot be confirmed, or null when they are complete. */
export function itemsProblem(items: DealItemDraft[]): string | null {
  for (const [idx, i] of items.entries()) {
    const n = idx + 2;
    if (!i.commodity_id) return `Choose commodity ${n} or remove that line`;
    if (!(Number(i.purchase_rate) > 0) || !(Number(i.selling_rate) > 0)) return `Enter purchase and selling rates for commodity ${n}`;
    if (i.p_gst_pct < 0 || i.p_gst_pct > 100 || i.s_gst_pct < 0 || i.s_gst_pct > 100) return `GST % for commodity ${n} must be between 0 and 100`;
  }
  return null;
}

/** Quantities are totalled per measuring unit and never added across unlike units. */
export function quantityByUnit(rows: { quantity_unit: string | null; value: number | null | undefined }[]): string {
  const totals = new Map<string, number>();
  for (const r of rows) { const u = r.quantity_unit ?? "quintal"; totals.set(u, (totals.get(u) ?? 0) + Number(r.value ?? 0)); }
  return [...totals].map(([u, v]) => quantityLabel(v, u)).join(" · ") || quantityLabel(0, "quintal");
}
