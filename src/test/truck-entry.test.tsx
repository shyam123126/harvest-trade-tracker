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
