import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Party } from "@/lib/db";

type Form = Omit<Party, "id" | "created_at" | "updated_at" | "created_by" | "is_sample">;
const empty: Form = {
  name: "", contact_person: "", mobile: "", alt_mobile: "", address: "", city: "", state: "", pincode: "", gstin: "", pan: "",
  opening_balance: 0, opening_balance_type: "dr", bank_details: "", notes: "", active: true,
};

/** Keeps only the party's own fields: a loaded party can carry linked records (such as its old categories) that must not be sent back when saving. */
export function pickFields(party: Party): Form {
  const src = party as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.keys(empty).map((k) => [k, src[k] ?? empty[k as keyof Form]])) as Form;
}

export function PartyFormDialog({ open, onOpenChange, party, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; party?: Party | null; onSaved?: (id: string) => void;
}) {
  const [f, setF] = useState<Form>(empty);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setF(party ? pickFields(party) : empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, party]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  async function save() {
    if (!f.name.trim()) { toast.error("Party name is required"); return; }
    if (f.pincode && !/^[1-9][0-9]{5}$/.test(f.pincode)) { toast.error("PIN code must be 6 digits"); return; }
    if (f.gstin && !/^[0-9A-Z]{15}$/.test(f.gstin.toUpperCase())) { toast.error("GSTIN must be 15 characters"); return; }
    setBusy(true);
    const payload = { ...f, pincode: f.pincode || null, gstin: f.gstin ? f.gstin.toUpperCase() : null, pan: f.pan ? f.pan.toUpperCase() : null, opening_balance: Number(f.opening_balance) || 0 };
    const res = party
      ? await supabase.from("parties").update(payload).eq("id", party.id).select("id").single()
      : await supabase.from("parties").insert(payload).select("id").single();
    if (res.error || !res.data) { setBusy(false); { toast.error(res.error?.message ?? "Could not save"); return; } }
    const id = res.data.id;
    setBusy(false);
    toast.success(party ? "Party updated" : "Party added");
    onSaved?.(id);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{party ? "Edit party" : "Add party"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2 space-y-1"><Label htmlFor="p-name">Party name *</Label><Input id="p-name" value={f.name} onChange={(e) => set("name", e.target.value)} /></div>
          <p className="sm:col-span-2 text-sm text-muted-foreground">Any party can be a supplier, buyer or transporter. No category is required.</p>
          <div className="space-y-1"><Label>Contact person</Label><Input value={f.contact_person ?? ""} onChange={(e) => set("contact_person", e.target.value)} /></div>
          <div className="space-y-1"><Label>Mobile</Label><Input value={f.mobile ?? ""} onChange={(e) => set("mobile", e.target.value)} /></div>
          <div className="space-y-1"><Label>Alternate number</Label><Input value={f.alt_mobile ?? ""} onChange={(e) => set("alt_mobile", e.target.value)} /></div>
          <div className="space-y-1"><Label>City</Label><Input value={f.city ?? ""} onChange={(e) => set("city", e.target.value)} /></div>
          <div className="space-y-1"><Label>State</Label><Input value={f.state ?? ""} onChange={(e) => set("state", e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="p-pin">PIN code</Label><Input id="p-pin" inputMode="numeric" maxLength={6} value={f.pincode ?? ""} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} /></div>
          <div className="space-y-1"><Label>GSTIN</Label><Input value={f.gstin ?? ""} onChange={(e) => set("gstin", e.target.value)} /></div>
          <div className="space-y-1"><Label>PAN</Label><Input value={f.pan ?? ""} onChange={(e) => set("pan", e.target.value)} /></div>
          <div className="space-y-1">
            <Label>Opening balance (₹)</Label>
            <div className="flex gap-2">
              <Input type="number" min={0} step="0.01" value={f.opening_balance || ""} placeholder="0" onChange={(e) => set("opening_balance", Number(e.target.value))} />
              <Select value={f.opening_balance_type} onValueChange={(v) => set("opening_balance_type", v as "dr" | "cr")}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="dr">They owe us (Dr)</SelectItem><SelectItem value="cr">We owe them (Cr)</SelectItem></SelectContent>
              </Select>
            </div>
          </div>
          <div className="sm:col-span-2 space-y-1"><Label>Address</Label><Textarea rows={2} value={f.address ?? ""} onChange={(e) => set("address", e.target.value)} /></div>
          <div className="space-y-1"><Label>Bank details</Label><Textarea rows={2} value={f.bank_details ?? ""} onChange={(e) => set("bank_details", e.target.value)} /></div>
          <div className="space-y-1"><Label>Notes</Label><Textarea rows={2} value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={f.active} onCheckedChange={(v) => set("active", v)} />Active</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={() => void save()} disabled={busy}>Save party</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
