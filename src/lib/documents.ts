import { supabase } from "@/integrations/supabase/client";

/** Upload limit per file; the storage bucket enforces the same limit. */
export const MAX_DOC_BYTES = 2 * 1024 * 1024;
export const DOC_ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx";
const ALLOWED = /\.(pdf|png|jpe?g|webp|docx?|xlsx?)$/i;

/** Splits picked files into ones we can upload and readable reasons for the rest. */
export function checkDocFiles(files: File[]): { ok: File[]; rejected: string[] } {
  const ok: File[] = []; const rejected: string[] = [];
  for (const f of files) {
    if (!ALLOWED.test(f.name)) rejected.push(`${f.name}: only PDF, PNG, JPEG, Word or Excel files`);
    else if (f.size > MAX_DOC_BYTES) rejected.push(`${f.name}: larger than 2 MB`);
    else ok.push(f);
  }
  return { ok, rejected };
}

export type DocLink = { deal_id?: string; party_id?: string; payment_id?: string; expense_id?: string; settlement_id?: string; truck_id?: string | null };

/** Uploads each file and records it against the link; returns names that failed. */
export async function uploadDocuments(files: File[], link: DocLink, docType: string): Promise<string[]> {
  const failed: string[] = [];
  const folder = link.payment_id ?? link.settlement_id ?? link.deal_id ?? link.party_id ?? link.expense_id ?? "misc";
  for (const file of files) {
    const path = `${folder}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, "_")}`;
    const up = await supabase.storage.from("documents").upload(path, file);
    if (up.error) { failed.push(file.name); continue; }
    const ins = await supabase.from("documents").insert({ ...link, doc_type: docType, file_path: path, file_name: file.name });
    if (ins.error) { failed.push(file.name); await supabase.storage.from("documents").remove([path]); }
  }
  return failed;
}
