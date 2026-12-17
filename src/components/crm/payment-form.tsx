import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { q, n, type DealSummary, type TruckSummary, type PaymentType, type PartyRole } from "@/lib/db";
import { inr, today } from "@/lib/format";
import { PartySelect } from "./party-select";
import { settlementItems, settlementAllocations, unlinkedAmount } from "@/lib/settlement-allocations";
import { SettlementAllocationPanel } from "./settlement-allocation-panel";
import { DealSummaryToggle } from "./deal-summary-toggle";
import { AttachmentPicker } from "./attachment-picker";
import { uploadDocuments } from "@/lib/documents";

const TYPES: { v: PaymentType; label: string; role?: PartyRole }[] = [
  { v: "supplier_payment", label: "Payment to Supplier", role: "supplier" },
  { v: "buyer_receipt", label: "Receipt from Buyer", role: "buyer" },
  { v: "transporter_payment", label: "Payment to Transporter", role: "transporter" },
  { v: "other_payment", label: "Other Payment" },
  { v: "other_receipt", label: "Other Receipt" },
];

/** Deals (or trucks, for transporters) of this party that a payment can be linked to. Key is `dealId|truckId`. */
export function openItemsFor(type: PaymentType | null, party: string | null, deals: DealSummary[], trucks: TruckSummary[]): { key: string; label: string; due: number }[] {
  if (!party) return [];
  const ds = deals.filter((d) => d.status !== "cancelled" && d.status !== "draft").sort((a, b) => (a.deal_date ?? "").localeCompare(b.deal_date ?? "") || (a.deal_no ?? "").localeCompare(b.deal_no ?? ""));
  if (type === "supplier_payment") return ds.filter((d) => d.supplier_id === party).map((d) => ({ key: `${d.id}|`, label: d.deal_no ?? "", due: n(d.supplier_balance) }));
  if (type === "buyer_receipt") return ds.filter((d) => d.buyer_id === party).map((d) => ({ key: `${d.id}|`, label: d.deal_no ?? "", due: n(d.buyer_balance) }));
  if (type === "transporter_payment") return trucks.filter((x) => x.transporter_id === party && x.status !== "cancelled" && (x.payer ?? "us") === "us" && ds.some((d) => d.id === x.deal_id)).map((x) => ({
    key: `${x.deal_id}|${x.id}`, label: `${ds.find((d) => d.id === x.deal_id)?.deal_no ?? ""} · ${x.vehicle_no}`, due: Math.max(n(x.freight_amount) - n(x.freight_paid), 0) }));
  return ds.filter((d) => d.supplier_id === party || d.buyer_id === party).map((d) => ({ key: `${d.id}|`, label: d.deal_no ?? "", due: 0 }));
}

const INCOMING: PaymentType[] = ["buyer_receipt", "other_receipt"];

/** Who paid and who received when a payment is settled through another party instead of our cash or bank. */
export function viaPartyDirection(type: PaymentType, party: string, otherParty: string, partyDeal: string | null, otherDeal: string | null) {
  return INCOMING.includes(type)
    ? { from_party_id: party, to_party_id: otherParty, from_deal_id: partyDeal, to_deal_id: otherDeal }
    : { from_party_id: otherParty, to_party_id: party, from_deal_id: otherDeal, to_deal_id: partyDeal };
}

export type PaymentPreset = { type?: PaymentType; partyId?: string; dealId?: string; truckId?: string; amount?: number; split?: { dealId: string; amount: number }[] };

export function PaymentDialog({ open, onOpenChange, preset, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; preset?: PaymentPreset; onSaved?: () => void }) {
  const qc = useQueryClient();
  const accounts = useQuery(q.accounts());
  const deals = useQuery(q.deals());
  const trucks = useQuery(q.allTrucks());
  const parties = useQuery(q.parties());
  const [reviewing, setReviewing] = useState(false);
  const [creditOk, setCreditOk] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [type, setType] = useState<PaymentType>("supplier_payment");
  const [party, setParty] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [mode, setMode] = useState<"cash" | "bank_transfer" | "upi" | "cheque" | "other" | "party">("cash");
  const [other, setOther] = useState<string | null>(null);
  const [otherAlloc, setOtherAlloc] = useState<Record<string, string>>({});
  const [account, setAccount] = useState<string>("");
  const [upi, setUpi] = useState(""); const [bankRef, setBankRef] = useState(""); const [remarks, setRemarks] = useState("");
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [clientRef, setClientRef] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setType(preset?.type ?? "supplier_payment"); setParty(preset?.partyId ?? null);
    setAmount(preset?.amount ? String(preset.amount) : ""); setDate(today()); setMode("cash"); setUpi(""); setBankRef(""); setRemarks("");
    setAlloc(preset?.split?.length ? Object.fromEntries(preset.split.map((x) => [`${x.dealId}|`, String(x.amount)]))
      : preset?.dealId && preset.amount ? { [`${preset.dealId}|${preset.truckId ?? ""}`]: String(preset.amount) } : {});
    setOther(null); setOtherAlloc({}); setReviewing(false); setCreditOk(false); setFiles([]);
    setClientRef(crypto.randomUUID());
  }, [open, preset]);
  const moneyAccounts = (accounts.data ?? []).filter((a) => ["cash", "bank", "financial"].includes(a.kind) && a.active);
  useEffect(() => {
    if (mode === "party") return;
    const want = mode === "cash" ? moneyAccounts.find((a) => a.kind === "cash") : moneyAccounts.find((a) => a.kind === "bank") ?? moneyAccounts[0];
    if (want) setAccount(want.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, accounts.data]);

  const t = TYPES.find((x) => x.v === type);
  const openItems = useMemo(() => openItemsFor(type, party, deals.data ?? [], trucks.data ?? []), [party, type, deals.data, trucks.data]);
  const allocTotal = Object.values(alloc).reduce((a, v) => a + (Number(v) || 0), 0);
  const amt = Number(amount) || 0;

  const incoming = INCOMING.includes(type);
  const viaParty = mode === "party";
  const otherItems = settlementItems(other, !incoming, deals.data ?? [], trucks.data ?? []);
  const loadingItems = deals.isPending || trucks.isPending;

  async function saveViaParty() {
    if (!party) { toast.error("Choose a party"); return; }
    if (!other) { toast.error(incoming ? "Choose the party who received the money" : "Choose the party who paid"); return; }
    if (other === party) { toast.error("The other party must be a different party"); return; }
    if (!(amt > 0)) { toast.error("Enter an amount greater than zero"); return; }
    if (loadingItems || deals.isError || trucks.isError) { toast.error("Deals and trucks must load before saving"); return; }
    let partyAllocations; let otherAllocations;
    try {
      partyAllocations = settlementAllocations(alloc, openItems, amt);
      otherAllocations = settlementAllocations(otherAlloc, otherItems, amt);
      if (type === "transporter_payment" && partyAllocations.some((a) => !a.truck_id)) throw new Error("Allocate the full transporter payment to trucks");
      if (otherItems.length > 0 && otherItems.every((i) => Boolean(i.key.split("|")[1])) && otherAllocations.some((a) => !a.truck_id)) throw new Error("Allocate the full amount to the other party's trucks");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Check the allocations"); return; }
    setBusy(true);
    const { data: ids, error } = await supabase.rpc("create_settlement_batch", { _s: {
      ...viaPartyDirection(type, party, other, null, null),
      amount: amt, settlement_date: date, reference: bankRef.trim(), description: remarks.trim(), client_ref: clientRef },
      _from_allocations: incoming ? partyAllocations : otherAllocations,
      _to_allocations: incoming ? otherAllocations : partyAllocations });
    if (error) { setBusy(false); toast.error(error.message); return; }
    const firstId = (ids ?? [])[0];
    if (firstId) await attach({ settlement_id: firstId });
    setBusy(false);
    toast.success(`${inr(amt)} settled through another party, no cash or bank used`);
    void qc.invalidateQueries();
    onSaved?.();
    onOpenChange(false);
  }

  async function attach(link: { payment_id?: string; settlement_id?: string }) {
    if (files.length === 0) return;
    const failed = await uploadDocuments(files, link, "payment_receipt");
    if (failed.length) toast.error(`Saved, but these files did not upload: ${failed.join(", ")}. Add them again from Documents.`);
    void qc.invalidateQueries({ queryKey: ["documents"] });
  }

  function autoAllocate() {
    let left = amt; const next: Record<string, string> = {};
    for (const it of openItems) { if (left <= 0) break; const take = Math.min(left, it.due); if (take > 0) { next[it.key] = take.toFixed(2); left -= take; } }
    setAlloc(next);
  }

  async function save() {
    if (viaParty) { await saveViaParty(); return; }
    if (!party) { toast.error("Choose a party"); return; }
    if (!(amt > 0)) { toast.error("Enter an amount greater than zero"); return; }
    if (!account) { toast.error("Choose a cash or bank account"); return; }
    if (allocTotal > amt + 0.001) { toast.error("Allocated amount is more than the payment"); return; }
    setBusy(true);
    const allocations = Object.entries(alloc).filter(([, v]) => Number(v) > 0).map(([k, v]) => {
      const [deal_id, truck_id] = k.split("|"); return { deal_id, truck_id: truck_id || null, amount: Number(v) };
    });
    const { data: paymentId, error } = await supabase.rpc("create_payment", {
      _payment: { payment_type: type, party_id: party, amount: amt, payment_date: date, mode, account_id: account, upi_ref: upi || null, bank_ref: bankRef || null, remarks: remarks || null, client_ref: clientRef },
      _allocations: allocations,
    });
    if (error) { setBusy(false); toast.error(error.message); return; }
    if (paymentId) await attach({ payment_id: paymentId });
    setBusy(false);
    toast.success(`${t?.label ?? "Payment"} of ${inr(amt)} saved`);
    for (const k of ["payments", "deals", "deal", "parties", "party-ledger", "deal-ledger", "account-balances", "account-txns", "trucks", "payment-alerts"]) void qc.invalidateQueries({ queryKey: [k] });
    onSaved?.();
    onOpenChange(false);
  }

  const partyName = (id: string | null) => (parties.data ?? []).find((p) => p.id === id)?.name ?? "—";
  const modeLabel: Record<string, string> = { cash: "Cash", bank_transfer: "Bank transfer", upi: "UPI", cheque: "Cheque", party: "Other party (paid directly)", other: "Other" };
  const allocLines = (values: Record<string, string>, items: { key: string; label: string }[]) =>
    Object.entries(values).filter(([, v]) => Number(v) > 0).map(([k, v]) => ({ key: k, label: items.find((i) => i.key === k)?.label ?? "Deal", amount: Number(v) }));
  const partyLines = allocLines(alloc, openItems);
  const otherLines = allocLines(otherAlloc, otherItems);
  // In a direct payment the payer gives credit and the receiver takes an advance for whatever no deal absorbs.
  const payerId = incoming ? party : other; const receiverId = incoming ? other : party;
  const payerExtra = viaParty ? unlinkedAmount(incoming ? alloc : otherAlloc, amt) : 0;
  const receiverExtra = viaParty ? unlinkedAmount(incoming ? otherAlloc : alloc, amt) : 0;
  const needsCreditOk = payerExtra > 0 || receiverExtra > 0;
  const accountName = moneyAccounts.find((a) => a.id === account)?.name ?? "—";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Record payment / receipt</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Type</Label>
            <Select value={type} onValueChange={(v) => { setType(v as PaymentType); setParty(null); setOther(null); setAlloc({}); setOtherAlloc({}); }}>
              <SelectTrigger aria-label="Payment type"><SelectValue /></SelectTrigger>
              <SelectContent>{TYPES.map((x) => <SelectItem key={x.v} value={x.v}>{x.label}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>Party</Label><PartySelect value={party} onChange={(v) => { setParty(v); setAlloc({}); }} {...(t?.role ? { role: t.role } : {})} /></div>
          <div className="space-y-1"><Label htmlFor="pay-amount">Amount (₹)</Label><Input id="pay-amount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        </div>
        {viaParty && <>
          {party && <SettlementAllocationPanel title="This party's deals / trucks" items={openItems} values={alloc} onChange={setAlloc} amount={amt} loading={loadingItems} deals={deals.data ?? []} partyId={party} />}
        </>}
        {party && !viaParty && (
          <div className="rounded-md border p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium">Link to deals <span className="font-normal text-muted-foreground">(optional – leave blank to keep as advance)</span></p>
              <Button type="button" size="sm" variant="outline" onClick={autoAllocate} disabled={!amt}>Auto-fill oldest first</Button>
            </div>
            {openItems.length === 0 ? <p className="text-xs text-muted-foreground">No open deals for this party.</p> : (
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {openItems.map((it) => (
                  <div key={it.key} className="grid grid-cols-[minmax(0,1fr)_auto_7rem] items-center gap-2 text-sm">
                    <DealSummaryToggle label={it.label} deal={(deals.data ?? []).find((d) => d.id === it.key.split("|")[0])} partyId={party} /><span className="text-xs text-muted-foreground">due {inr(it.due)}</span>
                    <Input className="h-8" type="number" min={0} step="0.01" value={alloc[it.key] ?? ""} onChange={(e) => setAlloc((p) => ({ ...p, [it.key]: e.target.value }))} />
                  </div>
                ))}
              </div>
            )}
            <div role="status" className="sticky bottom-0 mt-3 rounded-md border bg-muted p-3 text-sm"><span>Allocated {inr(allocTotal)}</span><strong className="ml-3">{allocTotal > amt ? `Overallocated ${inr(allocTotal - amt)}` : `Unallocated advance ${inr(Math.max(amt - allocTotal, 0))}`}</strong></div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Mode</Label>
            <Select value={mode} onValueChange={(v) => setMode(v as typeof mode)}>
              <SelectTrigger aria-label="Payment mode"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="cash">Cash</SelectItem><SelectItem value="bank_transfer">Bank transfer</SelectItem><SelectItem value="upi">UPI</SelectItem><SelectItem value="cheque">Cheque</SelectItem>
                <SelectItem value="party">Other party (paid directly)</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
            </Select></div>
          {!viaParty && <div className="space-y-1"><Label>Cash / bank account</Label>
            <Select value={account} onValueChange={setAccount}>
              <SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{moneyAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
            </Select></div>}
          {viaParty && <>
            <div className="space-y-1"><Label htmlFor="pay-other">{incoming ? "Paid directly to" : "Paid by (other party)"}</Label>
              <PartySelect id="pay-other" value={other} onChange={(v) => { setOther(v); setOtherAlloc({}); }} placeholder={incoming ? "Who received the money" : "Who paid on our behalf"} /></div>
            {other && <div className="sm:col-span-2"><SettlementAllocationPanel title="Other party's deals / trucks" items={otherItems} values={otherAlloc} onChange={setOtherAlloc} amount={amt} loading={loadingItems} deals={deals.data ?? []} partyId={other} /></div>}
            <div className="space-y-1"><Label>Reference (optional)</Label><Input value={bankRef} onChange={(e) => setBankRef(e.target.value)} placeholder="UTR, cheque or bank reference" /></div>
            <p className="text-xs text-muted-foreground sm:col-span-2">{incoming
              ? "No cash or bank is used. This party owes us less, and what we owe the other party goes down by the same amount (or they owe us more)."
              : "No cash or bank is used. We owe this party less, and what the other party owes us goes down by the same amount (or we owe them more)."}
              {type === "transporter_payment" ? " Allocate to trucks below so their paid and due amounts update too." : ""}</p>
          </>}
          {mode === "upi" && <div className="space-y-1"><Label>UPI reference</Label><Input value={upi} onChange={(e) => setUpi(e.target.value)} /></div>}
          {(mode === "bank_transfer" || mode === "cheque") && <div className="space-y-1"><Label>Bank / cheque reference</Label><Input value={bankRef} onChange={(e) => setBankRef(e.target.value)} /></div>}
          <div className="space-y-1"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Remarks</Label><Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
          <AttachmentPicker files={files} onChange={setFiles} />
        </div>
        {reviewing && (
          <div role="region" aria-label="Payment summary" className="space-y-3 rounded-md border-2 border-primary/40 bg-muted/40 p-4 text-sm">
            <p className="font-semibold">Check before saving</p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Type</dt><dd>{t?.label ?? type}</dd>
              <dt className="text-muted-foreground">Party</dt><dd className="font-medium">{partyName(party)}</dd>
              <dt className="text-muted-foreground">Amount</dt><dd className="font-semibold">{inr(amt)}</dd>
              <dt className="text-muted-foreground">Mode</dt><dd>{modeLabel[mode] ?? mode}</dd>
              {viaParty
                ? <><dt className="text-muted-foreground">{incoming ? "Paid directly to" : "Paid by"}</dt><dd className="font-medium">{partyName(other)}</dd></>
                : <><dt className="text-muted-foreground">Account</dt><dd>{accountName}</dd></>}
              <dt className="text-muted-foreground">Date</dt><dd>{date}</dd>
              {(bankRef || upi) && <><dt className="text-muted-foreground">Reference</dt><dd>{[upi, bankRef].filter(Boolean).join(" · ")}</dd></>}
              {remarks && <><dt className="text-muted-foreground">Remarks</dt><dd>{remarks}</dd></>}
              <dt className="text-muted-foreground">Attachments</dt><dd>{files.length ? files.map((f) => f.name).join(", ") : "None"}</dd>
            </dl>
            {[{ title: viaParty ? "This party's deals" : "Linked deals", lines: partyLines }, ...(viaParty ? [{ title: "Other party's deals", lines: otherLines }] : [])].map((g) => (
              <div key={g.title}>
                <p className="font-medium">{g.title}</p>
                {g.lines.length === 0 ? <p className="text-muted-foreground">None — {inr(amt)} stays on the party account</p> : (
                  <ul className="space-y-0.5">
                    {g.lines.map((l) => <li key={l.key} className="flex justify-between gap-2"><span className="min-w-0 truncate">{l.label}</span><span className="tabular-nums">{inr(l.amount)}</span></li>)}
                    {amt - g.lines.reduce((a, l) => a + l.amount, 0) > 0.001 && <li className="flex justify-between gap-2 text-muted-foreground"><span>Not linked to a deal</span><span>{inr(amt - g.lines.reduce((a, l) => a + l.amount, 0))}</span></li>}
                  </ul>
                )}
              </div>
            ))}
            {needsCreditOk && (
              <div role="group" aria-label="Extra credit" className="space-y-2 rounded-md border-2 border-amber-500 bg-amber-50 p-3 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                <p className="font-semibold">Not deducted from any deal</p>
                {payerExtra > 0 && <p><strong>{inr(payerExtra)}</strong> of what {partyName(payerId)} is paying is not deducted from any deal. It is extra credit we are taking from {partyName(payerId)} — it goes on their account as money we owe them (or reduces what they owe us overall).</p>}
                {receiverExtra > 0 && <p><strong>{inr(receiverExtra)}</strong> going to {partyName(receiverId)} is not linked to any deal. It stays on their account as an advance and no deal's dues go down for it.</p>}
                <label className="flex items-start gap-2 font-medium">
                  <input type="checkbox" className="mt-0.5 size-4" checked={creditOk} onChange={(e) => setCreditOk(e.target.checked)} />
                  <span>Yes, proceed — keep this amount as credit outside any deal</span>
                </label>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          {reviewing
            ? <><Button variant="outline" onClick={() => { setReviewing(false); setCreditOk(false); }}>Back to edit</Button><Button onClick={() => void save()} disabled={busy || (needsCreditOk && !creditOk)}>Confirm and save</Button></>
            : <><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={() => { if (!party) { toast.error("Choose a party"); return; } if (!(amt > 0)) { toast.error("Enter an amount greater than zero"); return; } if (viaParty && !other) { toast.error(incoming ? "Choose the party who received the money" : "Choose the party who paid"); return; } setCreditOk(false); setReviewing(true); }}>Review</Button></>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
