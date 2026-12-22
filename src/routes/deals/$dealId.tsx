import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { FileText, Paperclip, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { AppShell } from "@/components/crm/app-shell";
import { DealForm } from "@/components/crm/deal-form";
import { TruckDialog } from "@/components/crm/truck-form";
import { FreightWeightDialog, type FreightWeightTruck } from "@/components/crm/freight-weight-dialog";
import { EwayBillDialog } from "@/components/crm/eway-bill-dialog";
import { ExpenseDialog } from "@/components/crm/expense-form";
import { PaymentDialog, type PaymentPreset } from "@/components/crm/payment-form";
import { AdjustmentsList } from "@/components/crm/adjustment-form";
import { WeightDialog, type WeighItem, type WeighMode, type WeighTruck } from "@/components/crm/weight-dialog";
import { DocumentsPanel } from "@/components/crm/documents-panel";
import { SettlementsList } from "@/components/crm/settlement-form";
import { DealParametersPanel } from "@/components/crm/deal-parameters";
import { DealBreakdown } from "@/components/crm/deal-breakdown";
import { LedgerTable } from "@/components/crm/ledger-table";
import { Empty, Field, Money, Section, StatCard, StatusBadge } from "@/components/crm/ui-bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEAL_STAGES } from "@/lib/reminders";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { q, n, type DealLine, type DealSummary, type TruckSummary } from "@/lib/db";
import { quantityByUnit } from "@/lib/deal-items";
import { directLines } from "@/lib/direct-payments";
import { fmtDate, inr, kg, labelize, num } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { isWeightUnit, quantityLabel, unitInfo, fromStoredQuantity } from "@/lib/measurement-units";

type Side = Database["public"]["Enums"]["expense_side"];
type TruckRow = Database["public"]["Tables"]["deal_trucks"]["Row"];
type ExpenseRow = Database["public"]["Tables"]["deal_expenses"]["Row"];
const TABS = ["supplier", "buyer", "transport", "accounts", "ledger", "activity", "documents"];
const paidByLabel = (value: string | null | undefined) => value === "supplier" ? "Seller" : value === "buyer" ? "Buyer" : "Us";

export const Route = createFileRoute("/deals/$dealId")({
  validateSearch: z.object({ tab: z.string().optional() }),
  head: () => pageHead("Deal", "Deal details: supplier, buyer, transportation, ledger and profit."),
  component: () => <AppShell title="Deal"><DealBody /></AppShell>,
});

function DealBody() {
  const { dealId } = Route.useParams();
  const { tab } = Route.useSearch();
  const nav = Route.useNavigate();
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries();
  const deal = useQuery(q.deal(dealId));
  const trucks = useQuery(q.trucks(dealId));
  const expenses = useQuery(q.expenses(dealId));
  const ledger = useQuery(q.dealLedger(dealId));
  const dealLines = useQuery(q.dealLines(dealId));
  const truckItems = useQuery(q.truckItems(dealId));
  const deductions = useQuery(q.truckDeductions(dealId));
  const rateUnit = useQuery({
    queryKey: ["deal-rate-unit", dealId],
    queryFn: async () => {
      const r = await supabase.from("deals").select("purchase_rate_unit").eq("id", dealId).single();
      if (r.error) throw new Error(r.error.message);
      return r.data.purchase_rate_unit;
    },
  });
  const [editOpen, setEditOpen] = useState(false);
  const [truckOpen, setTruckOpen] = useState(false);
  const [freightQty, setFreightQty] = useState<FreightWeightTruck | null>(null);
  const [ewayTruck, setEwayTruck] = useState<string | null>(null);
  const [truckEdit, setTruckEdit] = useState<TruckRow | null>(null);
  const [expOpen, setExpOpen] = useState(false);
  const [expSide, setExpSide] = useState<Side>("supplier");
  const [expEdit, setExpEdit] = useState<ExpenseRow | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [proof, setProof] = useState<{ title: string; link: { expense_id: string; deal_id: string } } | null>(null);
  const [weigh, setWeigh] = useState<{ mode: WeighMode; truck: WeighTruck; item?: WeighItem } | null>(null);
  const [preset, setPreset] = useState<PaymentPreset>({});
  const raw = useQuery({
    queryKey: ["deal", dealId, "raw"], enabled: editOpen,
    queryFn: async () => { const r = await supabase.from("deals").select("*").eq("id", dealId).maybeSingle(); if (r.error) throw new Error(r.error.message); return r.data; },
  });

  if (deal.isLoading) return <p className="text-sm text-muted-foreground">Loading deal…</p>;
  const d = deal.data;
  if (!d) return <Empty>This deal could not be found. <Link to="/deals" className="text-primary">Back to deals</Link></Empty>;
  const weightBased = isWeightUnit(d.quantity_unit);
  const unit = unitInfo(d.quantity_unit);
  const locked = d.status === "cancelled";
  const active = TABS.includes(tab ?? "") ? (tab as string) : "supplier";
  const tr = trucks.data ?? [];
  const ex = expenses.data ?? [];
  const led = ledger.data ?? [];
  const lines = dealLines.data ?? [];
  const extras = lines.filter((l) => l.item_id);
  const multi = extras.length > 0;
  const mainName = lines.find((l) => !l.item_id)?.commodity_name ?? d.commodity_name ?? "";
  const ti = truckItems.data ?? [];
  const loadOf = (truckId: string | null, itemId: string | null) => ti.find((x) => x.truck_id === truckId && x.deal_item_id === itemId);
  /** Unloaded kilograms of the additional weight commodities on each truck; freight by rate follows total weight. */
  const weighTruck = (t: TruckSummary): WeighTruck => ({ id: t.id ?? "", vehicle_no: t.vehicle_no ?? "", supplier_net_kg: t.supplier_net_kg, buyer_net_kg: t.buyer_net_kg,
    supplier_quantity: t.supplier_quantity, buyer_quantity: t.buyer_quantity, loading_date: t.loading_date, delivery_date: t.delivery_date, status: t.status });
  /** "Weighed 500 − Moisture 6, Bags 4" under a truck's chargeable quantity; shown only when deductions exist. */
  const dedNote = (truckId: string | null, itemId: string | null, side: "supplier" | "buyer", net: number | string | null | undefined, toShown: (x: number) => number) => {
    const rows = (deductions.data ?? []).filter((x) => x.truck_id === truckId && x.deal_item_id === itemId && x.side === side);
    if (rows.length === 0) return null;
    const total = rows.reduce((t, x) => t + n(x.quantity), 0);
    return <div className="text-xs font-normal text-muted-foreground">Weighed {num(toShown(n(net) + total))} − {rows.map((x) => `${x.name} ${num(toShown(n(x.quantity)))}`).join(", ")}</div>;
  };
  /** Rows for the additional commodities carried by one truck, on the loading or unloading side. */
  const toShown = (x: number) => (isWeightUnit(d?.quantity_unit) ? fromStoredQuantity(x, d?.quantity_unit ?? "quintal") : x);
  const extraRows = (t: TruckSummary, mode: WeighMode) => extras.map((l) => {
    const row = loadOf(t.id, l.item_id);
    const qty = mode === "loading" ? row?.supplier_quantity : row?.buyer_quantity;
    const has = qty != null && n(qty) > 0;
    const u = unitInfo(l.quantity_unit);
    return (
      <TableRow key={`${t.id}-${l.item_id}`} className="bg-muted/30">
        <TableCell className="pl-8 text-sm">{l.commodity_name}</TableCell><TableCell />
        <TableCell className="text-right tabular-nums">{has ? `${num(qty)} ${u.short}` : "—"}{has && dedNote(t.id, l.item_id, mode === "loading" ? "supplier" : "buyer", qty, (x) => x)}</TableCell>
        <TableCell className="text-right tabular-nums">{has ? (u.weight ? num(n(qty) * u.scale) : u.short) : "—"}</TableCell>
        <TableCell className="no-print text-right">{!locked && t.id && l.item_id && <Button size="sm" variant={has ? "ghost" : "outline"} aria-label={`${has ? "Edit" : "Enter"} ${l.commodity_name ?? ""} quantity for ${t.vehicle_no ?? ""}`}
          onClick={() => setWeigh({ mode, truck: weighTruck(t), item: { deal_item_id: l.item_id ?? "", name: l.commodity_name ?? "", unit: l.quantity_unit ?? "quintal", supplier_quantity: row?.supplier_quantity ?? null, buyer_quantity: row?.buyer_quantity ?? null } })}>{has ? "Edit quantity" : "Enter quantity"}</Button>}</TableCell>
      </TableRow>
    );
  });
  const extraCell = (t: TruckSummary, side: "supplier" | "buyer") => extras.map((l) => {
    const row = loadOf(t.id, l.item_id); const qty = side === "supplier" ? row?.supplier_quantity : row?.buyer_quantity;
    return qty == null || (side === "supplier" && n(qty) === 0) ? null : <div key={l.item_id} className="whitespace-nowrap text-xs font-normal text-muted-foreground">{l.commodity_name} {quantityLabel(qty, l.quantity_unit)}</div>;
  });

  function pay(p: PaymentPreset) { setPreset(p); setPayOpen(true); }
  function addExpense(side: Side) { setExpSide(side); setExpEdit(null); setExpOpen(true); }
  async function editExpense(id: string) {
    const r = await supabase.from("deal_expenses").select("*").eq("id", id).single();
    if (r.error) { toast.error(r.error.message); return; }
    setExpSide(r.data.side); setExpEdit(r.data); setExpOpen(true);
  }
  async function editTruck(id: string) {
    const r = await supabase.from("deal_trucks").select("*").eq("id", id).single();
    if (r.error) { toast.error(r.error.message); return; }
    setTruckEdit(r.data); setTruckOpen(true);
  }
  async function removeRow(table: "deal_trucks" | "deal_expenses", id: string, what: string) {
    if (!window.confirm(`Remove this ${what}? Its accounting entry will be reversed.`)) return;
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success(`${labelize(what)} removed`); refresh();
  }
  async function setStatus(patch: Database["public"]["Tables"]["deals"]["Update"], msg: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    const { error } = await supabase.from("deals").update(patch).eq("id", dealId);
    if (error) { toast.error(error.message); return; }
    toast.success(msg); refresh();
  }

  /** In a deal with several commodities: which of them share an expense and how it is split. */
  const shareNote = (e: { share_commodity_ids: string[] | null; split_basis: string | null }) => {
    const names = [...new Map(lines.filter((l) => l.commodity_id).map((l) => [l.commodity_id ?? "", l.commodity_name ?? ""])).entries()];
    if (names.length < 2) return null;
    const picked = names.filter(([id]) => (e.share_commodity_ids ?? []).includes(id));
    const many = picked.length === 0 || picked.length > 1;
    return <span className="block text-xs text-muted-foreground">{picked.length === 0 ? "All commodities" : picked.map(([, nm]) => nm).join(", ")}{many ? ` · by ${e.split_basis === "quantity" ? "quantity" : "value"}` : ""}</span>;
  };
  const expenseList = (side: Side, title: string) => {
    const rows = ex.filter((e) => e.side === side);
    return (
      <Section title={title} actions={!locked && <Button size="sm" variant="outline" onClick={() => addExpense(side)}><Plus className="h-4 w-4" />Add expense</Button>}>
        {rows.length === 0 ? <Empty>No expenses recorded here.</Empty> : (
          <div className="overflow-x-auto"><Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Category</TableHead><TableHead>Paid to</TableHead><TableHead>Borne by</TableHead><TableHead>Note</TableHead>
              <TableHead className="text-right">Amount</TableHead><TableHead className="text-right">GST</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="no-print" /></TableRow></TableHeader>
            <TableBody>{rows.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap">{fmtDate(e.expense_date)}</TableCell><TableCell>{e.category_name}{shareNote(e)}</TableCell>
                <TableCell>{e.payee_name ?? "—"}</TableCell><TableCell>{paidByLabel(e.paid_by)}{e.payer !== e.paid_by && <span className="block text-xs text-muted-foreground">paid by {paidByLabel(e.payer)}</span>}</TableCell><TableCell>{e.description}</TableCell>
                <TableCell className="text-right tabular-nums">{inr(e.taxable)}</TableCell><TableCell className="text-right tabular-nums">{inr(e.tax)}</TableCell>
                <TableCell className="text-right tabular-nums">{inr(e.total)}</TableCell>
                <TableCell className="no-print whitespace-nowrap text-right">{e.id && <Button size="sm" variant="ghost" onClick={() => setProof({ title: `Proof · ${e.category_name ?? "Expense"} ${inr(e.total)}`, link: { expense_id: e.id ?? "", deal_id: dealId } })}><Paperclip className="h-4 w-4" />Proof</Button>}{!locked && e.id && <>
                  <Button size="icon" variant="ghost" aria-label="Edit expense" onClick={() => void editExpense(e.id ?? "")}><Pencil className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" aria-label="Remove expense" onClick={() => void removeRow("deal_expenses", e.id ?? "", "expense")}><Trash2 className="h-4 w-4" /></Button>
                </>}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
        )}
      </Section>
    );
  };

  const editDialog = (
<Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader><DialogTitle>Edit {d.deal_no}</DialogTitle></DialogHeader>
          {raw.data ? <DealForm deal={raw.data} onCancel={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); refresh(); }} /> : <p className="text-sm text-muted-foreground">Loading…</p>}
        </DialogContent>
      </Dialog>
  );
  if (d.status === "draft") return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl font-semibold">{d.deal_no}</h2><StatusBadge s="draft" /></div>
        <Button onClick={() => setEditOpen(true)}>Continue editing</Button>
      </div>
      <p className="rounded-md border bg-muted p-3 text-sm">This is an unfinished draft. Your saved details are below. Continue editing to add more, then confirm when ready. No deal accounting is posted while it is a draft.</p>
      <Section title="Saved draft details">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Deal date">{fmtDate(d.deal_date)}</Field>
          <Field label="Commodity">{d.commodity_name ?? "Not entered"}</Field>
          <Field label="Supplier">{d.supplier_name ?? "Not entered"}</Field>
          <Field label="Buyer">{d.buyer_name ?? "Not entered"}</Field>
          <Field label="Purchase rate">{n(d.purchase_rate) > 0 ? inr(d.purchase_rate) : "Not entered"}</Field>
          <Field label="Selling rate">{n(d.selling_rate) > 0 ? inr(d.selling_rate) : "Not entered"}</Field>
          <Field label="Remarks">{d.remarks ?? "Not entered"}</Field>
        </div>
      </Section>
      <Button variant="outline" asChild><Link to="/deals">Back to deals</Link></Button>
      {editDialog}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold">{d.deal_no}</h2><StatusBadge s={d.status} /><StatusBadge s={d.payment_status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{d.commodity_name} · {d.supplier_name} → {d.buyer_name} · {fmtDate(d.deal_date)}</p>
          {(d.loading_location || d.delivery_location) && <p className="text-xs text-muted-foreground">{d.loading_location ?? "—"} to {d.delivery_location ?? "—"}</p>}
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          {!locked && d.status && (
            <Select value={d.status} onValueChange={(v) => { if (v !== d.status) void setStatus(d.status === "completed" ? { status: v as (typeof DEAL_STAGES)[number], is_finalized: false } : { status: v as (typeof DEAL_STAGES)[number] },
              `Status changed to ${labelize(v)}`, d.status === "completed" ? "Reopen this completed deal? Its profit goes back to an estimate." : undefined); }}>
              <SelectTrigger aria-label="Deal status" className="h-8 w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                {DEAL_STAGES.map((s) => <SelectItem key={s} value={s}>{labelize(s)}</SelectItem>)}
                {d.status === "completed" && <SelectItem value="completed">Completed</SelectItem>}
              </SelectContent>
            </Select>
          )}
          {!locked && d.status !== "completed" && (
            <Button size="sm" variant="outline" onClick={() => void setStatus({ status: "completed", is_finalized: true }, "Deal marked completed", "Mark this deal as completed? Its profit becomes final.")}>Mark completed</Button>
          )}
          {!locked && <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}><Pencil className="h-4 w-4" />Edit</Button>}
          <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" />Print</Button>
          {!locked && <Button size="sm" variant="ghost" className="text-loss" onClick={() => void setStatus({ status: "cancelled" }, "Deal cancelled", "Cancel this deal? All its accounting entries will be reversed.")}>Cancel deal</Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Loaded quantity" value={multi ? quantityByUnit(lines.map((l) => ({ quantity_unit: l.quantity_unit, value: l.loaded_quantity }))) : quantityLabel(d.loaded_quantity, d.quantity_unit)} hint={`${n(d.truck_count)} truck(s)`} />
        <StatCard label="Delivered quantity" value={multi ? quantityByUnit(lines.map((l) => ({ quantity_unit: l.quantity_unit, value: l.delivered_quantity }))) : quantityLabel(d.delivered_quantity, d.quantity_unit)} hint={`${n(d.delivered_trucks)} of ${n(d.truck_count)} delivered`} />
        <StatCard label="Shortage" value={multi ? quantityByUnit(lines.map((l) => ({ quantity_unit: l.quantity_unit, value: l.shortage_quantity }))) : quantityLabel(d.shortage_quantity, d.quantity_unit)} hint={multi ? "Loaded less delivered, all commodities" : weightBased ? `${num(d.shortage_pct)}% of loaded` : "Loaded quantity less delivered quantity"} tone={(multi ? lines.some((l) => n(l.shortage_quantity) > 0) : n(d.shortage_quantity) > 0) ? "bad" : "neutral"} />
        <StatCard label={d.is_final ? "Net profit (final)" : "Net profit (estimate)"} value={inr(d.net_profit)} hint={`${num(d.margin_pct, 2)}% margin`} tone={n(d.net_profit) >= 0 ? "good" : "bad"} />
      </div>

      {multi && <CommodityLines lines={lines} />}

      <Tabs value={active} onValueChange={(v) => void nav({ to: ".", search: { tab: v }, replace: true })}>
        <TabsList className="no-print">
          <TabsTrigger value="supplier">Supplier</TabsTrigger><TabsTrigger value="buyer">Buyer</TabsTrigger>
          <TabsTrigger value="transport">Transportation</TabsTrigger><TabsTrigger value="accounts">Accounts</TabsTrigger><TabsTrigger value="ledger">Deal Ledger</TabsTrigger><TabsTrigger value="activity">Activity</TabsTrigger><TabsTrigger value="documents">Documents</TabsTrigger>
        </TabsList>

        <TabsContent value="supplier" forceMount className="deal-print-tab space-y-4">
          <PartySide d={d} side="supplier" mainName={mainName} extraCount={extras.length} locked={locked} onRateSaved={refresh} onPay={() => pay({ type: "supplier_payment", partyId: d.supplier_id ?? "", dealId, amount: Math.max(n(d.supplier_balance), 0) })} />
          <DealParametersPanel dealId={dealId} commodityId={d.commodity_id ?? ""} side="supplier" locked={locked} />
          <Section title="Loading quantities (purchase)" actions={!locked && <Button size="sm" variant="outline" onClick={() => { setTruckEdit(null); setTruckOpen(true); }}><Plus className="h-4 w-4" />Add truck</Button>}>
            {tr.length === 0 ? <Empty>Use Add truck above, then enter its loading quantity here.</Empty> : (
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow><TableHead>Vehicle</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Chargeable quantity ({unit.short})</TableHead><TableHead className="text-right">{weightBased ? "kg" : "Unit"}</TableHead><TableHead className="no-print" /></TableRow></TableHeader>
                <TableBody>{tr.map((t) => { const rawQty = weightBased ? t.supplier_net_kg : t.supplier_quantity; const v = weightBased ? fromStoredQuantity(n(rawQty), d.quantity_unit ?? "quintal") : rawQty; const has = v != null && n(v) > 0; return (
                  <Fragment key={t.id}><TableRow><TableCell className="font-medium">{t.vehicle_no}{multi && <span className="ml-2 text-xs font-normal text-muted-foreground">{mainName}</span>}</TableCell><TableCell>{fmtDate(t.loading_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{has ? num(v) : "—"}{has && dedNote(t.id, null, "supplier", rawQty, toShown)}</TableCell><TableCell className="text-right tabular-nums">{has ? (weightBased ? num(rawQty) : unit.short) : "—"}</TableCell>
                    <TableCell className="no-print text-right">{!locked && t.id && <Button size="sm" variant={has ? "ghost" : "default"} onClick={() => setWeigh({ mode: "loading", truck: weighTruck(t) })}>{has ? "Edit quantity" : "Enter quantity"}</Button>}</TableCell></TableRow>{extraRows(t, "loading")}</Fragment>
                ); })}</TableBody>
              </Table></div>
            )}
          </Section>
          {expenseList("supplier", "Supplier-side expenses")}
          <Section title="Supplier ledger for this deal"><LedgerTable rows={led.filter((l) => l.party_id === d.supplier_id)} running opening={0} /></Section>
        </TabsContent>

        <TabsContent value="buyer" forceMount className="deal-print-tab space-y-4">
          <PartySide d={d} side="buyer" mainName={mainName} extraCount={extras.length} locked={locked} onRateSaved={refresh} onPay={() => pay({ type: "buyer_receipt", partyId: d.buyer_id ?? "", dealId, amount: Math.max(n(d.buyer_balance), 0) })} />
          <DealParametersPanel dealId={dealId} commodityId={d.commodity_id ?? ""} side="buyer" locked={locked} />
          <Section title="Unloading quantities (sale)" actions={!locked && <Button size="sm" variant="outline" onClick={() => { setTruckEdit(null); setTruckOpen(true); }}><Plus className="h-4 w-4" />Add truck</Button>}>
            {tr.length === 0 ? <Empty>Use Add truck above, then enter its unloading quantity here.</Empty> : (
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow><TableHead>Vehicle</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Chargeable quantity ({unit.short})</TableHead><TableHead className="text-right">{weightBased ? "kg" : "Unit"}</TableHead><TableHead className="no-print" /></TableRow></TableHeader>
                <TableBody>{tr.map((t) => { const rawQty = weightBased ? t.buyer_net_kg : t.buyer_quantity; const v = weightBased ? fromStoredQuantity(n(rawQty), d.quantity_unit ?? "quintal") : rawQty; const has = v != null && n(v) > 0; return (
                  <Fragment key={t.id}><TableRow><TableCell className="font-medium">{t.vehicle_no}{multi && <span className="ml-2 text-xs font-normal text-muted-foreground">{mainName}</span>}</TableCell><TableCell>{fmtDate(t.delivery_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{has ? num(v) : "—"}{has && dedNote(t.id, null, "buyer", rawQty, toShown)}</TableCell><TableCell className="text-right tabular-nums">{has ? (weightBased ? num(rawQty) : unit.short) : "—"}</TableCell>
                    <TableCell className="no-print text-right">{!locked && t.id && <Button size="sm" variant={has ? "ghost" : "default"} onClick={() => setWeigh({ mode: "unloading", truck: weighTruck(t) })}>{has ? "Edit quantity" : "Enter quantity"}</Button>}</TableCell></TableRow>{extraRows(t, "unloading")}</Fragment>
                ); })}</TableBody>
              </Table></div>
            )}
          </Section>
          {expenseList("buyer", "Buyer-side expenses")}
          <Section title="Buyer ledger for this deal"><LedgerTable rows={led.filter((l) => l.party_id === d.buyer_id)} running opening={0} /></Section>
        </TabsContent>

        <TabsContent value="transport" forceMount className="deal-print-tab space-y-4">
          <Section title="Trucks" actions={!locked && <Button size="sm" onClick={() => { setTruckEdit(null); setTruckOpen(true); }}><Plus className="h-4 w-4" />Add truck</Button>}>
            {tr.length === 0 ? <Empty>No trucks yet. Add a truck with its vehicle details, and freight if we arrange the transport.</Empty> : (
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow><TableHead>Vehicle</TableHead><TableHead>Transporter</TableHead><TableHead>Status</TableHead>
                  <TableHead className="text-right">Loaded ({unit.short})</TableHead><TableHead className="text-right">Delivered ({unit.short})</TableHead><TableHead className="text-right">Shortage</TableHead>
                  <TableHead className="text-right">Charge</TableHead><TableHead className="text-right">Chargeable qty</TableHead><TableHead>Borne by</TableHead>
                  <TableHead className="text-right">Freight</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right">Due</TableHead><TableHead className="no-print" /></TableRow></TableHeader>
                <TableBody>
                  {tr.map((t) => { const ours = (t.transport_by ?? "us") === "us"; const due = ours && (t.payer ?? "us") === "us" ? n(t.freight_amount) - n(t.freight_paid) : 0; return (
                    <TableRow key={t.id}>
                      <TableCell><div className="font-medium">{t.vehicle_no}</div><div className="text-xs text-muted-foreground">{t.lr_no ? `LR ${t.lr_no} · ` : ""}{fmtDate(t.loading_date)}</div></TableCell>
                      <TableCell>{t.transporter_name ?? "—"}</TableCell><TableCell><StatusBadge s={t.status} /></TableCell>
                      <TableCell className="text-right tabular-nums">{num(weightBased ? fromStoredQuantity(n(t.supplier_net_kg), d.quantity_unit ?? "quintal") : t.supplier_quantity)}{extraCell(t, "supplier")}</TableCell>
                      <TableCell className="text-right tabular-nums">{(weightBased ? t.buyer_net_kg : t.buyer_quantity) == null ? "—" : num(weightBased ? fromStoredQuantity(n(t.buyer_net_kg), d.quantity_unit ?? "quintal") : t.buyer_quantity)}{extraCell(t, "buyer")}</TableCell>
                      <TableCell className="text-right tabular-nums">{weightBased ? (t.shortage_kg == null ? "—" : `${num(t.shortage_kg)} kg (${num(t.shortage_pct)}%)`) : (t.shortage_quantity == null ? "—" : quantityLabel(t.shortage_quantity, d.quantity_unit))}</TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">{!ours ? "—" : t.freight_rate == null ? "Direct amount" : `${inr(t.freight_rate)} / ${unitInfo(t.freight_rate_unit).short}`}</TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">{!ours || t.freight_rate == null ? "—" : <>{quantityLabel(fromStoredQuantity(t.freight_qty_kg != null ? n(t.freight_qty_kg) : n(t.freight_default_kg), d.quantity_unit ?? "quintal"), d.quantity_unit)}
                        {!locked && t.id && <Button size="icon" variant="ghost" className="no-print ml-1 h-7 w-7" aria-label={`Edit chargeable quantity for ${t.vehicle_no}`} onClick={() => setFreightQty({ id: t.id ?? "", vehicle_no: t.vehicle_no ?? "", freight_qty_kg: t.freight_qty_kg, freight_default_kg: t.freight_default_kg })}><Pencil className="h-3.5 w-3.5" /></Button>}
                        {t.freight_qty_kg != null && <div className="text-xs font-normal text-muted-foreground">set by you</div>}</>}</TableCell>
                      <TableCell>{!ours ? <><span>{paidByLabel(t.transport_by)}</span><span className="block text-xs text-muted-foreground">arranges transport · details only</span></> : paidByLabel(t.paid_by)}{ours && t.payer !== t.paid_by && <span className="block text-xs text-muted-foreground">paid by {paidByLabel(t.payer)}</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{ours ? inr(t.freight_amount) : "—"}</TableCell><TableCell className="text-right tabular-nums">{ours ? inr(t.freight_paid) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{ours ? inr(due) : "—"}</TableCell>
                      <TableCell className="no-print whitespace-nowrap text-right">{t.id && <Button size="sm" variant="outline" className="mr-1" aria-label={`e-Way Bill for ${t.vehicle_no}`} onClick={() => setEwayTruck(t.id ?? null)}><FileText className="h-4 w-4" />e-Way Bill</Button>}{t.id && <Button asChild size="sm" variant="outline" className="mr-1"><Link to="/invoices/$truckId" params={{ truckId: t.id }} aria-label={`Tax invoice for ${t.vehicle_no}`}><Printer className="h-4 w-4" />Invoice</Link></Button>}{!locked && t.id && <>
                        {t.transporter_id && due > 0 && <Button size="sm" variant="outline" onClick={() => pay({ type: "transporter_payment", partyId: t.transporter_id ?? "", dealId, truckId: t.id ?? "", amount: due })}>Pay</Button>}
                        <Button size="icon" variant="ghost" aria-label={`Edit truck ${t.vehicle_no}`} onClick={() => void editTruck(t.id ?? "")}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" aria-label={`Remove truck ${t.vehicle_no}`} onClick={() => void removeRow("deal_trucks", t.id ?? "", "truck")}><Trash2 className="h-4 w-4" /></Button>
                      </>}</TableCell>
                    </TableRow>
                  ); })}
                  <TableRow className="font-semibold"><TableCell colSpan={3}>Total</TableCell>
                    <TableCell className="text-right tabular-nums">{multi ? quantityByUnit(lines.map((l) => ({ quantity_unit: l.quantity_unit, value: l.loaded_quantity }))) : num(d.loaded_quantity)}</TableCell><TableCell className="text-right tabular-nums">{multi ? quantityByUnit(lines.map((l) => ({ quantity_unit: l.quantity_unit, value: l.delivered_quantity }))) : num(d.delivered_quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{multi ? quantityByUnit(lines.map((l) => ({ quantity_unit: l.quantity_unit, value: l.shortage_quantity }))) : quantityLabel(d.shortage_quantity, d.quantity_unit)}</TableCell><TableCell /><TableCell /><TableCell /><TableCell className="text-right tabular-nums">{inr(d.freight_total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inr(d.transport_paid)}</TableCell><TableCell className="text-right tabular-nums">{inr(d.transport_balance)}</TableCell><TableCell className="no-print" /></TableRow>
                </TableBody>
              </Table></div>
            )}
          </Section>
          {expenseList("transport", "Other transport expenses")}
        </TabsContent>

        <TabsContent value="accounts" forceMount className="deal-print-tab space-y-4">
          <DealBreakdown d={d} trucks={tr} expenses={ex} lines={lines} />
        </TabsContent>

        <TabsContent value="ledger" forceMount className="deal-print-tab space-y-4">
          <Section title="Deal ledger"><LedgerTable rows={led} showParty /></Section>
        </TabsContent>

        <TabsContent value="activity" forceMount className="deal-print-tab space-y-4">
          {expenseList("other", "Other expenses")}
          <AdjustmentsList dealId={dealId} locked={locked} />
          <SettlementsList dealId={dealId} locked={locked} preset={{ ...(d.buyer_id ? { fromPartyId: d.buyer_id } : {}), ...(d.supplier_id ? { toPartyId: d.supplier_id } : {}), fromDealId: dealId, toDealId: dealId }} />
        </TabsContent>

        <TabsContent value="documents" forceMount className="deal-print-tab space-y-4">
          <div className="no-print"><DocumentsPanel link={{ deal_id: dealId }} trucks={tr.map((t) => ({ id: t.id, vehicle_no: t.vehicle_no }))} /></div>
        </TabsContent>
      </Tabs>

      {editDialog}
      <TruckDialog open={truckOpen} onOpenChange={setTruckOpen} dealId={dealId} truck={truckEdit} rateUnit={rateUnit.data ?? "quintal"} quantityUnit={d.quantity_unit ?? "quintal"} defaultFreightKg={n(tr.find((t) => t.id === truckEdit?.id)?.freight_default_kg)} onSaved={refresh} />
      <EwayBillDialog truckId={ewayTruck} onClose={() => setEwayTruck(null)} onSaved={refresh} />
      <FreightWeightDialog truck={freightQty} onClose={() => setFreightQty(null)} quantityUnit={d.quantity_unit ?? "quintal"} onSaved={refresh} />
      <ExpenseDialog open={expOpen} onOpenChange={setExpOpen} dealId={dealId} side={expSide} expense={expEdit} onSaved={refresh} />
      <Dialog open={!!proof} onOpenChange={(o) => { if (!o) setProof(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{proof?.title}</DialogTitle></DialogHeader>
          {proof && <DocumentsPanel link={proof.link} />}
        </DialogContent>
      </Dialog>
      <WeightDialog open={!!weigh} onOpenChange={(o) => { if (!o) setWeigh(null); }} mode={weigh?.mode ?? "loading"} truck={weigh?.truck ?? null} item={weigh?.item ?? null} quantityUnit={d.quantity_unit ?? "quintal"} onSaved={refresh} />
      <PaymentDialog open={payOpen} onOpenChange={setPayOpen} preset={preset} />
    </div>
  );
}

/** Every commodity of the deal with its own quantities, rates and amounts (figures come from the database view). */
function CommodityLines({ lines }: { lines: DealLine[] }) {
  const rate = (v: number | null, u: string | null, q: string | null) => `${inr(v)} / ${unitInfo(u ?? q).singular}`;
  return (
    <Section title={`Commodities in this deal (${lines.length})`}>
      <div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>Commodity</TableHead><TableHead className="text-right">Expected</TableHead><TableHead className="text-right">Loaded</TableHead><TableHead className="text-right">Delivered</TableHead>
          <TableHead className="text-right">Shortage</TableHead><TableHead className="text-right">Purchase rate</TableHead><TableHead className="text-right">Selling rate</TableHead>
          <TableHead className="text-right">GST % (buy / sell)</TableHead><TableHead className="text-right">Purchase</TableHead><TableHead className="text-right">Sales</TableHead></TableRow></TableHeader>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.item_id ?? "main"}>
              <TableCell className="font-medium">{l.commodity_name}{(l.p_hsn || l.s_hsn) && <div className="text-xs font-normal text-muted-foreground">HSN {l.p_hsn ?? l.s_hsn}</div>}</TableCell>
              <TableCell className="text-right tabular-nums">{l.expected_quantity == null ? "—" : quantityLabel(l.expected_quantity, l.quantity_unit)}</TableCell>
              <TableCell className="text-right tabular-nums">{quantityLabel(l.loaded_quantity, l.quantity_unit)}</TableCell>
              <TableCell className="text-right tabular-nums">{quantityLabel(l.delivered_quantity, l.quantity_unit)}</TableCell>
              <TableCell className="text-right tabular-nums">{quantityLabel(l.shortage_quantity, l.quantity_unit)}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{rate(l.purchase_rate, l.purchase_rate_unit, l.quantity_unit)}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{rate(l.selling_rate, l.selling_rate_unit, l.quantity_unit)}</TableCell>
              <TableCell className="text-right tabular-nums">{num(l.p_gst_pct, 2)} / {num(l.s_gst_pct, 2)}</TableCell>
              <TableCell className="text-right tabular-nums">{inr(l.purchase_amount)}</TableCell><TableCell className="text-right tabular-nums">{inr(l.sales_amount)}</TableCell>
            </TableRow>
          ))}
          <TableRow className="font-semibold"><TableCell colSpan={8}>Total before GST</TableCell>
            <TableCell className="text-right tabular-nums">{inr(lines.reduce((s, l) => s + n(l.purchase_amount), 0))}</TableCell>
            <TableCell className="text-right tabular-nums">{inr(lines.reduce((s, l) => s + n(l.sales_amount), 0))}</TableCell></TableRow>
        </TableBody>
      </Table></div>
      <p className="mt-2 text-xs text-muted-foreground">Enter each commodity's loaded quantity in the Supplier tab and its unloaded quantity in the Buyer tab, truck by truck. Rates and GST are changed with Edit.</p>
    </Section>
  );
}

function PartySide({ d, side, locked, onRateSaved, onPay, mainName = "", extraCount = 0 }: { d: DealSummary; side: "supplier" | "buyer"; locked: boolean; onRateSaved: () => void; onPay: () => void; mainName?: string; extraCount?: number }) {
  const multi = extraCount > 0;
  const s = side === "supplier";
  const rate = s ? d.purchase_rate : d.selling_rate;
  const weightBased = isWeightUnit(d.quantity_unit);
  const unit = weightBased ? unitInfo(s ? d.purchase_rate_unit : d.selling_rate_unit).singular : unitInfo(d.quantity_unit).singular;
  const balance = n(s ? d.supplier_balance : d.buyer_balance);
  const gstOn = s ? d.p_gst_applicable : d.s_gst_applicable;
  // Paid on our behalf between parties: counts as paid to / received by us (view columns, already in the balance).
  const direct = n(s ? d.supplier_settled_direct : d.buyer_settled_direct);
  const settled = useQuery(q.settlements({ deal_id: d.id ?? "" }));
  const lines = directLines(settled.data ?? [], d.id ?? "", d.supplier_id, d.buyer_id, side);
  return (
    <Section title={s ? "Purchase from supplier" : "Sale to buyer"}
      actions={!locked && <Button size="sm" onClick={onPay}>{s ? "Pay supplier" : "Receive from buyer"}</Button>}>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Field label={s ? "Supplier" : "Buyer"}><Link to="/parties/$partyId" params={{ partyId: (s ? d.supplier_id : d.buyer_id) ?? "" }} className="text-primary">{s ? d.supplier_name : d.buyer_name}</Link></Field>
        <Field label={multi ? `Rate · ${mainName} (editable)` : "Rate (editable)"}><RateEditor dealId={d.id ?? ""} side={side} value={n(rate)} unit={unit} locked={locked} onSaved={onRateSaved} />{weightBased && <div className="mt-1 text-xs font-normal text-muted-foreground">{inr(s ? d.purchase_rate_qtl : d.selling_rate_qtl)}/Qtl · {inr(s ? d.purchase_rate_mt : d.selling_rate_mt)}/MT</div>}</Field>
        <Field label={multi ? `Quantity · ${mainName}` : s ? "Quantity (supplier net)" : "Quantity (buyer net)"}>{quantityLabel(s ? d.loaded_quantity : d.delivered_quantity, d.quantity_unit)}{weightBased && <div className="text-xs font-normal text-muted-foreground">{kg(s ? d.loaded_kg : d.delivered_kg)}</div>}</Field>
        <Field label={multi ? (s ? `Purchase amount (all ${extraCount + 1} commodities)` : `Sales amount (all ${extraCount + 1} commodities)`) : s ? "Purchase amount" : "Sales amount"}>{inr(s ? d.purchase_amount : d.sales_amount)}</Field>
        <Field label="GST">{multi ? (n(s ? d.purchase_tax : d.sales_tax) ? `${inr(s ? d.purchase_tax : d.sales_tax)} (each commodity at its own rate)` : "Not applicable") : gstOn ? `${inr(s ? d.purchase_tax : d.sales_tax)} (${num(s ? d.p_gst_pct : d.s_gst_pct, 2)}%)` : "Not applicable"}</Field>
        <Field label={s ? "Total payable" : "Total receivable"}>{inr(s ? d.purchase_total : d.sales_total)}</Field>
        <Field label={s ? "Paid so far" : "Received so far"}>{inr(n(s ? d.supplier_paid : d.buyer_received) + direct)}{lines.length > 0 ? lines.map((l) => (
          <div key={l.id} className="text-xs font-normal text-muted-foreground">{inr(l.amount)} {s ? "paid directly by" : "paid directly to"} {l.partyName}{l.dealId && <> for <Link to="/deals/$dealId" params={{ dealId: l.dealId }} search={{ tab: s ? "buyer" : "supplier" }} className="text-primary">{l.dealNo}</Link></>}</div>
        )) : Math.abs(direct) > 0.005 && <div className="text-xs font-normal text-muted-foreground">{inr(direct)} {s ? "paid directly by another party" : "paid directly to another party"}</div>}</Field>
        <Field label={s ? "Charges deducted" : "Charges added to bill"}>{inr(s ? d.supplier_recovery : d.buyer_recovery)}</Field>
        <Field label="Balance due"><span className={balance > 0.005 ? (s ? "text-loss" : "text-success") : undefined}>{inr(balance)}</span></Field>
        <Field label="Invoice">{(s ? d.p_invoice_no : d.s_invoice_no) ?? "—"}{(s ? d.p_invoice_date : d.s_invoice_date) ? ` · ${fmtDate(s ? d.p_invoice_date : d.s_invoice_date)}` : ""}</Field>
        <Field label="Payment terms">{(s ? d.supplier_payment_terms : d.buyer_payment_terms) ?? "—"}</Field>
      </div>
    </Section>
  );
}

function RateEditor({ dealId, side, value, unit, locked, onSaved }: {
  dealId: string; side: "supplier" | "buyer"; value: number; unit: string; locked: boolean; onSaved: () => void;
}) {
  const [rate, setRate] = useState(String(value));
  const [busy, setBusy] = useState(false);
  useEffect(() => setRate(String(value)), [value]);
  const label = side === "supplier" ? "Purchase rate" : "Sale rate";

  async function save() {
    const parsed = Number(rate);
    if (!Number.isFinite(parsed) || parsed <= 0) { toast.error("Enter a rate greater than zero"); return; }
    setBusy(true);
    const patch: Database["public"]["Tables"]["deals"]["Update"] = side === "supplier" ? { purchase_rate: parsed } : { selling_rate: parsed };
    const { error } = await supabase.from("deals").update(patch).eq("id", dealId);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`${label} updated; amounts and balances recalculated`);
    onSaved();
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Input aria-label={label} type="number" min={0.01} step="0.01" className="h-9 w-24" value={rate} disabled={locked || busy}
        onChange={(e) => setRate(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} />
      <span className="text-sm text-muted-foreground">/ {unit}</span>
      {!locked && <Button size="sm" variant="outline" className="px-2" disabled={busy} onClick={() => void save()}>Save</Button>}
    </div>
  );
}
