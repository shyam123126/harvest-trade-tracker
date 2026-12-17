import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { q } from "@/lib/db";
import { buildEwayBill, cleanVehicle, downloadJson } from "@/lib/eway-bill";
import { inr, num, today } from "@/lib/format";
import { unitInfo } from "@/lib/measurement-units";

/** Prepares the e-Way Bill portal's bulk-upload file for one truck and keeps the number the portal issues. */
export function EwayBillDialog({ truckId, onClose, onSaved }: { truckId: string | null; onClose: () => void; onSaved: () => void }) {
  const info = useQuery({ ...q.ewayBill(truckId ?? ""), enabled: !!truckId });
  const [docNo, setDocNo] = useState("");
  const [docDate, setDocDate] = useState("");
  const [km, setKm] = useState("");
  const [ewb, setEwb] = useState("");
  const [busy, setBusy] = useState(false);
  const d = truckId ? info.data : undefined;
  useEffect(() => {
    if (!d) return;
    setDocNo(d.truck.eway_doc_no ?? d.deal.s_invoice_no ?? "");
    setDocDate(d.truck.eway_doc_date ?? d.deal.s_invoice_date ?? d.truck.loading_date ?? today());
    setKm(d.truck.distance_km == null ? "" : String(d.truck.distance_km));
    setEwb(d.truck.eway_bill_no ?? "");
  }, [d]);

  const built = d ? buildEwayBill({
    us: d.us, supplier: d.supplier, buyer: d.buyer, transporter: d.transporter,
    vehicleNo: d.truck.vehicle_no, lrNo: d.truck.lr_no, loadingDate: d.truck.loading_date,
    docNo, docDate, distanceKm: km.trim() === "" ? null : Number(km), today: today(), lines: d.lines,
  }) : null;

  async function save(): Promise<boolean> {
    if (!d) return false;
    const number = ewb.replace(/\s+/g, "");
    if (number && !/^[0-9]{12}$/.test(number)) { toast.error("The e-Way Bill number has 12 digits"); return false; }
    setBusy(true);
    const res = await supabase.from("deal_trucks").update({
      eway_doc_no: docNo.trim() || null, eway_doc_date: docDate || null,
      distance_km: km.trim() === "" || !Number.isInteger(Number(km)) ? null : Number(km), eway_bill_no: number || null,
    }).eq("id", d.truck.id);
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return false; }
    onSaved();
    return true;
  }
  function download() {
    if (!d || !built?.file) return;
    downloadJson(built.file, `eway-bill-${cleanVehicle(d.truck.vehicle_no)}-${docNo.trim().replace(/[^A-Za-z0-9]+/g, "-")}.json`);
    void save().then((ok) => { if (ok) toast.success("e-Way Bill file downloaded"); });
  }

  return (
    <Dialog open={!!truckId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>e-Way Bill file{d ? ` · ${d.truck.vehicle_no}` : ""}</DialogTitle></DialogHeader>
        {!d || !built ? <p className="text-sm text-muted-foreground">{info.isError ? "Could not load the truck's details." : "Loading…"}</p> : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1"><Label htmlFor="ewb-doc">Invoice number</Label><Input id="ewb-doc" maxLength={16} value={docNo} onChange={(e) => setDocNo(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="ewb-date">Invoice date</Label><Input id="ewb-date" type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="ewb-km">Distance (km)</Label><Input id="ewb-km" type="number" min={0} max={4000} step={1} value={km} placeholder="0" onChange={(e) => setKm(e.target.value)} /></div>
            </div>
            <p className="text-xs text-muted-foreground">Each truck needs its own invoice number. Leave the distance empty to let the portal work it out from the two PIN codes.</p>

            <div className="rounded-md border p-3 text-sm">
              <p><span className="text-muted-foreground">Billed by:</span> {d.us?.trade_name || "—"} · {d.us?.gstin || "no GSTIN"}</p>
              <p><span className="text-muted-foreground">Loaded at:</span> {d.supplier?.name ?? "—"}{d.supplier?.city ? `, ${d.supplier.city}` : ""}{d.supplier?.pincode ? ` – ${d.supplier.pincode}` : ""}</p>
              <p><span className="text-muted-foreground">Delivered to:</span> {d.buyer?.name ?? "—"}{d.buyer?.city ? `, ${d.buyer.city}` : ""}{d.buyer?.pincode ? ` – ${d.buyer.pincode}` : ""} · {d.buyer?.gstin || "unregistered"}</p>
              <ul className="mt-2 divide-y border-t">
                {d.lines.map((l) => (
                  <li key={l.sort_order} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-1.5">
                    <span className="min-w-0 truncate">{l.product_name} · HSN {l.hsn_code || "—"} · {num(l.quantity)} {unitInfo(l.quantity_unit).short}</span>
                    <span className="tabular-nums">{inr(l.taxable_amount)}{Number(l.gst_pct) > 0 ? ` + ${num(l.gst_pct, 2)}% GST` : ""}</span>
                  </li>
                ))}
              </ul>
            </div>

            {built.problems.length > 0 ? (
              <div role="group" aria-label="Still needed" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <p className="font-medium">Still needed before the file can be made</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">{built.problems.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            ) : (
              <p className="rounded-md border p-3 text-sm">The file is ready. Download it, then on the e-Way Bill portal open <strong>e-Waybill → Generate Bulk</strong>, choose the file and upload. The portal checks it and issues the number.</p>
            )}

            <div className="space-y-1">
              <Label htmlFor="ewb-no">e-Way Bill number (after the portal issues it)</Label>
              <Input id="ewb-no" inputMode="numeric" maxLength={14} className="sm:max-w-xs" value={ewb} onChange={(e) => setEwb(e.target.value)} />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button variant="outline" disabled={busy || !d} onClick={() => void save().then((ok) => { if (ok) { toast.success("e-Way Bill details saved"); onClose(); } })}>Save details</Button>
          <Button disabled={busy || !built?.file} onClick={download}>Download e-Way Bill file</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
