import type { PartyRole } from "@/lib/db";

type P = { id: string | null; name: string | null; active: boolean | null };
type D = { supplier_id: string | null; buyer_id: string | null; status: string | null };
type T = { transporter_id: string | null; status: string | null };

/** Every active party, most frequent in the given role first (by deals, or trucks for transporters), then by name. */
export function rankParties<X extends P>(parties: X[], role: PartyRole | undefined, deals: D[], trucks: T[]): { party: X; count: number }[] {
  const counts = new Map<string, number>();
  const bump = (id: string | null) => { if (id) counts.set(id, (counts.get(id) ?? 0) + 1); };
  if (role === "supplier") deals.filter((d) => d.status !== "cancelled" && d.status !== "draft").forEach((d) => bump(d.supplier_id));
  else if (role === "buyer") deals.filter((d) => d.status !== "cancelled" && d.status !== "draft").forEach((d) => bump(d.buyer_id));
  else if (role === "transporter") trucks.filter((t) => t.status !== "cancelled").forEach((t) => bump(t.transporter_id));
  return parties.filter((p) => p.active)
    .map((party) => ({ party, count: counts.get(party.id ?? "") ?? 0 }))
    .sort((a, b) => b.count - a.count || (a.party.name ?? "").localeCompare(b.party.name ?? ""));
}
