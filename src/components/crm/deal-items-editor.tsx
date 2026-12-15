import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { emptyItem, itemMargin, type DealItemDraft } from "@/lib/deal-items";
import { inr } from "@/lib/format";
import { isWeightUnit, unitInfo } from "@/lib/measurement-units";
import { Section } from "./ui-bits";

type Commodity = { id: string; name: string; quantity_unit: string; hsn_code: string | null; active: boolean };

/** Extra commodities of a deal: each line has its own quantity, unit, rates, GST % and HSN. */
export function DealItemsEditor({ items, onChange, commodities }: { items: DealItemDraft[]; onChange: (next: DealItemDraft[]) => void; commodities: Commodity[] }) {
  const patch = (idx: number, p: Partial<DealItemDraft>) => onChange(items.map((it, i) => (i === idx ? { ...it, ...p } : it)));
  const choose = (idx: number, id: string) => {
    const c = commodities.find((x) => x.id === id);
    const unit = c?.quantity_unit ?? "quintal";
    const cur = items[idx];
    patch(idx, { commodity_id: id, quantity_unit: unit, purchase_rate_unit: unit, selling_rate_unit: unit,
      p_hsn: cur?.p_hsn || c?.hsn_code || "", s_hsn: cur?.s_hsn || c?.hsn_code || "" });
  };
  const rateBox = (idx: number, it: DealItemDraft, side: "purchase" | "selling") => {
    const rk = side === "purchase" ? "purchase_rate" : "selling_rate";
    const uk = side === "purchase" ? "purchase_rate_unit" : "selling_rate_unit";
    const label = `${side === "purchase" ? "Purchase" : "Selling"} rate ${idx + 2}`;
    return (
      <div className="space-y-1">
        <Label htmlFor={`item-${idx}-${rk}`}>{side === "purchase" ? "Purchase rate *" : "Selling rate *"}</Label>
        <div className="flex gap-2">
          <Input id={`item-${idx}-${rk}`} aria-label={label} type="number" min={0} step="0.01" value={it[rk] || ""} placeholder="0" onChange={(e) => patch(idx, { [rk]: Number(e.target.value) })} />
          {isWeightUnit(it.quantity_unit) ? (
            <Select value={it[uk]} onValueChange={(v) => patch(idx, { [uk]: v })}>
              <SelectTrigger className="w-28" aria-label={`${label} unit`}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="kg">₹ / kg</SelectItem><SelectItem value="quintal">₹ / Qtl</SelectItem><SelectItem value="mt">₹ / MT</SelectItem></SelectContent>
            </Select>
          ) : <span className="self-center whitespace-nowrap text-sm text-muted-foreground">₹ / {unitInfo(it.quantity_unit).singular}</span>}
        </div>
      </div>
    );
  };
  const gstBox = (idx: number, it: DealItemDraft, p: "p" | "s") => {
    const word = p === "p" ? "Purchase" : "Sale";
    return (<>
      <div className="space-y-1"><Label htmlFor={`item-${idx}-${p}-gst`}>{word} GST %</Label>
        <Input id={`item-${idx}-${p}-gst`} type="number" min={0} max={100} step="0.01" value={it[`${p}_gst_pct`] || ""} placeholder="0" onChange={(e) => patch(idx, { [`${p}_gst_pct`]: Number(e.target.value) })} /></div>
      <div className="space-y-1"><Label htmlFor={`item-${idx}-${p}-hsn`}>{word} HSN code</Label>
        <Input id={`item-${idx}-${p}-hsn`} value={it[`${p}_hsn`]} onChange={(e) => patch(idx, { [`${p}_hsn`]: e.target.value })} /></div>
      <label className="flex items-end gap-2 pb-2 text-sm"><Switch checked={it[`${p}_tax_inclusive`]} onCheckedChange={(v) => patch(idx, { [`${p}_tax_inclusive`]: v })} />{word} rate includes tax</label>
    </>);
  };

  return (
    <Section title="More commodities in this deal" actions={<Button type="button" size="sm" variant="outline" onClick={() => onChange([...items, emptyItem()])}><Plus className="h-4 w-4" />Add commodity</Button>}>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">This deal has one commodity. Use Add commodity when the same supplier and buyer trade more than one product in it.</p> : (
        <div className="space-y-3">
          {items.map((it, idx) => {
            const margin = itemMargin(it);
            return (
              <div key={it.id ?? `new-${idx}`} className="space-y-3 rounded-md border p-3" data-testid={`deal-item-${idx}`}>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1"><Label>Commodity {idx + 2} *</Label>
                    <Select value={it.commodity_id} onValueChange={(v) => choose(idx, v)}>
                      <SelectTrigger aria-label={`Commodity ${idx + 2}`}><SelectValue placeholder="Choose" /></SelectTrigger>
                      <SelectContent>{commodities.filter((c) => c.active || c.id === it.commodity_id).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                    </Select></div>
                  <div className="space-y-1"><Label htmlFor={`item-${idx}-qty`}>Expected quantity ({unitInfo(it.quantity_unit).short})</Label>
                    <Input id={`item-${idx}-qty`} type="number" min={0} step="0.001" value={it.expected_quantity ?? ""} onChange={(e) => patch(idx, { expected_quantity: e.target.value === "" ? null : Number(e.target.value) })} /></div>
                  {rateBox(idx, it, "purchase")}
                  {rateBox(idx, it, "selling")}
                </div>
                <details className="rounded-md border p-3" open={it.p_gst_pct > 0 || it.s_gst_pct > 0}>
                  <summary className="cursor-pointer text-sm font-medium">GST and HSN for this commodity</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">{gstBox(idx, it, "p")}{gstBox(idx, it, "s")}</div>
                </details>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">{Number(it.expected_quantity) > 0 && it.purchase_rate > 0 && it.selling_rate > 0 ? `Estimated margin on this commodity: ${inr(margin)}` : ""}</p>
                  <Button type="button" size="sm" variant="ghost" aria-label={`Remove commodity ${idx + 2}`} onClick={() => onChange(items.filter((_, i) => i !== idx))}><Trash2 className="h-4 w-4" />Remove</Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}
