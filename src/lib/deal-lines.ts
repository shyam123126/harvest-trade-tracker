import type { DealLine, DealSummary } from "./db";

type LineFields = Pick<DealLine, "deal_id" | "item_id" | "commodity_name" | "quantity_unit" | "loaded_quantity" | "delivered_quantity" | "purchase_amount" | "purchase_tax" | "sales_amount" | "sales_tax">;
type DealFields = Pick<DealSummary, "id" | "commodity_name" | "quantity_unit" | "loaded_quantity" | "delivered_quantity" | "purchase_amount" | "purchase_tax" | "sales_amount" | "sales_tax" | "net_profit">;

/** One commodity of one deal, for product-wise reports. Money comes from the database views; only the deal's shared costs are apportioned here. */
export type ProductRow<D> = {
  deal: D; commodity: string; unit: string; loaded: number; delivered: number;
  purchase: number; sales: number; purchaseTotal: number; salesTotal: number;
  /** Share of the deal's freight, expenses and adjustments carried by this commodity (by sales value). */
  costs: number; profit: number;
  /** Share of the deal's supplier-side / buyer-side payments and dues (by billed value). */
  supplierShare: number; buyerShare: number;
  /** True on the first row of this deal with this unit / this commodity and unit, so grouped reports count a deal once. */
  firstOfUnit: boolean; firstOfCommodity: boolean;
};

const v = (x: number | null | undefined) => Number(x ?? 0);
/** Each row's share of a total; when the total is zero the first row carries it all so sums still reconcile. */
function shares(values: number[]): number[] {
  const total = values.reduce((s, x) => s + x, 0);
  return values.map((x, i) => (total > 0 ? x / total : i === 0 ? 1 : 0));
}

/** Expands deals into one row per commodity line; a deal without line data stays as a single row. */
export function productRows<D extends DealFields>(deals: D[], lines: LineFields[]): ProductRow<D>[] {
  const byDeal = new Map<string, LineFields[]>();
  for (const l of lines) { if (!l.deal_id) continue; const a = byDeal.get(l.deal_id) ?? []; a.push(l); byDeal.set(l.deal_id, a); }
  return deals.flatMap((d) => {
    const own = byDeal.get(d.id ?? "") ?? [];
    const ls: LineFields[] = own.length > 0 ? own : [{ deal_id: d.id, item_id: null, commodity_name: d.commodity_name, quantity_unit: d.quantity_unit, loaded_quantity: d.loaded_quantity,
      delivered_quantity: d.delivered_quantity, purchase_amount: d.purchase_amount, purchase_tax: d.purchase_tax, sales_amount: d.sales_amount, sales_tax: d.sales_tax }];
    // Shared costs follow sales value; before anything is delivered they follow purchase value.
    const salesSum = ls.reduce((s, l) => s + v(l.sales_amount), 0);
    const costShare = shares(ls.map((l) => (salesSum > 0 ? v(l.sales_amount) : v(l.purchase_amount))));
    const supShare = shares(ls.map((l) => v(l.purchase_amount) + v(l.purchase_tax)));
    const buyShare = shares(ls.map((l) => v(l.sales_amount) + v(l.sales_tax)));
    // What the deal's net profit differs from its trade margin by: freight, expenses and adjustments.
    const shared = v(d.sales_amount) - v(d.purchase_amount) - v(d.net_profit);
    const seenUnit = new Set<string>(); const seenCommodity = new Set<string>();
    return ls.map((l, i) => {
      const unit = l.quantity_unit ?? "quintal"; const commodity = l.commodity_name ?? "—"; const ck = `${commodity}|${unit}`;
      const firstOfUnit = !seenUnit.has(unit); const firstOfCommodity = !seenCommodity.has(ck);
      seenUnit.add(unit); seenCommodity.add(ck);
      const costs = shared * (costShare[i] ?? 0);
      return { deal: d, commodity, unit, loaded: v(l.loaded_quantity), delivered: v(l.delivered_quantity), purchase: v(l.purchase_amount), sales: v(l.sales_amount),
        purchaseTotal: v(l.purchase_amount) + v(l.purchase_tax), salesTotal: v(l.sales_amount) + v(l.sales_tax), costs, profit: v(l.sales_amount) - v(l.purchase_amount) - costs,
        supplierShare: supShare[i] ?? 0, buyerShare: buyShare[i] ?? 0, firstOfUnit, firstOfCommodity };
    });
  });
}
