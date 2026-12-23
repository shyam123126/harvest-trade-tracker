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
  { key: "trade_name", label: "Business name", max: 120 }, { key: "gstin", label: "GSTIN", max: 15 }, { key: "phone", label: "Phone number", max: 30 },
  { key: "address", label: "Address", max: 120 }, { key: "address2", label: "Address line 2", max: 120 }, { key: "place", label: "Place", max: 120 },
  { key: "pincode", label: "PIN code", max: 6 },
] as const;
const BANK = [
  { key: "bank_name", label: "Bank name", max: 80 }, { key: "bank_account_no", label: "Account number", max: 30 },
  { key: "bank_ifsc", label: "IFSC", max: 11 }, { key: "bank_branch", label: "Branch", max: 80 },
] as const;
type Key = (typeof FIELDS)[number]["key"] | (typeof BANK)[number]["key"];
const blank: Record<Key, string> = {
  trade_name: "", gstin: "", phone: "", address: "", address2: "", place: "", pincode: "",
  bank_name: "", bank_account_no: "", bank_ifsc: "", bank_branch: "",
};

/** Our own business details, used as the "bill from" on e-Way Bill files. */
export function BusinessProfileSettings() {
  const qc = useQueryClient();
  const profile = useQuery(q.businessProfile());
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const p = profile.data;
    if (p) setF({
      trade_name: p.trade_name ?? "", gstin: p.gstin ?? "", phone: p.phone ?? "", address: p.address ?? "", address2: p.address2 ?? "", place: p.place ?? "", pincode: p.pincode ?? "",
      bank_name: p.bank_name ?? "", bank_account_no: p.bank_account_no ?? "", bank_ifsc: p.bank_ifsc ?? "", bank_branch: p.bank_branch ?? "",
    });
  }, [profile.data]);

  async function save() {
    const gstin = cleanGstin(f.gstin);
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) { toast.error("GSTIN must be 15 characters, starting with the 2-digit state code"); return; }
    if (f.pincode && !/^[1-9][0-9]{5}$/.test(f.pincode.trim())) { toast.error("PIN code must be 6 digits"); return; }
    const ifsc = f.bank_ifsc.trim().toUpperCase();
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) { toast.error("IFSC must be 11 characters, like SBIN0001234"); return; }
    setBusy(true);
    const v = (x: string) => x.trim() || null;
    const patch = { trade_name: v(f.trade_name), gstin: gstin || null, address: v(f.address), address2: v(f.address2), place: v(f.place), pincode: v(f.pincode),
      phone: v(f.phone), bank_name: v(f.bank_name), bank_account_no: v(f.bank_account_no), bank_ifsc: ifsc || null, bank_branch: v(f.bank_branch) };
    const { data, error } = await supabase.from("business_profile").update(patch).eq("id", true).select("id");
    setBusy(false);
    if (error || data.length === 0) { toast.error(error?.message ?? "Could not save the business details"); return; }
    toast.success("Business details saved");
    void qc.invalidateQueries();
  }

  const field = ({ key, label, max }: { key: Key; label: string; max: number }) => (
    <div key={key} className="space-y-1">
      <Label htmlFor={`bp-${key}`}>{label}</Label>
      <Input id={`bp-${key}`} value={f[key]} maxLength={max} onChange={(e) => setF((p) => ({ ...p, [key]: e.target.value }))} />
    </div>
  );
  return (
    <Section title="Our business details" className="lg:col-span-2">
      <p className="mb-3 text-sm text-muted-foreground">Printed on tax invoices and used on e-Way Bill files as the business that raises the invoice. The GSTIN and business name are required for both; the phone number and bank details are printed on invoices when filled.</p>
      <div className="grid gap-3 sm:grid-cols-3">{FIELDS.map(field)}</div>
      <h3 className="mb-2 mt-4 text-sm font-semibold">Bank details for payments</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{BANK.map(field)}</div>
      <div className="mt-3"><Button onClick={() => void save()} disabled={busy || !profile.data}>Save business details</Button></div>
    </Section>
  );
}
