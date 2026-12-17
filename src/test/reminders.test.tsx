import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { addDays, bellCount, dealDue, groupReminders, loadedStatus, reminderPreset, selectedDue } from "@/lib/reminders";
import { today } from "@/lib/format";

const { data, updates } = vi.hoisted(() => ({ data: {} as Record<string, unknown[]>, updates: [] as unknown[][] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  const b: Record<string, unknown> = {};
  for (const k of ["select", "order", "maybeSingle"]) b[k] = () => b;
  b["eq"] = (...a: unknown[]) => { if (updates.length) updates[updates.length - 1]?.push(...a); return b; };
  b["update"] = (v: unknown) => { updates.push([table, v]); return b; };
  b["insert"] = (v: unknown) => { data["__insert"]?.push(v); return b; };
  b["upsert"] = (v: unknown) => { data["__upsert"]?.push(v); return b; };
  b["then"] = (res: (v: unknown) => unknown) => res({ data: data[table] ?? [], error: null });
  return b;
} } }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a> }));
import { RemindersBell, ReminderDialog } from "@/components/crm/reminders-bell";
vi.mock("@/components/crm/party-select", () => ({ PartySelect: ({ onChange }: { onChange: (v: string) => void }) => <button onClick={() => onChange("b")}>pick party</button> }));
afterEach(() => { cleanup(); updates.length = 0; });

it("moves dates across month ends", () => {
  expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
});

it("counts only reminders due today or earlier, plus automatic alerts", () => {
  const rows = [{ due_date: "2026-12-10" }, { due_date: "2026-12-16" }, { due_date: "2026-12-20" }];
  expect(groupReminders(rows, "2026-12-16").upcoming).toHaveLength(1);
  expect(bellCount(rows, 2, "2026-12-16")).toBe(4);
  expect(bellCount([{ due_date: "2026-12-20" }], 0, "2026-12-16")).toBe(0);
});

it("starts the payment from the reminder and links the deal only when the amount fits its due", () => {
  const deal = { id: "d1", supplier_id: "s", buyer_id: "b", supplier_balance: 1000, buyer_balance: 500 };
  expect(reminderPreset({ direction: "collect", party_id: "b", deal_id: "d1", amount: 500 }, deal)).toEqual({ type: "buyer_receipt", partyId: "b", amount: 500, dealId: "d1" });
  expect(reminderPreset({ direction: "collect", party_id: "b", deal_id: "d1", amount: 800 }, deal).dealId).toBeUndefined();
  expect(reminderPreset({ direction: "pay", party_id: "s", deal_id: null, amount: null }).type).toBe("supplier_payment");
  expect(reminderPreset({ direction: "pay", party_id: "lorry", deal_id: "d1", amount: 50 }, deal).type).toBe("transporter_payment");
});

it("shows the count on the bell, lists reminders and alerts, and marks a reminder done", async () => {
  const now = today();
  data["payment_reminders"] = [
    { id: "r1", direction: "collect", party_id: "b", deal_id: null, amount: 500000, due_date: addDays(now, -1), note: "Promised RTGS", parties: { name: "Varun Teja" }, deals: null },
    { id: "r2", direction: "pay", party_id: "s", deal_id: null, amount: null, due_date: addDays(now, 4), note: null, parties: { name: "Jagan Traders" }, deals: null },
  ];
  data["payment_alerts"] = [{ kind: "freight", ref_id: "t1", deal_id: "d1", truck_id: "t1", deal_no: "DL/0001", vehicle_no: "TS08EW8399", party_id: "l", party_name: "Sai Lorry", amount: 24500, since_date: addDays(now, -9), days_pending: 9 }];
  render(<QueryClientProvider client={new QueryClient()}><RemindersBell /></QueryClientProvider>);
  const bell = await screen.findByRole("button", { name: "Payment reminders, 2 need attention" });
  fireEvent.click(bell);
  expect(await screen.findByText("Overdue (1)")).toBeInTheDocument();
  expect(screen.getByText("Upcoming (1)")).toBeInTheDocument();
  expect(screen.getByText("Sai Lorry")).toBeInTheDocument();
  expect(screen.getByText(/Freight unpaid · 9 days/)).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "Done" })[0]!);
  await waitFor(() => expect(updates[0]).toEqual(["payment_reminders", expect.objectContaining({ status: "done" }), "id", "r1"]));
});

it("moves a truck to in transit when the seller's quantity is entered, but never pulls a delivered truck back", () => {
  expect(loadedStatus("pending_loading")).toEqual({ status: "in_transit" });
  expect(loadedStatus("loaded")).toEqual({ status: "in_transit" });
  expect(loadedStatus("delivered")).toEqual({});
  expect(loadedStatus("cancelled")).toEqual({});
});

it("lists a deal still in transit without an amount and puts it off by the days chosen in Settings", async () => {
  const now = today();
  data["payment_reminders"] = [];
  data["reminder_settings"] = { transit_days: 1 } as unknown as unknown[];
  data["payment_alerts"] = [{ kind: "transit", ref_id: "d1", deal_id: "d1", truck_id: null, deal_no: "DL/0002", vehicle_no: "AP09ZZ1111", party_id: "b", party_name: "Varun Teja", amount: null, since_date: addDays(now, -2), days_pending: 2 }];
  const upserts: unknown[] = [];
  data["__upsert"] = upserts;
  render(<QueryClientProvider client={new QueryClient()}><RemindersBell /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Payment reminders, 1 need attention" }));
  expect(await screen.findByText(/Still in transit · 2 days/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Remind again in 1 day" }));
  await waitFor(() => expect(upserts[0]).toEqual({ kind: "transit", ref_id: "d1", snooze_until: addDays(now, 1) }));
});

it("shows what is due on each deal, lets several be ticked and saves them all on the reminder", async () => {
  const deals = [
    { id: "d1", deal_no: "DL/0001", deal_date: "2026-12-01", status: "confirmed", supplier_id: "s", buyer_id: "b", supplier_balance: 900, buyer_balance: 500 },
    { id: "d2", deal_no: "DL/0002", deal_date: "2026-12-05", status: "confirmed", supplier_id: "s", buyer_id: "b", supplier_balance: 0, buyer_balance: 300 },
    { id: "d3", deal_no: "DL/0003", deal_date: "2026-12-06", status: "confirmed", supplier_id: "b", buyer_id: "x", supplier_balance: 700, buyer_balance: 0 },
  ];
  expect(dealDue(deals[0]!, "b", "collect")).toEqual({ amount: 500, label: "to receive", matches: true });
  expect(dealDue(deals[2]!, "b", "collect")).toEqual({ amount: 700, label: "to pay", matches: false });
  expect(selectedDue(deals, ["d1", "d2", "d3"], "b", "collect")).toBe(800);
  expect(reminderPreset({ direction: "collect", party_id: "b", deal_id: "d1", amount: 650 }, [deals[0]!, deals[1]!]))
    .toEqual({ type: "buyer_receipt", partyId: "b", amount: 650, split: [{ dealId: "d1", amount: 500 }, { dealId: "d2", amount: 150 }] });
  expect(reminderPreset({ direction: "collect", party_id: "b", deal_id: "d1", amount: 900 }, [deals[0]!, deals[1]!])).toEqual({ type: "buyer_receipt", partyId: "b", amount: 900 });

  data["deal_summary"] = deals; data["parties"] = [{ id: "b", name: "Varun Teja", balance: 800 }];
  const inserts: unknown[] = []; data["__insert"] = inserts;
  render(<QueryClientProvider client={new QueryClient()}><ReminderDialog open onOpenChange={() => {}} onSaved={() => {}} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "pick party" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "DL/0001" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "DL/0002" }));
  expect(screen.getByText(/2 deals ticked · ₹800\.00 to receive/)).toBeInTheDocument();
  expect(screen.getByLabelText("Promised amount (₹)")).toHaveValue(800);
  fireEvent.click(screen.getByRole("button", { name: "Save reminder" }));
  await waitFor(() => expect(inserts[0]).toEqual(expect.objectContaining({ deal_id: "d1", deal_ids: ["d1", "d2"], amount: 800, direction: "collect", party_id: "b" })));
});
