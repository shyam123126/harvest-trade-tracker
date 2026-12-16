import { settleHint } from "./expense-form";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { inr, today } from "@/lib/format";
import { PartySelect } from "./party-select";
import { fromStoredQuantity, isWeightUnit, toStoredQuantity, unitInfo } from "@/lib/measurement-units";

type Truck = Database["public"]["Tables"]["deal_trucks"]["Insert"];
type RateUnit = Database["public"]["Enums"]["rate_unit"];
const STATUSES = ["pending_loading", "loaded", "in_transit", "delivered", "cancelled"] as const;
const UNITS: { value: RateUnit; label: string }[] = [
  { value: "kg", label: "Per kilogram" },
  { value: "quintal", label: "Per quintal" },
  { value: "mt", label: "Per metric ton" },
];

/** Freight is entered as a charge per quintal / metric ton; the total follows the loading weight. */
export function TruckDialog({ open, onOpenChange, dealId, truck, rateUnit = "quintal", onSaved, quantityUnit = "quintal", defaultFreightKg = 0 }: {
  open: boolean; onOpenChange: (o: boolean) => void; dealId: string; truck?: Truck | null;
  rateUnit?: RateUnit; onSaved: () => void;
  quantityUnit?: string;
  /** Kilograms weighed at loading on the seller side, before deductions (truck_summary.freight_default_kg). */
  defaultFreightKg?: number;
}) {
  const [f, setF] = useState<Truck>({ deal_id: dealId, vehicle_no: "" });
  const [busy, setBusy] = useState(false);
  // Weight the freight is charged on, typed in the deal's unit; empty follows the seller's weighed quantity.
  const [fq, setFq] = useState("");
  const weightBased = isWeightUnit(quantityUnit);
  const shown = (kgv: number) => String(Math.round(fromStoredQuantity(kgv, quantityUnit) * 1000) / 1000);
  useEffect(() => {
    if (open) setFq(truck?.freight_qty_kg != null ? shown(Number(truck.freight_qty_kg)) : "");
    if (open) setF(truck ? { ...truck } : { deal_id: dealId, vehicle_no: "", loading_date: today(), status: "pending_loading", supplier_net_kg: 0, freight_rate: weightBased ? 0 : null, freight_amount: 0, freight_rate_unit: rateUnit, paid_by: "us", payer: "us", transport_by: "us" });
  }, [open, truck, dealId, rateUnit, weightBased]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof Truck>(k: K, v: Truck[K]) => setF((p) => ({ ...p, [k]: v }));

  const ours = (f.transport_by ?? "us") === "us";
  const arranger = f.transport_by === "buyer" ? "buyer" : "seller";
  const unit = (f.freight_rate_unit ?? rateUnit) as RateUnit;
  const perMetricTon = unit === "mt";
  const unitLabel = perMetricTon ? "metric ton" : unit === "kg" ? "kilogram" : "quintal";
  const sellerKg = defaultFreightKg;
  const typedKg = fq.trim() === "" ? null : toStoredQuantity(Number(fq), quantityUnit);
  // Same as the seller's weighed quantity means "follow it", so later changes in the Supplier tab still carry over.
  const overrideKg = typedKg == null || Math.abs(typedKg - sellerKg) < 0.0005 ? null : typedKg;
  const freightQty = overrideKg ?? sellerKg;
  const freight = Math.round((Number(f.freight_rate) || 0) * Number(freightQty) / (perMetricTon ? 1000 : unit === "kg" ? 1 : 100) * 100) / 100;

  async function save() {
    if (!f.vehicle_no.trim()) { toast.error("Vehicle number is required"); return; }
    if (f.status === "delivered" && (weightBased ? f.buyer_net_kg : f.buyer_quantity) == null) { toast.error("Enter the unloading quantity in the Buyer tab first"); return; }
    if (f.id && ours && weightBased && typedKg != null && (!Number.isFinite(typedKg) || typedKg < 0)) { toast.error("Enter a valid chargeable weight for freight"); return; }
    setBusy(true);
    const { id, created_at: _c, updated_at: _u, ...payload } = f;
    const clean = { ...payload, vehicle_no: f.vehicle_no.toUpperCase().trim(), ...(weightBased ? { freight_qty_kg: ours && id ? overrideKg : null } : {}) };
    const res = id ? await supabase.from("deal_trucks").update(clean).eq("id", id) : await supabase.from("deal_trucks").insert(clean);
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    toast.success(id ? "Truck updated" : "Truck added");
    onSaved(); onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{f.id ? "Edit truck" : "Add truck"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label>Transport arranged by</Label>
            <Select value={f.transport_by ?? "us"} onValueChange={(v) => setF((p) => v === "us" ? { ...p, transport_by: v, paid_by: "us", payer: "us", freight_rate: weightBased ? 0 : null, freight_amount: 0 } : { ...p, transport_by: v, transporter_id: null })}>
              <SelectTrigger aria-label="Transport arranged by"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="us">Us — we manage the freight</SelectItem><SelectItem value="supplier">Seller — truck details only</SelectItem><SelectItem value="buyer">Buyer — truck details only</SelectItem></SelectContent>
            </Select>
            {!ours && <p className="text-xs text-muted-foreground">The {arranger} arranges and pays this truck. Only its details are kept for communication: no freight is recorded, nothing is owed to a transporter and deal profit is not affected.</p>}
          </div>
          {ours && <div className="space-y-1"><Label>Transport company</Label><PartySelect role="transporter" value={f.transporter_id ?? null} onChange={(v) => set("transporter_id", v)} placeholder="Search transporter" /></div>}
          <div className="space-y-1"><Label htmlFor="vehicle">Vehicle registration no. *</Label><Input id="vehicle" value={f.vehicle_no} onChange={(e) => set("vehicle_no", e.target.value)} placeholder="KA01AB1234" /></div>
          <div className="space-y-1"><Label>Driver name</Label><Input value={f.driver_name ?? ""} onChange={(e) => set("driver_name", e.target.value)} /></div>
          <div className="space-y-1"><Label>Driver mobile</Label><Input value={f.driver_mobile ?? ""} onChange={(e) => set("driver_mobile", e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="truck-loading-date">Loading date</Label><Input id="truck-loading-date" type="date" value={f.loading_date ?? ""} onChange={(e) => set("loading_date", e.target.value || null)} /></div>
          {ours && <><div className="space-y-1"><Label>Cost borne by</Label>
            <Select value={f.paid_by ?? "us"} onValueChange={(v) => set("paid_by", v)}>
              <SelectTrigger aria-label="Freight cost borne by"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="supplier">Seller</SelectItem><SelectItem value="buyer">Buyer</SelectItem><SelectItem value="us">Us</SelectItem></SelectContent>
            </Select></div>
          {weightBased ? <>
          <div className="space-y-1"><Label htmlFor="freight">Agreed freight price per {unitLabel} (₹)</Label>
            <Input id="freight" type="number" min={0} step="0.01" value={f.freight_rate || ""} placeholder="0" onChange={(e) => set("freight_rate", Number(e.target.value))} />
          </div>
          <div className="space-y-1"><Label>Charge unit</Label>
            <Select value={unit} onValueChange={(v) => set("freight_rate_unit", v as RateUnit)}>
              <SelectTrigger aria-label="Freight charge unit"><SelectValue /></SelectTrigger>
              <SelectContent>{UNITS.map((u) => <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>)}</SelectContent>
            </Select></div>
          {f.id ? <div className="space-y-1 sm:col-span-2"><Label htmlFor="freight-weight">Chargeable weight for freight ({unitInfo(quantityUnit).short})</Label>
            <Input id="freight-weight" type="number" min={0} step="0.001" value={fq !== "" ? fq : sellerKg > 0 ? shown(sellerKg) : ""} placeholder="Follows the seller's weighed quantity" onChange={(e) => setFq(e.target.value)} />
            <p className="text-xs text-muted-foreground">{overrideKg == null ? "Taken from the quantity weighed at loading in the Supplier tab, before deductions. Change it here if the transporter is paid on a different weight." : `Set by you. The seller's weighed quantity is ${shown(sellerKg)} ${unitInfo(quantityUnit).short}; clear this box to follow it again.`} Freight for this truck: {inr(freight)}.</p>
          </div> : <p className="text-xs text-muted-foreground sm:col-span-2">Freight is charged on the quantity weighed at loading. After saving the truck and entering its quantity, open the truck again to change the chargeable weight for freight.</p>}</> : <div className="space-y-1"><Label htmlFor="direct-freight">Agreed freight amount (₹)</Label><Input id="direct-freight" type="number" min={0} step="0.01" value={f.freight_amount || ""} placeholder="0" onChange={(e) => set("freight_amount", Number(e.target.value))} /></div>}
          <p className="text-xs text-muted-foreground sm:col-span-2">{settleHint(f.paid_by ?? "us", f.payer ?? "us")}</p>
          {(f.payer ?? "us") !== "us" && <details className="sm:col-span-2 rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Payment responsibility</summary><div className="mt-3">
          <div className="space-y-1"><Label>Paid by</Label>
            <Select value={f.payer ?? "us"} onValueChange={(v) => set("payer", v)}>
              <SelectTrigger aria-label="Freight paid by"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="supplier">Seller</SelectItem><SelectItem value="buyer">Buyer</SelectItem><SelectItem value="us">Us</SelectItem></SelectContent>
            </Select></div>
          </div></details>}</>}
          {f.id && <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
          <div className="space-y-1"><Label>LR / Bilty no.</Label><Input value={f.lr_no ?? ""} onChange={(e) => set("lr_no", e.target.value)} /></div>
          <div className="space-y-1"><Label>Status</Label>
            <Select value={f.status ?? "pending_loading"} onValueChange={(v) => set("status", v as (typeof STATUSES)[number])}>
              <SelectTrigger aria-label="Truck status"><SelectValue /></SelectTrigger>
              <SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
            </Select></div>
          </div>}
          <div className="space-y-1 sm:col-span-2"><Label>Remarks</Label><Textarea rows={2} value={f.remarks ?? ""} onChange={(e) => set("remarks", e.target.value)} /></div>
          {ours && <p className="text-xs text-muted-foreground sm:col-span-2">Freight advances and payments are recorded with “Pay freight” so each rupee is counted once.</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={() => void save()} disabled={busy}>Save truck</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
