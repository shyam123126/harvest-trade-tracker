import { today } from "./format";

/** A usable YYYY-MM-DD day, or today when the address holds nothing sensible. */
export function validDay(v: string | undefined): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return today();
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? today() : v;
}

/** The day `by` days after (or before, when negative) the given day. */
export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** Receipts bring money in; every other payment type takes money out. */
export function isMoneyIn(type: string | null | undefined): boolean {
  return type === "buyer_receipt" || type === "other_receipt";
}

type AccountDay = { opening: number | null; money_in: number | null; money_out: number | null; closing: number | null };
/** The day's total line across cash and bank accounts; each account's own figures come from the database. */
export function dayTotals(rows: AccountDay[]) {
  const sum = (k: keyof AccountDay) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  return { opening: sum("opening"), moneyIn: sum("money_in"), moneyOut: sum("money_out"), closing: sum("closing") };
}
