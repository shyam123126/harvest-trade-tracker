import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FreightWeightDialog } from "@/components/crm/freight-weight-dialog";

const { update, eq } = vi.hoisted(() => { const eq = vi.fn(async () => ({ error: null })); return { eq, update: vi.fn(() => ({ eq })) }; });
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ update }) } }));
afterEach(() => { cleanup(); update.mockClear(); eq.mockClear(); });

const truck = { id: "t1", vehicle_no: "TS08EW8399", freight_qty_kg: null, freight_default_kg: 50000 };

it("starts with the seller's weighed quantity and saves the chargeable quantity typed for freight", async () => {
  render(<FreightWeightDialog truck={truck} onClose={vi.fn()} quantityUnit="quintal" onSaved={vi.fn()} />);
  const box = screen.getByRole("spinbutton");
  expect(box).toHaveValue(500);
  fireEvent.change(box, { target: { value: "480" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith({ freight_qty_kg: 48000 }));
  expect(eq).toHaveBeenCalledWith("id", "t1");
});

it("goes back to following the seller's weighed quantity when the box is cleared", async () => {
  render(<FreightWeightDialog truck={{ ...truck, freight_qty_kg: 48000 }} onClose={vi.fn()} quantityUnit="quintal" onSaved={vi.fn()} />);
  const box = screen.getByRole("spinbutton");
  expect(box).toHaveValue(480);
  fireEvent.change(box, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith({ freight_qty_kg: null }));
});
