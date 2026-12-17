import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { q } from "@/lib/db";
import { Section } from "./ui-bits";

type Patch = Database["public"]["Tables"]["reminder_settings"]["Update"];
const ROWS = [
  { on: "buyer_alert", days: "buyer_days", title: "Overdue buyer collections", text: "a buyer still owes on a deal" },
  { on: "supplier_alert", days: "supplier_days", title: "Pending seller payments", text: "we still owe the seller on a deal" },
  { on: "freight_alert", days: "freight_days", title: "Unpaid transporter freight", text: "a truck's freight is still unpaid" },
  { on: "transit_alert", days: "transit_days", title: "Deals still in transit", text: "a deal's truck is still in transit" },
] as const;

/** Switches for the automatic payment alerts shown in the bell. */
export function AlertSettings() {
  const qc = useQueryClient();
  const settings = useQuery(q.reminderSettings());
  const [days, setDays] = useState<Record<string, string>>({});
  useEffect(() => {
    const s = settings.data;
    if (s) setDays({ buyer_days: String(s.buyer_days), supplier_days: String(s.supplier_days), freight_days: String(s.freight_days), transit_days: String(s.transit_days) });
  }, [settings.data]);

  async function save(patch: Patch) {
    const { error } = await supabase.from("reminder_settings").update(patch).eq("id", true);
    if (error) { toast.error(error.message); return; }
    toast.success("Alerts updated");
    void qc.invalidateQueries({ queryKey: ["reminder-settings"] });
    void qc.invalidateQueries({ queryKey: ["payment-alerts"] });
  }
  function saveDays(key: (typeof ROWS)[number]["days"]) {
    const v = Number(days[key]);
    if (!Number.isInteger(v) || v < 0) { toast.error("Enter a whole number of days"); return; }
    if (settings.data && settings.data[key] === v) return;
    void save({ [key]: v } as Patch);
  }

  const s = settings.data;
  return (
    <Section title="Alerts" className="lg:col-span-2">
      <p className="mb-3 text-sm text-muted-foreground">Automatic alerts appear in the bell at the top, next to the reminders you add yourself. Switch each one on or off and choose after how many days it should show.</p>
      {!s ? <p className="text-sm text-muted-foreground">{settings.isError ? "Could not load the alert settings." : "Loading…"}</p> : (
        <div className="divide-y">
          {ROWS.map((r) => (
            <div key={r.on} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">{r.title}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>Alert when {r.text} after</span>
                  <Input type="number" min={0} step={1} aria-label={`${r.title}: days`} className="h-7 w-16" disabled={!s[r.on]}
                    value={days[r.days] ?? ""} onChange={(e) => setDays((d) => ({ ...d, [r.days]: e.target.value }))} onBlur={() => saveDays(r.days)} />
                  <span>{r.on === "freight_alert" || r.on === "transit_alert" ? "days from loading" : "days from the deal date"}</span>
                </div>
              </div>
              <Switch aria-label={r.title} checked={s[r.on]} onCheckedChange={(v) => void save({ [r.on]: v } as Patch)} />
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
