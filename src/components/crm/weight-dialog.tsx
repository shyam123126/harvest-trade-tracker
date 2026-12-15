import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { today } from "@/lib/format";
import { fromStoredQuantity, toStoredQuantity, isWeightUnit, unitInfo } from "@/lib/measurement-units";
import { chargeable, type DeductionDraft } from "@/lib/weight-deductions";
import { QuantityUnitSelect } from "./quantity-unit-select";

export type WeighMode = "loading" | "unloading";
export type WeighTruck = { id: string; vehicle_no: string; supplier_net_kg: number | null; buyer_net_kg: number | null; loading_date: string | null; delivery_date: string | null; supplier_quantity?: number | null; buyer_quantity?: number | null; status?: string | null };
/** One of the deal's additional commodities on this truck; its quantity is kept in the commodity's own unit. */
export type WeighItem = { deal_item_id: string; name: string; unit: string; supplier_quantity: number | null; buyer_quantity: number | null };

/** Loading weight is entered on the purchase side, unloading weight on the sale side. */
export function WeightDialog({ open, onOpenChange, mode, truck, onSaved, quantityUnit: dealUnit = "kg", item = null }: {
  open: boolean; onOpenChange: (o: boolean) => void; mode: WeighMode; truck: WeighTruck | null; onSaved: () => void;
  quantityUnit?: string; item?: WeighItem | null;
}) {
  const quantityUnit = item ? item.unit : dealUnit;
  const load = mode === "loading";
  const [w, setW] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState(quantityUnit);
  const [deds, setDeds] = useState<DeductionDraft[]>([]);
  const side = load ? "supplier" : "buyer";
  const weightBased = !item && isWeightUnit(quantityUnit);
  useEffect(() => {
    if (!open || !truck) return;
    setUnit(quantityUnit);
    const v = item ? (load ? item.supplier_quantity : item.buyer_quantity) : weightBased ? (load ? truck.supplier_net_kg : truck.buyer_net_kg) : (load ? truck.supplier_quantity : truck.buyer_quantity);
    const shown = (x: number) => Math.round((weightBased ? fromStoredQuantity(x, quantityUnit) : x) * 1000) / 1000;
    setW(v != null && Number(v) > 0 ? String(shown(Number(v))) : "");
    setDeds([]);
    setDate((load ? truck.loading_date : truck.delivery_date) ?? today());
    // The saved quantity is the chargeable one, so the weighed quantity is it plus the saved deductions.
    let stale = false;
    const base = supabase.from("truck_deductions").select("name, quantity").eq("truck_id", truck.id).eq("side", side).order("created_at");
    void (item ? base.eq("deal_item_id", item.deal_item_id) : base.is("deal_item_id", null)).then(({ data }) => {
      if (stale || !data || data.length === 0) return;
      setDeds(data.map((r) => ({ name: r.name, qty: String(shown(Number(r.quantity))) })));
      setW(String(shown(Number(v ?? 0) + data.reduce((t, r) => t + Number(r.quantity), 0))));
    });
    return () => { stale = true; };
  }, [open, truck, load, quantityUnit, weightBased, item, side]);
  const calc = chargeable(w, deds);

  async function save() {
    if (!truck) return;
    if (calc.problem) { toast.error(calc.problem); return; }
    const value = calc.net;
    const kgv = toStoredQuantity(value, unit);
    setBusy(true);
    // Deductions are replaced first; the chargeable quantity saved after them is what the deal is calculated on.
    const old = supabase.from("truck_deductions").delete().eq("truck_id", truck.id).eq("side", side);
    const cleared = await (item ? old.eq("deal_item_id", item.deal_item_id) : old.is("deal_item_id", null));
    const added = cleared.error || calc.kept.length === 0 ? cleared : await supabase.from("truck_deductions").insert(calc.kept.map((r) => ({
      truck_id: truck.id, deal_item_id: item ? item.deal_item_id : null, side, name: r.name, quantity: weightBased ? toStoredQuantity(r.qty, unit) : r.qty })));
    if (added.error) { setBusy(false); toast.error(added.error.message); return; }
    if (item) {
      const saved = await supabase.from("truck_items").upsert(
        { truck_id: truck.id, deal_item_id: item.deal_item_id, ...(load ? { supplier_quantity: value } : { buyer_quantity: value }) }, { onConflict: "truck_id,deal_item_id" });
      // The truck moves forward with its load, but a later edit of a loading quantity never sets it back.
      const moved = saved.error ? saved : await supabase.from("deal_trucks").update(load
        ? { loading_date: date || null, ...(truck.status == null || truck.status === "pending_loading" ? { status: "loaded" as const } : {}) }
        : { delivery_date: date || null, status: "delivered" as const }).eq("id", truck.id);
      setBusy(false);
      if (moved.error) { toast.error(moved.error.message); return; }
      toast.success(`${item.name}: ${load ? "loading" : "unloading"} quantity saved`);
      onSaved(); onOpenChange(false);
      return;
    }
    const patch = weightBased ? (load
      ? { supplier_net_kg: kgv, loading_date: date || null, status: "loaded" as const }
      : { buyer_net_kg: kgv, delivery_date: date || null, status: "delivered" as const }) : (load
      ? { supplier_quantity: value, loading_date: date || null, status: "loaded" as const }
      : { buyer_quantity: value, delivery_date: date || null, status: "delivered" as const });
    const res = await supabase.from("deal_trucks").update(patch).eq("id", truck.id);
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    toast.success(load ? "Loading weight saved" : "Unloading weight saved");
    onSaved(); onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{load ? "Loading" : "Unloading"} {weightBased ? "weight" : "quantity"} · {truck?.vehicle_no}{item ? ` · ${item.name}` : ""}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          {weightBased && <QuantityUnitSelect value={unit} label="Weight measuring unit" weightOnly onChange={(v) => { const conv = (x: string) => (x.trim() === "" ? x : String(fromStoredQuantity(toStoredQuantity(Number(x), unit), v))); setW(conv(w)); setDeds((ds) => ds.map((r) => ({ ...r, qty: conv(r.qty) }))); setUnit(v); }} />}
          <div className="space-y-1"><Label htmlFor="net-kg">{weightBased ? "Weight" : "Quantity"} at {load ? "loading" : "unloading"} ({unitInfo(unit).short})</Label>
            <Input id="net-kg" type="number" min={0} step="0.001" value={w} onChange={(e) => setW(e.target.value)} autoFocus /></div>
          <fieldset className="space-y-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">Deductions</legend>
            {deds.map((r, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-2">
                <Input aria-label={`Deduction ${i + 1} name`} placeholder="Name, e.g. Moisture" value={r.name} onChange={(e) => setDeds((ds) => ds.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <Input aria-label={`Deduction ${i + 1} ${weightBased ? "weight" : "quantity"}`} type="number" min={0} step="0.001" placeholder={unitInfo(unit).short} value={r.qty} onChange={(e) => setDeds((ds) => ds.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                <Button type="button" size="icon" variant="ghost" aria-label={`Remove deduction ${i + 1}`} onClick={() => setDeds((ds) => ds.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => setDeds((ds) => [...ds, { name: "", qty: "" }])}><Plus className="h-4 w-4" />Add deduction</Button>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t pt-2 text-sm">
              <span className="text-muted-foreground">Total deductions</span><span className="text-right tabular-nums">{calc.deducted} {unitInfo(unit).short}</span>
              <span className="font-medium">Chargeable {weightBased ? "weight" : "quantity"}</span><span className="text-right font-semibold tabular-nums" data-testid="chargeable">{calc.net > 0 ? calc.net : 0} {unitInfo(unit).short}</span>
            </div>
            <p className="text-xs text-muted-foreground">The {load ? "purchase" : "sale"} amount is calculated on the chargeable {weightBased ? "weight" : "quantity"}.</p>
          </fieldset>
          <div className="space-y-1"><Label htmlFor="weigh-date">{load ? "Loading date" : "Unloading date"}</Label>
            <Input id="weigh-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={() => void save()} disabled={busy}>{weightBased ? "Save weight" : "Save quantity"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
