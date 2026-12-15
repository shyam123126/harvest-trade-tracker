import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WeightDialog } from "@/components/crm/weight-dialog";

const { calls } = vi.hoisted(() => ({ calls: [] as { table: string; op: string; arg: unknown }[] }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const c: Record<string, unknown> = {};
    for (const op of ["select", "eq", "is", "order", "delete", "insert", "update", "upsert"]) c[op] = (arg: unknown) => { if (["delete", "insert", "update", "upsert"].includes(op)) calls.push({ table, op, arg }); return c; };
    c["then"] = (ok: (v: { data: never[]; error: null }) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    return c;
  };
  return { supabase: { from: (t: string) => chain(t) } };
});
afterEach(() => { cleanup(); calls.length = 0; });

it("saves the chargeable weight after deductions, and the deductions by name", async () => {
  const truck = { id: "t1", vehicle_no: "TS09", supplier_net_kg: null, buyer_net_kg: null, loading_date: null, delivery_date: null };
  render(<WeightDialog open onOpenChange={vi.fn()} mode="loading" truck={truck} quantityUnit="quintal" onSaved={vi.fn()} />);
  fireEvent.change(screen.getByLabelText(/Weight at loading/), { target: { value: "500" } });
  fireEvent.click(screen.getByRole("button", { name: "Add deduction" }));
  fireEvent.change(screen.getByLabelText("Deduction 1 name"), { target: { value: "Moisture" } });
  fireEvent.change(screen.getByLabelText("Deduction 1 weight"), { target: { value: "10" } });
  expect(screen.getByTestId("chargeable")).toHaveTextContent("490");
  fireEvent.click(screen.getByRole("button", { name: "Save weight" }));
  await waitFor(() => expect(calls.find((c) => c.table === "deal_trucks" && c.op === "update")?.arg).toMatchObject({ supplier_net_kg: 49000 }));
  expect(calls.find((c) => c.table === "truck_deductions" && c.op === "insert")?.arg).toEqual([{ truck_id: "t1", deal_item_id: null, side: "supplier", name: "Moisture", quantity: 1000 }]);
});
