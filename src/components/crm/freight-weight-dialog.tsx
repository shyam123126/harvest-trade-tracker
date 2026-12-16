import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fromStoredQuantity, toStoredQuantity, unitInfo } from "@/lib/measurement-units";

export type FreightWeightTruck = { id: string; vehicle_no: string; freight_qty_kg: number | null; freight_default_kg: number | null };

/** Sets the weight a truck's freight is charged on; saving the seller's weighed quantity (or nothing) keeps following it. */
export function FreightWeightDialog({ truck, onClose, quantityUnit, onSaved }: {
  truck: FreightWeightTruck | null; onClose: () => void; quantityUnit: string; onSaved: () => void;
}) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const short = unitInfo(quantityUnit).short;
  const shown = (kg: number) => String(Math.round(fromStoredQuantity(kg, quantityUnit) * 1000) / 1000);
  const sellerKg = Number(truck?.freight_default_kg ?? 0);
  useEffect(() => {
    if (!truck) return;
    const kg = truck.freight_qty_kg != null ? Number(truck.freight_qty_kg) : Number(truck.freight_default_kg ?? 0);
    setV(kg > 0 ? shown(kg) : "");
  }, [truck]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!truck) return;
    const typed = v.trim() === "" ? null : toStoredQuantity(Number(v), quantityUnit);
    if (typed != null && (!Number.isFinite(typed) || typed < 0)) { toast.error("Enter a valid chargeable quantity"); return; }
    const kg = typed == null || Math.abs(typed - sellerKg) < 0.0005 ? null : typed;
    setBusy(true);
    const res = await supabase.from("deal_trucks").update({ freight_qty_kg: kg }).eq("id", truck.id);
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    toast.success("Chargeable quantity saved");
    onSaved(); onClose();
  }
  return (
    <Dialog open={!!truck} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Chargeable quantity for freight · {truck?.vehicle_no}</DialogTitle></DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="freight-chargeable">Chargeable quantity ({short})</Label>
          <Input id="freight-chargeable" type="number" min={0} step="0.001" value={v} placeholder="0" onChange={(e) => setV(e.target.value)} />
          <p className="text-xs text-muted-foreground">The seller's weighed quantity at loading is {shown(sellerKg)} {short}. Clear the box to follow it again.</p>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={() => void save()} disabled={busy}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
