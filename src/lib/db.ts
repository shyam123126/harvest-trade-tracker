import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Pub = Database["public"];
export type DealSummary = Pub["Views"]["deal_summary"]["Row"];
export type TruckSummary = Pub["Views"]["truck_summary"]["Row"];
export type PartyBalance = Pub["Views"]["party_balances"]["Row"];
export type PaymentSummary = Pub["Views"]["payment_summary"]["Row"];
export type AdjustmentSummary = Pub["Views"]["adjustment_summary"]["Row"];
export type OwnLedgerRow = { id: string; account_id: string; party_name: string; entry_date: string; entry_no: string | null; description: string | null;
  is_reversal: boolean; deal_no: string | null; debit: number; credit: number; created_at: string };
export type SettlementSummary = Pub["Views"]["settlement_summary"]["Row"];
export type Expense = Pub["Views"]["expense_report"]["Row"];
export type DealLine = Pub["Views"]["deal_item_summary"]["Row"];
export type TruckItemDetail = Pub["Views"]["truck_item_details"]["Row"];
export type CrossDue = Pub["Views"]["deal_cross_dues"]["Row"];
export type PaymentAlert = Pub["Views"]["payment_alerts"]["Row"];
export type Party = Pub["Tables"]["parties"]["Row"];
export type Account = Pub["Tables"]["accounts"]["Row"];
export type PartyRole = Pub["Enums"]["party_role"];
export type DealStatus = Pub["Enums"]["deal_status"];
export type PaymentType = Pub["Enums"]["payment_type"];

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

function maybe<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const q = {
  deals: () => queryOptions({ queryKey: ["deals"], queryFn: async () =>
    must(await supabase.from("deal_summary").select("*").order("deal_date", { ascending: false }).order("deal_no", { ascending: false })) }),
  deal: (id: string) => queryOptions({ queryKey: ["deal", id], queryFn: async () =>
    maybe(await supabase.from("deal_summary").select("*").eq("id", id).maybeSingle()) }),
  trucks: (dealId: string) => queryOptions({ queryKey: ["trucks", dealId], queryFn: async () =>
    must(await supabase.from("truck_summary").select("*").eq("deal_id", dealId).order("created_at")) }),
  allTrucks: () => queryOptions({ queryKey: ["trucks", "all"], queryFn: async () =>
    must(await supabase.from("truck_summary").select("*").order("created_at")) }),
  expenses: (dealId: string) => queryOptions({ queryKey: ["expenses", dealId], queryFn: async () =>
    must(await supabase.from("expense_report").select("*").eq("deal_id", dealId).order("expense_date")) }),
  allExpenses: () => queryOptions({ queryKey: ["expenses", "all"], queryFn: async () =>
    must(await supabase.from("expense_report").select("*").order("expense_date", { ascending: false })) }),
  dealLedger: (dealId: string) => queryOptions({ queryKey: ["deal-ledger", dealId], queryFn: async () =>
    must(await supabase.from("deal_ledger").select("*").eq("deal_id", dealId).order("entry_date").order("created_at")) }),
  parties: () => queryOptions({ queryKey: ["parties"], queryFn: async () =>
    must(await supabase.from("party_balances").select("*").order("name")) }),
  party: (id: string) => queryOptions({ queryKey: ["party", id], queryFn: async () =>
    maybe(await supabase.from("parties").select("*, party_roles(role)").eq("id", id).maybeSingle()) }),
  partyLedger: (id: string) => queryOptions({ queryKey: ["party-ledger", id], queryFn: async () =>
    must(await supabase.from("party_ledger").select("*").eq("party_id", id).order("entry_date").order("created_at")) }),
  payments: () => queryOptions({ queryKey: ["payments"], queryFn: async () =>
    must(await supabase.from("payment_summary").select("*").order("payment_date", { ascending: false }).order("created_at", { ascending: false })) }),
  allocations: (paymentId: string) => queryOptions({ queryKey: ["allocations", paymentId], queryFn: async () =>
    must(await supabase.from("payment_allocations").select("*, deals(deal_no)").eq("payment_id", paymentId)) }),
  accounts: () => queryOptions({ queryKey: ["accounts"], queryFn: async () =>
    must(await supabase.from("accounts").select("*").order("name")) }),
  accountBalances: () => queryOptions({ queryKey: ["account-balances"], queryFn: async () =>
    must(await supabase.from("account_balances").select("*").order("name")) }),
  accountTxns: () => queryOptions({ queryKey: ["account-txns"], queryFn: async () =>
    must(await supabase.from("account_transactions").select("*").order("txn_date")) }),
  /** Every posting to our own books (purchase, sales, freight, expenses, GST): no party or cash accounts. */
  ownLedger: () => queryOptions({ queryKey: ["own-ledger"], queryFn: async () => {
    const out: OwnLedgerRow[] = [];
    for (let from = 0; ; from += 1000) {
      const page = must(await supabase.from("journal_lines")
        .select("id, debit, credit, accounts!inner(id, name, kind), journal_entries!inner(entry_date, entry_no, description, is_reversal, created_at, deals(deal_no))")
        .in("accounts.kind", ["purchase", "sales", "freight", "expense", "tax"]).order("id").range(from, from + 999));
      for (const r of page) out.push({ id: r.id, account_id: r.accounts.id, party_name: r.accounts.name, entry_date: r.journal_entries.entry_date, entry_no: r.journal_entries.entry_no,
        description: r.journal_entries.description, is_reversal: r.journal_entries.is_reversal, deal_no: r.journal_entries.deals?.deal_no ?? null,
        debit: r.debit, credit: r.credit, created_at: r.journal_entries.created_at });
      if (page.length < 1000) break;
    }
    return out.sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at));
  } }),
  commodities: () => queryOptions({ queryKey: ["commodities"], queryFn: async () =>
    must(await supabase.from("commodities").select("*").order("name")) }),
  commodityParams: () => queryOptions({ queryKey: ["commodity-params"], queryFn: async () =>
    must(await supabase.from("commodity_parameters").select("*").order("name")) }),
  dealParams: (dealId: string) => queryOptions({ queryKey: ["deal-params", dealId], queryFn: async () =>
    must(await supabase.from("deal_parameters").select("*").eq("deal_id", dealId)) }),
  dealItems: (dealId: string) => queryOptions({ queryKey: ["deal-items", dealId], queryFn: async () =>
    must(await supabase.from("deal_items").select("*").eq("deal_id", dealId).order("sort_order").order("created_at")) }),
  dealLines: (dealId: string) => queryOptions({ queryKey: ["deal-lines", dealId], queryFn: async () =>
    must(await supabase.from("deal_item_summary").select("*").eq("deal_id", dealId).order("line_no")) }),
  allDealLines: () => queryOptions({ queryKey: ["deal-lines", "all"], queryFn: async () =>
    must(await supabase.from("deal_item_summary").select("*").order("deal_id").order("line_no")) }),
  allTruckItems: () => queryOptions({ queryKey: ["truck-items", "all"], queryFn: async () =>
    must(await supabase.from("truck_item_details").select("*").order("truck_id")) }),
  truckItems: (dealId: string) => queryOptions({ queryKey: ["truck-items", dealId], queryFn: async () =>
    must(await supabase.from("truck_item_details").select("*").eq("deal_id", dealId)) }),
  truckDeductions: (dealId: string) => queryOptions({ queryKey: ["truck-deductions", dealId], queryFn: async () =>
    must(await supabase.from("truck_deductions").select("id, truck_id, deal_item_id, side, name, quantity, deal_trucks!inner(deal_id)").eq("deal_trucks.deal_id", dealId).order("created_at")) }),
  categories: () => queryOptions({ queryKey: ["categories"], queryFn: async () =>
    must(await supabase.from("expense_categories").select("*").order("name")) }),
  documents: (filter: { deal_id?: string; party_id?: string; payment_id?: string; expense_id?: string; settlement_id?: string }) => queryOptions({
    queryKey: ["documents", filter], queryFn: async () => {
      let qb = supabase.from("document_details").select("*").order("created_at", { ascending: false });
      if (filter.deal_id) qb = qb.contains("deal_ids", [filter.deal_id]);
      if (filter.party_id) qb = qb.contains("party_ids", [filter.party_id]);
      if (filter.payment_id) qb = qb.eq("payment_id", filter.payment_id);
      if (filter.expense_id) qb = qb.eq("expense_id", filter.expense_id);
      if (filter.settlement_id) qb = qb.eq("settlement_id", filter.settlement_id);
      return must(await qb);
    } }),
  adjustments: (filter: { deal_id?: string; party_id?: string }) => queryOptions({
    queryKey: ["adjustments", filter], queryFn: async () => {
      let qb = supabase.from("adjustment_summary").select("*").order("adj_date", { ascending: false }).order("created_at", { ascending: false });
      if (filter.deal_id) qb = qb.eq("deal_id", filter.deal_id);
      if (filter.party_id) qb = qb.eq("party_id", filter.party_id);
      return must(await qb);
    } }),
  settlements: (filter: { deal_id?: string; party_id?: string }) => queryOptions({
    queryKey: ["settlements", filter], queryFn: async () => {
      let qb = supabase.from("settlement_summary").select("*").order("settlement_date", { ascending: false }).order("created_at", { ascending: false });
      if (filter.deal_id) qb = qb.or(`from_deal_id.eq.${filter.deal_id},to_deal_id.eq.${filter.deal_id}`);
      if (filter.party_id) qb = qb.or(`from_party_id.eq.${filter.party_id},to_party_id.eq.${filter.party_id}`);
      return must(await qb);
    } }),
  crossDues: (dealId: string) => queryOptions({ queryKey: ["cross-dues", dealId], queryFn: async () =>
    must(await supabase.from("deal_cross_dues").select("*").eq("deal_id", dealId)) }),
  tallyMap: () => queryOptions({ queryKey: ["tally-map"], queryFn: async () => must(await supabase.from("tally_ledger_map").select("*")) }),
  tallyQueue: () => queryOptions({ queryKey: ["tally-queue"], queryFn: async () =>
    must(await supabase.from("tally_voucher_queue").select("*").order("entry_date", { ascending: false }).order("created_at", { ascending: false })) }),
  reminders: () => queryOptions({ queryKey: ["reminders"], queryFn: async () =>
    must(await supabase.from("payment_reminders").select("*, parties(name), deals(deal_no)").eq("status", "open").order("due_date").order("created_at")) }),
  paymentAlerts: () => queryOptions({ queryKey: ["payment-alerts"], queryFn: async () =>
    must(await supabase.from("payment_alerts").select("*").order("days_pending", { ascending: false })) }),
  businessProfile: () => queryOptions({ queryKey: ["business-profile"], queryFn: async () =>
    maybe(await supabase.from("business_profile").select("*").maybeSingle()) }),
  ewayBill: (truckId: string) => queryOptions({ queryKey: ["eway-bill", truckId], queryFn: async () => {
    const truck = maybe(await supabase.from("deal_trucks").select("id, deal_id, vehicle_no, lr_no, loading_date, transporter_id, distance_km, eway_doc_no, eway_doc_date, eway_bill_no").eq("id", truckId).maybeSingle());
    if (!truck) throw new Error("Truck not found");
    const deal = maybe(await supabase.from("deals").select("deal_no, supplier_id, buyer_id, s_invoice_no, s_invoice_date").eq("id", truck.deal_id).maybeSingle());
    if (!deal) throw new Error("Deal not found");
    const ids = [deal.supplier_id, deal.buyer_id, truck.transporter_id].filter((x): x is string => !!x);
    const parties = ids.length ? must(await supabase.from("parties").select("id, name, mobile, gstin, address, city, state, pincode").in("id", ids)) : [];
    const lines = must(await supabase.from("truck_eway_lines").select("*").eq("truck_id", truckId).order("sort_order"));
    const us = maybe(await supabase.from("business_profile").select("*").maybeSingle());
    const find = (id: string | null) => parties.find((x) => x.id === id) ?? null;
    return { truck, deal, lines, us, supplier: find(deal.supplier_id), buyer: find(deal.buyer_id), transporter: find(truck.transporter_id) };
  } }),
  /** Everything that happened on one day: cash/bank movement, payments, direct payments and trucks. */
  daybook: (day: string) => queryOptions({ queryKey: ["daybook", day], queryFn: async () => {
    const [accounts, payments, settlements, loaded, delivered] = await Promise.all([
      supabase.rpc("daybook_accounts", { _day: day }),
      supabase.from("payment_summary").select("*").eq("payment_date", day).order("created_at").order("id"),
      supabase.from("settlement_summary").select("*").eq("settlement_date", day).order("created_at").order("id"),
      supabase.from("truck_summary").select("*").eq("loading_date", day).neq("status", "cancelled").order("created_at").order("id"),
      supabase.from("truck_summary").select("*").eq("delivery_date", day).neq("status", "cancelled").order("created_at").order("id"),
    ]);
    const trucks = [...must(loaded), ...must(delivered)];
    const dealIds = [...new Set(trucks.map((t) => t.deal_id).filter((x): x is string => !!x))];
    const truckIds = [...new Set(trucks.map((t) => t.id).filter((x): x is string => !!x))];
    const deals = dealIds.length ? must(await supabase.from("deal_summary").select("id, deal_no, supplier_name, buyer_name, commodity_name, quantity_unit").in("id", dealIds)) : [];
    const items = truckIds.length ? must(await supabase.from("truck_item_details").select("*").in("truck_id", truckIds)) : [];
    return { accounts: must(accounts), payments: must(payments), settlements: must(settlements), loaded: must(loaded), delivered: must(delivered), deals, items };
  } }),
  reminderSettings: () => queryOptions({ queryKey: ["reminder-settings"], queryFn: async () =>
    maybe(await supabase.from("reminder_settings").select("*").maybeSingle()) }),
  tallyRuns: () => queryOptions({ queryKey: ["tally-runs"], queryFn: async () =>
    must(await supabase.from("tally_sync_runs").select("*").order("started_at", { ascending: false }).limit(50)) }),
  users: () => queryOptions({ queryKey: ["users"], queryFn: async () => {
    const profiles = must(await supabase.from("user_profiles").select("*").order("created_at"));
    const roles = must(await supabase.from("user_roles").select("*"));
    return profiles.map((p) => ({ ...p, roles: roles.filter((r) => r.user_id === p.id).map((r) => r.role) }));
  } }),
};

export function n(v: number | string | null | undefined): number {
  return Number(v ?? 0);
}

/** Party outstanding: balance > 0 means party owes us (receivable); < 0 we owe them (payable). */
export function outstandingLabel(balance: number): { text: string; tone: "good" | "bad" | "neutral" } {
  if (Math.abs(balance) < 0.005) return { text: "Settled", tone: "neutral" };
  return balance > 0 ? { text: "Receivable", tone: "good" } : { text: "Payable", tone: "bad" };
}
