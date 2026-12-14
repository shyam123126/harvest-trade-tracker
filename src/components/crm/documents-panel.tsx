import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Trash2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { q } from "@/lib/db";
import { fmtDate, inr, labelize } from "@/lib/format";
import { checkDocFiles, DOC_ACCEPT, uploadDocuments } from "@/lib/documents";
import { Empty, Section } from "./ui-bits";

const TYPES = ["purchase_bill", "sales_bill", "lr_bilty", "weighbridge_slip", "transport_bill", "payment_receipt", "other"];

export function DocumentsPanel({ link, trucks }: { link: { deal_id?: string; party_id?: string; payment_id?: string; expense_id?: string; settlement_id?: string }; trucks?: { id: string | null; vehicle_no: string | null }[] }) {
  const qc = useQueryClient();
  const docs = useQuery(q.documents(link));
  const [type, setType] = useState("other");
  const [truck, setTruck] = useState("none");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(picked: File[]) {
    const { ok, rejected } = checkDocFiles(picked);
    if (rejected.length) toast.error(rejected.join("\n"));
    if (ok.length === 0) return;
    setBusy(true);
    const failed = await uploadDocuments(ok, { ...link, truck_id: truck === "none" ? null : truck }, type);
    setBusy(false);
    if (failed.length) toast.error(`Could not upload: ${failed.join(", ")}`);
    if (failed.length < ok.length) toast.success(`${ok.length - failed.length} document(s) uploaded`);
    void qc.invalidateQueries({ queryKey: ["documents"] });
  }
  async function open(path: string) {
    const { data, error } = await supabase.storage.from("documents").createSignedUrl(path, 300);
    if (error || !data) { toast.error(error?.message ?? "Could not open file"); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  }
  async function remove(id: string, path: string) {
    await supabase.storage.from("documents").remove([path]);
    const { error } = await supabase.from("documents").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    void qc.invalidateQueries({ queryKey: ["documents"] });
  }
  return (
    <Section title="Documents" actions={<>
      <Select value={type} onValueChange={setType}><SelectTrigger className="h-8 w-40" aria-label="Document type"><SelectValue /></SelectTrigger>
        <SelectContent>{TYPES.map((t) => <SelectItem key={t} value={t}>{labelize(t)}</SelectItem>)}</SelectContent></Select>
      {trucks && trucks.length > 0 && (
        <Select value={truck} onValueChange={setTruck}><SelectTrigger className="h-8 w-36" aria-label="Truck"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="none">Whole deal</SelectItem>{trucks.map((t) => <SelectItem key={t.id ?? ""} value={t.id ?? ""}>{t.vehicle_no}</SelectItem>)}</SelectContent></Select>
      )}
      <input ref={input} type="file" multiple accept={DOC_ACCEPT} className="hidden" aria-label="Upload documents" onChange={(e) => { const f = Array.from(e.target.files ?? []); if (f.length) void upload(f); e.target.value = ""; }} />
      <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}><Upload className="h-4 w-4" />Upload</Button>
    </>}>
      {(docs.data ?? []).length === 0 ? <Empty>No documents uploaded. Add bills, LR/bilty, weighbridge slips or payment proofs (PDF, PNG, JPEG, Word, Excel · max 2 MB each).</Empty> : (
        <ul className="divide-y">
          {(docs.data ?? []).map((d) => (
            <li key={d.id ?? d.file_path} className="flex items-center gap-2 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <button className="block max-w-full truncate text-left text-primary" onClick={() => void open(d.file_path ?? "")}>{d.file_name}</button>
                <p className="text-xs text-muted-foreground">{labelize(d.doc_type ?? "other")} · uploaded {fmtDate(d.created_at)}
                  {d.ref_no && <> · {d.source === "settlement" ? "Direct settlement" : labelize(d.payment_type ?? "payment")} {d.ref_no}</>}
                  {d.ref_amount != null && <> · {inr(d.ref_amount)}</>}
                  {d.ref_date && <> on {fmtDate(d.ref_date)}</>}
                  {d.ref_party_name && <> · {d.ref_party_name}{d.ref_other_party_name ? ` → ${d.ref_other_party_name}` : ""}</>}
                  {d.payment_mode && <> · {labelize(d.payment_mode)}</>}
                </p>
              </div>
              <Button size="icon" variant="ghost" aria-label="Delete document" onClick={() => void remove(d.id ?? "", d.file_path ?? "")}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
