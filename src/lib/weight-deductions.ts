export type DeductionDraft = { name: string; qty: string };

/**
 * Chargeable quantity = weighed quantity minus the named deductions. The chargeable figure is what
 * is saved on the truck, so every amount in the deal is calculated on it.
 */
export function chargeable(weighed: string, rows: DeductionDraft[]): { deducted: number; net: number; kept: { name: string; qty: number }[]; problem: string | null } {
  const w = Number(weighed);
  const kept: { name: string; qty: number }[] = [];
  let problem: string | null = null;
  for (const r of rows) {
    const name = r.name.trim(); const blank = r.qty.trim() === "";
    if (!name && blank) continue;
    const q = Number(r.qty);
    if (!name) problem ??= "Give each deduction a name";
    else if (blank || !Number.isFinite(q) || !(q > 0)) problem ??= `Enter the quantity to deduct for ${name}`;
    else kept.push({ name, qty: q });
  }
  const deducted = Math.round(kept.reduce((s, r) => s + r.qty, 0) * 1000) / 1000;
  const net = Math.round(((Number.isFinite(w) ? w : 0) - deducted) * 1000) / 1000;
  if (!problem && (!Number.isFinite(w) || !(w > 0))) problem = "Enter a positive quantity";
  if (!problem && !(net > 0)) problem = "Deductions cannot be equal to or more than the quantity";
  return { deducted, net, kept, problem };
}
