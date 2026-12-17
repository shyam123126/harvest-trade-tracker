import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, Check, Clock, Plus, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { q, n, outstandingLabel, type PaymentAlert } from "@/lib/db";
import { fmtDate, inr, today } from "@/lib/format";
import { ALERT_LABEL, addDays, bellCount, dealDue, groupReminders, reminderPreset, selectedDue } from "@/lib/reminders";
import { Checkbox } from "@/components/ui/checkbox";
import { PartySelect } from "./party-select";
import { PaymentDialog, type PaymentPreset } from "./payment-form";

type Reminder = { id: string; direction: string; party_id: string; deal_id: string | null; deal_ids?: string[] | null; amount: number | null; due_date: string; note: string | null;
  parties: { name: string } | null; deals: { deal_no: string | null } | null };

/** "Put off until" menu shared by reminders and automatic alerts. */
function SnoozeMenu({ onPick }: { onPick: (date: string) => void }) {
  const now = today();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" className="h-7 px-2 text-xs"><Clock className="h-3.5 w-3.5" />Snooze</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onPick(addDays(now, 1))}>Tomorrow</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onPick(addDays(now, 3))}>In 3 days</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onPick(addDays(now, 7))}>In a week</DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="px-2 py-1.5">
          <Label htmlFor="snooze-date" className="text-xs text-muted-foreground">Pick a date</Label>
          <Input id="snooze-date" type="date" min={addDays(now, 1)} className="mt-1 h-8" onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => { if (e.target.value > now) onPick(e.target.value); }} />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Group({ title, tone, children }: { title: string; tone?: string; children: ReactNode }) {
  return <div><p className={`px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide ${tone ?? "text-muted-foreground"}`}>{title}</p><ul className="divide-y">{children}</ul></div>;
}

export function RemindersBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pay, setPay] = useState<{ preset: PaymentPreset; reminderId?: string } | null>(null);
  const reminders = useQuery(q.reminders());
  const alerts = useQuery(q.paymentAlerts());
  const settings = useQuery(q.reminderSettings());
  const transitDays = Math.max(1, Number(settings.data?.transit_days ?? 2) || 2);
  const deals = useQuery({ ...q.deals(), enabled: open });
  const now = today();
  const rows = (reminders.data ?? []) as Reminder[];
  const alertRows = alerts.data ?? [];
  const g = groupReminders(rows, now);
  const count = bellCount(rows, alertRows.length, now);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["reminders"] }); void qc.invalidateQueries({ queryKey: ["payment-alerts"] }); };

  async function run(res: PromiseLike<{ error: { message: string } | null }>, msg: string) {
    const { error } = await res;
    if (error) { toast.error(error.message); return; }
    toast.success(msg); refresh();
  }
  const markDone = (id: string, msg = "Reminder marked done") =>
    run(supabase.from("payment_reminders").update({ status: "done", done_at: new Date().toISOString() }).eq("id", id), msg);
  const snooze = (id: string, date: string) => run(supabase.from("payment_reminders").update({ due_date: date }).eq("id", id), `Reminder moved to ${fmtDate(date)}`);
  const snoozeAlert = (a: PaymentAlert, date: string) => {
    if (!a.kind || !a.ref_id) return;
    void run(supabase.from("payment_alert_snoozes").upsert({ kind: a.kind, ref_id: a.ref_id, snooze_until: date }, { onConflict: "kind,ref_id" }), `Alert hidden until ${fmtDate(date)}`);
  };

  const dealIds = (r: Reminder) => (r.deal_ids?.length ? r.deal_ids : r.deal_id ? [r.deal_id] : []);
  const linkedDeals = (r: Reminder) => dealIds(r).flatMap((id) => (deals.data ?? []).filter((d) => d.id === id));
  function recordFor(r: Reminder) {
    setPay({ preset: reminderPreset(r, linkedDeals(r)), reminderId: r.id }); setOpen(false);
  }
  function recordAlert(a: PaymentAlert) {
    if (!a.party_id) return;
    setPay({ preset: { type: a.kind === "buyer" ? "buyer_receipt" : a.kind === "supplier" ? "supplier_payment" : "transporter_payment",
      partyId: a.party_id, ...(a.deal_id ? { dealId: a.deal_id } : {}), ...(a.truck_id ? { truckId: a.truck_id } : {}), amount: n(a.amount) } });
    setOpen(false);
  }

  const reminderItem = (r: Reminder) => {
    const collect = r.direction === "collect";
    const ids = dealIds(r);
    const linked = linkedDeals(r);
    const head = <><span className="truncate font-medium">{r.parties?.name ?? "Party"}</span>{ids.length > 1 ? <span className="shrink-0 text-xs text-muted-foreground">· {ids.length} deals</span>
      : r.deals?.deal_no ? <span className="shrink-0 text-xs text-muted-foreground">· {r.deals.deal_no}</span> : null}</>;
    return (
      <li key={r.id} className="px-3 py-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="min-w-0">
            {r.deal_id
              ? <Link to="/deals/$dealId" params={{ dealId: r.deal_id }} search={{ tab: collect ? "buyer" : "supplier" }} onClick={() => setOpen(false)} className="flex min-w-0 items-center gap-1 text-sm hover:underline">{head}</Link>
              : <Link to="/parties/$partyId" params={{ partyId: r.party_id }} onClick={() => setOpen(false)} className="flex min-w-0 items-center gap-1 text-sm hover:underline">{head}</Link>}
            <p className="text-xs text-muted-foreground">{collect ? "To collect" : "To pay"} · {fmtDate(r.due_date)}{r.note ? ` · ${r.note}` : ""}</p>
            {ids.length > 1 && linked.length > 0 && <ul className="mt-1 grid gap-0.5">{linked.map((d) => {
              const due = dealDue(d, r.party_id, r.direction);
              return <li key={d.id} className="flex items-center justify-between gap-2 text-xs">
                <Link to="/deals/$dealId" params={{ dealId: d.id ?? "" }} search={{ tab: due.label === "to receive" ? "buyer" : "supplier" }} onClick={() => setOpen(false)} className="truncate hover:underline">{d.deal_no}</Link>
                <span className="shrink-0 tabular-nums text-muted-foreground">{due.amount > 0.005 ? `${inr(due.amount)} ${due.label}` : "Settled"}</span>
              </li>;
            })}</ul>}
          </div>
          {r.amount ? <span className={`shrink-0 text-sm font-semibold tabular-nums ${collect ? "text-success" : "text-loss"}`}>{inr(r.amount)}</span> : null}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => recordFor(r)}><Wallet className="h-3.5 w-3.5" />Record payment</Button>
          <SnoozeMenu onPick={(d) => void snooze(r.id, d)} />
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void markDone(r.id)}><Check className="h-3.5 w-3.5" />Done</Button>
        </div>
      </li>
    );
  };

  const alertItem = (a: PaymentAlert) => (
    <li key={`${a.kind}-${a.ref_id}`} className="px-3 py-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <Link to="/deals/$dealId" params={{ dealId: a.deal_id ?? "" }} search={{ tab: a.kind === "buyer" ? "buyer" : a.kind === "supplier" ? "supplier" : "transport" }}
            onClick={() => setOpen(false)} className="flex min-w-0 items-center gap-1 text-sm hover:underline">
            <span className="truncate font-medium">{a.party_name ?? (a.kind === "transit" ? "No buyer" : "No transporter")}</span>
            <span className="shrink-0 text-xs text-muted-foreground">· {a.deal_no}{a.vehicle_no ? ` · ${a.vehicle_no}` : ""}</span>
          </Link>
          <p className="text-xs text-muted-foreground">{ALERT_LABEL[a.kind ?? ""] ?? "Payment alert"} · {a.days_pending} days since {fmtDate(a.since_date)}</p>
        </div>
        {a.kind !== "transit" && <span className={`shrink-0 text-sm font-semibold tabular-nums ${a.kind === "buyer" ? "text-success" : "text-loss"}`}>{inr(a.amount)}</span>}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {a.kind === "transit"
          ? <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => snoozeAlert(a, addDays(now, transitDays))}>Remind again in {transitDays} {transitDays === 1 ? "day" : "days"}</Button>
          : a.party_id && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => recordAlert(a)}><Wallet className="h-3.5 w-3.5" />Record payment</Button>}
        <SnoozeMenu onPick={(d) => snoozeAlert(a, d)} />
      </div>
    </li>
  );

  const nothing = rows.length === 0 && alertRows.length === 0;
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" className="relative px-2.5" aria-label={count > 0 ? `Payment reminders, ${count} need attention` : "Payment reminders"}>
            <Bell className="h-4 w-4" />
            {count > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground">{count > 99 ? "99+" : count}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
            <p className="text-sm font-semibold">Payment reminders</p>
            <Button size="sm" className="h-7" onClick={() => { setAdding(true); setOpen(false); }}><Plus className="h-3.5 w-3.5" />New reminder</Button>
          </div>
          <div className="max-h-[min(28rem,70vh)] overflow-y-auto pb-2">
            {reminders.isError || alerts.isError ? <p className="p-4 text-sm text-loss">Could not load reminders. Try again in a moment.</p>
              : reminders.isPending || alerts.isPending ? <p className="p-4 text-sm text-muted-foreground">Loading…</p>
              : nothing ? <p className="p-6 text-center text-sm text-muted-foreground">No payment reminders. Add one when a party promises a date.</p>
              : <>
                {g.overdue.length > 0 && <Group title={`Overdue (${g.overdue.length})`} tone="text-loss">{g.overdue.map(reminderItem)}</Group>}
                {g.dueToday.length > 0 && <Group title={`Due today (${g.dueToday.length})`} tone="text-warning">{g.dueToday.map(reminderItem)}</Group>}
                {alertRows.length > 0 && <Group title={`Automatic alerts (${alertRows.length})`}>{alertRows.map(alertItem)}</Group>}
                {g.upcoming.length > 0 && <Group title={`Upcoming (${g.upcoming.length})`}>{g.upcoming.map(reminderItem)}</Group>}
              </>}
          </div>
        </PopoverContent>
      </Popover>
      {adding && <ReminderDialog open={adding} onOpenChange={setAdding} onSaved={refresh} />}
      {pay && <PaymentDialog open onOpenChange={(o) => { if (!o) setPay(null); }} preset={pay.preset}
        onSaved={() => { if (pay.reminderId) void markDone(pay.reminderId, "Reminder closed"); else refresh(); }} />}
    </>
  );
}

export function ReminderDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const parties = useQuery(q.parties());
  const deals = useQuery(q.deals());
  const [direction, setDirection] = useState<"collect" | "pay">("collect");
  const [party, setParty] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState(false);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(addDays(today(), 1));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPicked([]); }, [party]);

  const p = (parties.data ?? []).find((x) => x.id === party);
  const balance = p ? outstandingLabel(n(p.balance)) : null;
  const partyDeals = (deals.data ?? []).filter((d) => party && (d.supplier_id === party || d.buyer_id === party) && d.status !== "draft" && d.status !== "cancelled");

  const total = party ? selectedDue(partyDeals, picked, party, direction) : 0;
  // Until the user types an amount, it follows what is due on the ticked deals.
  useEffect(() => { if (!typed) setAmount(total > 0.005 ? String(Math.round(total * 100) / 100) : ""); }, [total, typed]);
  const toggle = (id: string, on: boolean) => setPicked((x) => (on ? [...x.filter((y) => y !== id), id] : x.filter((y) => y !== id)));

  async function save() {
    if (!party) { toast.error("Choose a party"); return; }
    if (!date) { toast.error("Choose the date to be reminded"); return; }
    const amt = amount.trim() === "" ? null : Number(amount);
    if (amt !== null && !(amt > 0)) { toast.error("Enter an amount greater than zero, or leave it empty"); return; }
    setBusy(true);
    const { error } = await supabase.from("payment_reminders").insert({ direction, party_id: party, deal_id: picked[0] ?? null, deal_ids: picked, amount: amt, due_date: date, note: note.trim() || null });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`Reminder set for ${fmtDate(date)}`);
    onSaved(); onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>New payment reminder</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="rem-direction">Reminder for</Label>
            <Select value={direction} onValueChange={(v) => setDirection(v === "pay" ? "pay" : "collect")}>
              <SelectTrigger id="rem-direction"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="collect">Money to collect</SelectItem><SelectItem value="pay">Money to pay</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rem-party">Party</Label>
            <PartySelect id="rem-party" value={party} onChange={setParty} placeholder="Choose party" />
            {p && balance && <p className="text-xs text-muted-foreground">Overall balance: {balance.text === "Settled" ? "Settled" : `${inr(Math.abs(n(p.balance)))} ${balance.text.toLowerCase()}`}</p>}
          </div>
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-sm font-medium leading-none">Deals (optional, tick one or more)</legend>
            {!party ? <p className="text-xs text-muted-foreground">Choose a party to see its deals.</p>
              : partyDeals.length === 0 ? <p className="text-xs text-muted-foreground">This party has no deals yet. The reminder will not be linked to a deal.</p>
              : <ul className="max-h-44 divide-y overflow-y-auto rounded-md border">
                {partyDeals.map((d) => {
                  const id = d.id ?? "";
                  const due = dealDue(d, party, direction);
                  return (
                    <li key={id}>
                      <label className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-2 text-sm hover:bg-muted/50">
                        <Checkbox checked={picked.includes(id)} onCheckedChange={(v) => toggle(id, v === true)} aria-label={d.deal_no ?? "Deal"} />
                        <span className="min-w-0"><span className="block truncate font-medium">{d.deal_no}</span><span className="block text-xs text-muted-foreground">{fmtDate(d.deal_date)}</span></span>
                        <span className={`shrink-0 text-right text-xs tabular-nums ${due.amount <= 0.005 || !due.matches ? "text-muted-foreground" : due.label === "to receive" ? "text-success" : "text-loss"}`}>
                          {due.amount > 0.005 ? <><span className="block text-sm font-semibold">{inr(due.amount)}</span>{due.label}</> : "Settled"}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>}
            {party && partyDeals.length > 0 && <p className="text-xs text-muted-foreground">{picked.length === 0 ? "Not linked to a deal" : `${picked.length} ${picked.length === 1 ? "deal" : "deals"} ticked · ${inr(total)} ${direction === "collect" ? "to receive" : "to pay"}`}</p>}
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><Label htmlFor="rem-amount">Promised amount (₹)</Label>
              <Input id="rem-amount" type="number" min={0} step="0.01" placeholder="Optional" value={amount} onChange={(e) => { setTyped(true); setAmount(e.target.value); }} /></div>
            <div className="grid gap-1.5"><Label htmlFor="rem-date">Remind me on</Label>
              <Input id="rem-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="rem-note">Note</Label>
            <Input id="rem-note" placeholder="e.g. Promised RTGS after 2 PM" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save reminder"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
