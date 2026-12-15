import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { today } from "@/lib/format";
import { fromStoredQuantity, toStoredQuantity, isWeightUnit, unitInfo } from "@/lib/measurement-units";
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
  const weightBased = !item && isWeightUnit(quantityUnit);
  useEffect(() => {
    if (!open || !truck) return;
    setUnit(quantityUnit);
    const v = item ? (load ? item.supplier_quantity : item.buyer_quantity) : weightBased ? (load ? truck.supplier_net_kg : truck.buyer_net_kg) : (load ? truck.supplier_quantity : truck.buyer_quantity);
    setW(v != null && Number(v) > 0 ? String(weightBased ? fromStoredQuantity(Number(v), quantityUnit) : v) : "");
    setDate((load ? truck.loading_date : truck.delivery_date) ?? today());
  }, [open, truck, load, quantityUnit, weightBased, item]);

  async function save() {
    if (!truck) return;
    const value = Number(w);
    if (!Number.isFinite(value) || !(value > 0)) { toast.error(`Enter a positive quantity in ${unitInfo(unit).short}`); return; }
    const kgv = toStoredQuantity(value, unit);
    setBusy(true);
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
          {weightBased && <QuantityUnitSelect value={unit} label="Weight measuring unit" weightOnly onChange={(v) => { if (w !== "") setW(String(fromStoredQuantity(toStoredQuantity(Number(w), unit), v))); setUnit(v); }} />}
          <div className="space-y-1"><Label htmlFor="net-kg">{weightBased ? "Net weight" : "Quantity"} at {load ? "loading" : "unloading"} ({unitInfo(unit).short})</Label>
            <Input id="net-kg" type="number" min={0} step="0.001" value={w} onChange={(e) => setW(e.target.value)} autoFocus /></div>
          <div className="space-y-1"><Label htmlFor="weigh-date">{load ? "Loading date" : "Unloading date"}</Label>
            <Input id="weigh-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={() => void save()} disabled={busy}>{weightBased ? "Save weight" : "Save quantity"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
