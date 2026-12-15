import type { DealLine, DealSummary, Expense } from "./db";
import { unitInfo } from "./measurement-units";

type LineFields = Pick<DealLine, "deal_id" | "item_id" | "commodity_id" | "commodity_name" | "quantity_unit" | "loaded_quantity" | "delivered_quantity" | "purchase_amount" | "purchase_tax" | "sales_amount" | "sales_tax">;
type DealFields = Pick<DealSummary, "id" | "commodity_id" | "commodity_name" | "quantity_unit" | "loaded_quantity" | "delivered_quantity" | "purchase_amount" | "purchase_tax" | "sales_amount" | "sales_tax" | "net_profit" | "transport_exp" | "transport_exp_other">;
type ExpenseFields = Pick<Expense, "deal_id" | "paid_by" | "taxable" | "share_commodity_ids" | "split_basis">;

/** One commodity of one deal, for product-wise reports. Money comes from the database views; only the deal's shared costs are apportioned here. */
export type ProductRow<D> = {
  deal: D; commodity: string; unit: string; loaded: number; delivered: number;
  purchase: number; sales: number; purchaseTotal: number; salesTotal: number;
  /** This commodity's part of the deal's costs: freight by weight, each expense as chosen on it, adjustments by value. */
  costs: number; profit: number;
  /** Share of the deal's supplier-side / buyer-side payments and dues (by billed value). */
  supplierShare: number; buyerShare: number;
  /** True on the first row of this deal with this unit / this commodity and unit, so grouped reports count a deal once. */
  firstOfUnit: boolean; firstOfCommodity: boolean;
};

const v = (x: number | null | undefined) => Number(x ?? 0);
/** Each row's share of a total; when the total is zero the first row carries it all so sums still reconcile. */
function shares(values: number[]): number[] { return sharesAmong(values, values.map(() => true)); }
/** Shares limited to the rows marked `on`; the others get nothing. With nothing to weigh, the first marked row carries it all. */
function sharesAmong(values: number[], on: boolean[]): number[] {
  const total = values.reduce((s, x, i) => s + (on[i] ? x : 0), 0);
  const first = on.indexOf(true);
  return values.map((x, i) => (!on[i] ? 0 : total > 0 ? x / total : i === first ? 1 : 0));
}
const any = (xs: number[]) => xs.some((x) => x > 0);

/**
 * Expands deals into one row per commodity line; a deal without line data stays as a single row.
 * Our freight is shared by weight, each of our expenses between the commodities chosen on it (by value or by quantity),
 * and what remains (adjustments) by sales value, so the rows of a deal always add up to its net profit.
 */
export function productRows<D extends DealFields>(deals: D[], lines: LineFields[], expenses: ExpenseFields[] = []): ProductRow<D>[] {
  const byDeal = new Map<string, LineFields[]>();
  for (const l of lines) { if (!l.deal_id) continue; const a = byDeal.get(l.deal_id) ?? []; a.push(l); byDeal.set(l.deal_id, a); }
  const expByDeal = new Map<string, ExpenseFields[]>();
  for (const e of expenses) { if (!e.deal_id || e.paid_by !== "us") continue; const a = expByDeal.get(e.deal_id) ?? []; a.push(e); expByDeal.set(e.deal_id, a); }
  return deals.flatMap((d) => {
    const own = byDeal.get(d.id ?? "") ?? [];
    const ls: LineFields[] = own.length > 0 ? own : [{ deal_id: d.id, item_id: null, commodity_id: d.commodity_id, commodity_name: d.commodity_name, quantity_unit: d.quantity_unit, loaded_quantity: d.loaded_quantity,
      delivered_quantity: d.delivered_quantity, purchase_amount: d.purchase_amount, purchase_tax: d.purchase_tax, sales_amount: d.sales_amount, sales_tax: d.sales_tax }];
    const everyone = ls.map(() => true);
    // Value follows sales; before anything is delivered it follows purchase.
    const sales = ls.map((l) => v(l.sales_amount));
    const value = any(sales) ? sales : ls.map((l) => v(l.purchase_amount));
    // Quantity follows what was delivered; before delivery, what was loaded.
    const delivered = ls.map((l) => v(l.delivered_quantity));
    const qty = any(delivered) ? delivered : ls.map((l) => v(l.loaded_quantity));
    const info = ls.map((l) => unitInfo(l.quantity_unit ?? "quintal"));
    const kg = qty.map((x, i) => (info[i]?.weight ? x * (info[i]?.scale ?? 1) : 0));
    /** By quantity among the chosen rows: same unit compares directly, weight units compare in kg, unlike units fall back to value. */
    const byQuantity = (on: boolean[]) => {
      const units = new Set(ls.filter((_, i) => on[i]).map((l) => l.quantity_unit ?? "quintal"));
      if (units.size <= 1 && any(qty.filter((_, i) => on[i]))) return sharesAmong(qty, on);
      if (on.every((o, i) => !o || info[i]?.weight) && any(kg.filter((_, i) => on[i]))) return sharesAmong(kg, on);
      return sharesAmong(value, on);
    };
    const costs = ls.map(() => 0);
    const add = (amount: number, share: number[]) => share.forEach((s, i) => { costs[i] = (costs[i] ?? 0) + amount * s; });
    // Freight we bear: by weight carried; commodities not measured by weight take none unless nothing is.
    const freight = v(d.transport_exp) - v(d.transport_exp_other);
    add(freight, any(kg) ? shares(kg) : shares(value));
    let spent = 0;
    for (const e of expByDeal.get(d.id ?? "") ?? []) {
      const ids = e.share_commodity_ids ?? [];
      const picked = ls.map((l) => !!l.commodity_id && ids.includes(l.commodity_id));
      const on = picked.some(Boolean) ? picked : everyone;
      add(v(e.taxable), e.split_basis === "quantity" ? byQuantity(on) : sharesAmong(value, on));
      spent += v(e.taxable);
    }
    // What is left of the gap between trade margin and net profit: adjustments.
    add(v(d.sales_amount) - v(d.purchase_amount) - v(d.net_profit) - freight - spent, shares(value));
    const supShare = shares(ls.map((l) => v(l.purchase_amount) + v(l.purchase_tax)));
    const buyShare = shares(ls.map((l) => v(l.sales_amount) + v(l.sales_tax)));
    const seenUnit = new Set<string>(); const seenCommodity = new Set<string>();
    return ls.map((l, i) => {
      const unit = l.quantity_unit ?? "quintal"; const commodity = l.commodity_name ?? "—"; const ck = `${commodity}|${unit}`;
      const firstOfUnit = !seenUnit.has(unit); const firstOfCommodity = !seenCommodity.has(ck);
      seenUnit.add(unit); seenCommodity.add(ck);
      const c = costs[i] ?? 0;
      return { deal: d, commodity, unit, loaded: v(l.loaded_quantity), delivered: v(l.delivered_quantity), purchase: v(l.purchase_amount), sales: v(l.sales_amount),
        purchaseTotal: v(l.purchase_amount) + v(l.purchase_tax), salesTotal: v(l.sales_amount) + v(l.sales_tax), costs: c, profit: v(l.sales_amount) - v(l.purchase_amount) - c,
        supplierShare: supShare[i] ?? 0, buyerShare: buyShare[i] ?? 0, firstOfUnit, firstOfCommodity };
    });
  });
}
