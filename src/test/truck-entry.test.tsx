import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TruckDialog } from "@/components/crm/truck-form";
import { today } from "@/lib/format";

const { insert } = vi.hoisted(() => ({ insert: vi.fn(async () => ({ error: null })) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ insert }) } }));
vi.mock("@/components/crm/party-select", () => ({ PartySelect: () => <span>Transporter selection</span> }));
vi.mock("@/components/crm/expense-form", () => ({ settleHint: () => "" }));
afterEach(() => { cleanup(); insert.mockClear(); });

it("defaults new truck loading date to today and saves that date with pending loading status", async () => {
  render(<TruckDialog open onOpenChange={vi.fn()} dealId="deal-test" onSaved={vi.fn()} />);
  expect(screen.getByLabelText("Loading date")).toHaveValue(today());
  fireEvent.change(screen.getByLabelText("Vehicle registration no. *"), { target: { value: "ka01ab1234" } });
  fireEvent.click(screen.getByRole("button", { name: "Save truck" }));
  await waitFor(() => expect(insert).toHaveBeenCalledWith(expect.objectContaining({ loading_date: today(), vehicle_no: "KA01AB1234", status: "pending_loading" })));
});

it("keeps only truck details, with no freight boxes, when the seller arranges transport", async () => {
  render(<TruckDialog open onOpenChange={vi.fn()} dealId="deal-test" onSaved={vi.fn()} truck={{ deal_id: "deal-test", vehicle_no: "KA02CD5678", transport_by: "supplier" }} />);
  expect(screen.queryByLabelText(/Agreed freight price/)).toBeNull();
  expect(screen.queryByText("Cost borne by")).toBeNull();
  expect(screen.queryByText("Transport company")).toBeNull();
  expect(screen.getByText(/no freight is recorded/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save truck" }));
  await waitFor(() => expect(insert).toHaveBeenCalledWith(expect.objectContaining({ vehicle_no: "KA02CD5678", transport_by: "supplier" })));
});

it("asks who bears the freight once, without a separate paid-by box", () => {
  render(<TruckDialog open onOpenChange={vi.fn()} dealId="deal-test" onSaved={vi.fn()} />);
  expect(screen.getByText("Cost borne by")).toBeInTheDocument();
  expect(screen.queryByText("Paid by")).toBeNull();
  expect(screen.queryByText("Payment responsibility")).toBeNull();
});

it("asks for the chargeable weight for freight only after the truck is saved", () => {
  render(<TruckDialog open onOpenChange={vi.fn()} dealId="deal-test" onSaved={vi.fn()} />);
  expect(screen.getByLabelText(/Agreed freight price/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/Chargeable weight for freight/)).toBeNull();
});

it("charges freight on the seller's weighed quantity by default and on the weight typed for freight when changed", async () => {
  const eq = vi.fn(async () => ({ error: null })); const update = vi.fn(() => ({ eq }));
  const client = await import("@/integrations/supabase/client");
  (client.supabase as unknown as { from: () => unknown }).from = () => ({ insert, update });
  const truck = { id: "t1", deal_id: "deal-test", vehicle_no: "KA03EF0001", transport_by: "us", paid_by: "us", payer: "us", supplier_net_kg: 49000, freight_rate: 50, freight_rate_unit: "quintal" as const, freight_qty_kg: null };
  render(<TruckDialog open onOpenChange={vi.fn()} dealId="deal-test" onSaved={vi.fn()} truck={truck} defaultFreightKg={50000} />);
  const box = screen.getByLabelText(/Chargeable weight for freight/);
  expect(box).toHaveValue(500);
  expect(screen.getByText(/Freight for this truck: ₹25,000/)).toBeInTheDocument();
  fireEvent.change(box, { target: { value: "480" } });
  expect(screen.getByText(/Freight for this truck: ₹24,000/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save truck" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ freight_qty_kg: 48000 })));
  expect(eq).toHaveBeenCalledWith("id", "t1");
});
