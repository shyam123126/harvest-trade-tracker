import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { q } from "@/lib/db";
import { cleanGstin } from "@/lib/eway-bill";
import { Section } from "./ui-bits";

const FIELDS = [
  { key: "trade_name", label: "Business name" }, { key: "gstin", label: "GSTIN" }, { key: "address", label: "Address" },
  { key: "address2", label: "Address line 2" }, { key: "place", label: "Place" }, { key: "pincode", label: "PIN code" },
] as const;
type Key = (typeof FIELDS)[number]["key"];
const blank: Record<Key, string> = { trade_name: "", gstin: "", address: "", address2: "", place: "", pincode: "" };

/** Our own business details, used as the "bill from" on e-Way Bill files. */
export function BusinessProfileSettings() {
  const qc = useQueryClient();
  const profile = useQuery(q.businessProfile());
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const p = profile.data;
    if (p) setF({ trade_name: p.trade_name ?? "", gstin: p.gstin ?? "", address: p.address ?? "", address2: p.address2 ?? "", place: p.place ?? "", pincode: p.pincode ?? "" });
  }, [profile.data]);

  async function save() {
    const gstin = cleanGstin(f.gstin);
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) { toast.error("GSTIN must be 15 characters, starting with the 2-digit state code"); return; }
    if (f.pincode && !/^[1-9][0-9]{5}$/.test(f.pincode.trim())) { toast.error("PIN code must be 6 digits"); return; }
    setBusy(true);
    const v = (x: string) => x.trim() || null;
    const patch = { trade_name: v(f.trade_name), gstin: gstin || null, address: v(f.address), address2: v(f.address2), place: v(f.place), pincode: v(f.pincode) };
    const { data, error } = await supabase.from("business_profile").update(patch).eq("id", true).select("id");
    setBusy(false);
    if (error || data.length === 0) { toast.error(error?.message ?? "Could not save the business details"); return; }
    toast.success("Business details saved");
    void qc.invalidateQueries();
  }

  return (
    <Section title="Our business details" className="lg:col-span-2">
      <p className="mb-3 text-sm text-muted-foreground">Printed on tax invoices and used on e-Way Bill files as the business that raises the invoice. The GSTIN and business name are required for both.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {FIELDS.map(({ key, label }) => (
          <div key={key} className="space-y-1">
            <Label htmlFor={`bp-${key}`}>{label}</Label>
            <Input id={`bp-${key}`} value={f[key]} maxLength={key === "pincode" ? 6 : key === "gstin" ? 15 : 120} onChange={(e) => setF((p) => ({ ...p, [key]: e.target.value }))} />
          </div>
        ))}
      </div>
      <div className="mt-3"><Button onClick={() => void save()} disabled={busy || !profile.data}>Save business details</Button></div>
    </Section>
  );
}
