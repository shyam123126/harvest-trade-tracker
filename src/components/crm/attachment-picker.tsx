import { useRef } from "react";
import { toast } from "sonner";
import { Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkDocFiles, DOC_ACCEPT } from "@/lib/documents";

/** Lets the user pick several proof files before a record is saved. */
export function AttachmentPicker({ files, onChange, label = "Payment proof & documents" }: { files: File[]; onChange: (f: File[]) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2 rounded-md border border-dashed p-3 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{label} <span className="font-normal text-muted-foreground">(optional · PDF, PNG, JPEG, Word, Excel · max 2 MB each)</span></p>
        <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}><Paperclip className="h-4 w-4" />Add files</Button>
        <input ref={input} type="file" multiple accept={DOC_ACCEPT} className="hidden" aria-label={label}
          onChange={(e) => {
            const { ok, rejected } = checkDocFiles(Array.from(e.target.files ?? []));
            if (rejected.length) toast.error(rejected.join("\n"));
            if (ok.length) onChange([...files, ...ok]);
            e.target.value = "";
          }} />
      </div>
      {files.length > 0 && (
        <ul className="space-y-1 text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
              <span className="truncate">{f.name}</span><span className="text-xs text-muted-foreground">{(f.size / 1024).toFixed(0)} KB</span>
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
