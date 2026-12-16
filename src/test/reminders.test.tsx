import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { addDays, bellCount, groupReminders, reminderPreset } from "@/lib/reminders";
import { today } from "@/lib/format";

const { data, updates } = vi.hoisted(() => ({ data: {} as Record<string, unknown[]>, updates: [] as unknown[][] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  const b: Record<string, unknown> = {};
  for (const k of ["select", "order", "maybeSingle"]) b[k] = () => b;
  b["eq"] = (...a: unknown[]) => { if (updates.length) updates[updates.length - 1]?.push(...a); return b; };
  b["update"] = (v: unknown) => { updates.push([table, v]); return b; };
  b["then"] = (res: (v: unknown) => unknown) => res({ data: data[table] ?? [], error: null });
  return b;
} } }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a> }));
import { RemindersBell } from "@/components/crm/reminders-bell";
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
