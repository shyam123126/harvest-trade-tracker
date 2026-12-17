import type { PaymentType } from "@/lib/db";

/** Adds days to a yyyy-mm-dd date in local time. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const x = new Date(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

/** Open reminders split by their date: before today, today, and later. */
export function groupReminders<T extends { due_date: string }>(rows: T[], today: string) {
  return {
    overdue: rows.filter((r) => r.due_date < today),
    dueToday: rows.filter((r) => r.due_date === today),
    upcoming: rows.filter((r) => r.due_date > today),
  };
}

/** The bell counts only what needs attention now: reminders due today or earlier, plus automatic alerts. */
export function bellCount(rows: { due_date: string }[], alertCount: number, today: string): number {
  const g = groupReminders(rows, today);
  return g.overdue.length + g.dueToday.length + alertCount;
}

type DealSides = { id: string | null; supplier_id: string | null; buyer_id: string | null; supplier_balance: number | null; buyer_balance: number | null };

/** What is still due on a deal for this party: the side the reminder is about when the party is on it, else the party's other side. */
export function dealDue(deal: DealSides, partyId: string, direction: string): { amount: number; label: "to receive" | "to pay"; matches: boolean } {
  const asBuyer = deal.buyer_id === partyId, asSupplier = deal.supplier_id === partyId;
  const receive = (direction === "collect" && asBuyer) || !asSupplier;
  const amount = Math.max(0, Number((receive ? deal.buyer_balance : deal.supplier_balance) ?? 0));
  return { amount, label: receive ? "to receive" : "to pay", matches: receive === (direction === "collect") };
}

/** Total still due on the chosen deals, counting only the side the reminder is about. */
export function selectedDue(deals: DealSides[], ids: string[], partyId: string, direction: string): number {
  return deals.filter((d) => d.id && ids.includes(d.id)).map((d) => dealDue(d, partyId, direction)).filter((x) => x.matches).reduce((a, x) => a + x.amount, 0);
}

type ReminderPreset = { type: PaymentType; partyId: string; amount?: number; dealId?: string; split?: { dealId: string; amount: number }[] };

/** What the payment window starts with when a reminder is turned into a payment. */
export function reminderPreset(r: { direction: string; party_id: string; deal_id: string | null; amount: number | null }, linked?: DealSides | DealSides[]): ReminderPreset {
  const deals = linked ? (Array.isArray(linked) ? linked : [linked]) : [];
  const deal = deals[0];
  const collect = r.direction === "collect";
  const type: PaymentType = collect ? "buyer_receipt" : deal && deal.supplier_id !== r.party_id ? "transporter_payment" : "supplier_payment";
  const amount = r.amount ?? undefined;
  const base = { type, partyId: r.party_id, ...(amount ? { amount } : {}) };
  if (!amount || type === "transporter_payment") return base;
  // Link deals only when the amount fits what is still due on them, filled in order; otherwise the user allocates it.
  let left = amount;
  const split: { dealId: string; amount: number }[] = [];
  for (const d of deals) {
    const due = dealDue(d, r.party_id, r.direction);
    const part = Math.round(Math.min(left, due.matches ? due.amount : 0) * 100) / 100;
    if (d.id && part > 0) { split.push({ dealId: d.id, amount: part }); left -= part; }
  }
  if (left > 0.005 || split.length === 0) return base;
  return split.length === 1 ? { ...base, dealId: split[0]!.dealId } : { ...base, split };
}

export const ALERT_LABEL: Record<string, string> = { buyer: "Buyer payment overdue", supplier: "Seller payment pending", freight: "Freight unpaid", transit: "Still in transit" };

/** Statuses the deal page lets the user pick by hand; completing and cancelling have their own buttons. */
export const DEAL_STAGES = ["confirmed", "loading", "in_transit", "partially_delivered", "delivered"] as const;

/** Entering the seller's quantity means loading is done, so a truck not yet on its way moves to in transit. */
export function loadedStatus(current: string | null | undefined): { status: "in_transit" } | Record<string, never> {
  return current == null || current === "pending_loading" || current === "loaded" ? { status: "in_transit" } : {};
}
