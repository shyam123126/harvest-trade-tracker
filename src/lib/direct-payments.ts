import { n, type SettlementSummary } from "./db";

export type DirectLine = { id: string; amount: number; partyName: string; dealId: string | null; dealNo: string | null };

/**
 * The direct payments behind a deal's "settled direct" figure, one line each, naming the
 * other party and the deal it was for (often a different deal). Display only: the total
 * comes from deal_summary, and these conditions mirror that view.
 */
export function directLines(rows: SettlementSummary[], dealId: string, supplierId: string | null, buyerId: string | null, side: "supplier" | "buyer"): DirectLine[] {
  const me = side === "supplier" ? supplierId : buyerId;
  if (!me || (side === "buyer" && buyerId === supplierId)) return [];
  const out: DirectLine[] = [];
  for (const r of rows) {
    if (r.status !== "posted" || !r.id) continue;
    const paidByMe = r.from_deal_id === dealId && r.from_party_id === me && !r.from_truck_id;
    const paidToMe = r.to_deal_id === dealId && r.to_party_id === me && !r.to_truck_id;
    if (!paidByMe && !paidToMe) continue;
    // A supplier is settled when someone pays them; a buyer when they pay someone.
    const counts = side === "supplier" ? paidToMe : paidByMe;
    const sign = paidByMe && paidToMe ? 0 : counts ? 1 : -1;
    if (!sign) continue;
    const other = paidByMe ? { name: r.to_party_name, deal: r.to_deal_id, no: r.to_deal_no } : { name: r.from_party_name, deal: r.from_deal_id, no: r.from_deal_no };
    const elsewhere = other.deal && other.deal !== dealId;
    out.push({ id: r.id, amount: sign * n(r.amount), partyName: other.name ?? "another party", dealId: elsewhere ? other.deal : null, dealNo: elsewhere ? other.no : null });
  }
  return out;
}
