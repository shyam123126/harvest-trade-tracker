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

/** What the payment window starts with when a reminder is turned into a payment. */
export function reminderPreset(r: { direction: string; party_id: string; deal_id: string | null; amount: number | null }, deal?: DealSides) {
  const collect = r.direction === "collect";
  const type: PaymentType = collect ? "buyer_receipt" : deal && deal.supplier_id !== r.party_id ? "transporter_payment" : "supplier_payment";
  const amount = r.amount ?? undefined;
  // Link the deal only when the amount fits what is still due on it; otherwise the user allocates it.
  const due = !deal ? 0 : collect ? (deal.buyer_id === r.party_id ? Number(deal.buyer_balance ?? 0) : 0) : (deal.supplier_id === r.party_id ? Number(deal.supplier_balance ?? 0) : 0);
  const dealId = deal?.id && amount && amount <= due + 0.005 ? deal.id : undefined;
  return { type, partyId: r.party_id, ...(amount ? { amount } : {}), ...(dealId ? { dealId } : {}) };
}

export const ALERT_LABEL: Record<string, string> = { buyer: "Buyer payment overdue", supplier: "Seller payment pending", freight: "Freight unpaid", transit: "Still in transit" };

/** Statuses the deal page lets the user pick by hand; completing and cancelling have their own buttons. */
export const DEAL_STAGES = ["confirmed", "loading", "in_transit", "partially_delivered", "delivered"] as const;

/** Entering the seller's quantity means loading is done, so a truck not yet on its way moves to in transit. */
export function loadedStatus(current: string | null | undefined): { status: "in_transit" } | Record<string, never> {
  return current == null || current === "pending_loading" || current === "loaded" ? { status: "in_transit" } : {};
}
