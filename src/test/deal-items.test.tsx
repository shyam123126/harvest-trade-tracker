import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DealForm } from "@/components/crm/deal-form";
import { emptyItem, itemMargin, itemsProblem, quantityByUnit, unitRate } from "@/lib/deal-items";

const { insert, rpc, errorToast } = vi.hoisted(() => {
  const single = vi.fn().mockResolvedValue({ data: { id: "new-deal" }, error: null });
  return { insert: vi.fn(() => ({ select: () => ({ single }) })), rpc: vi.fn().mockResolvedValue({ error: null }), errorToast: vi.fn() };
});
const saved = [{ id: "i1", commodity_id: "c2", quantity_unit: "bag", expected_quantity: 40, purchase_rate: 500, purchase_rate_unit: "bag", selling_rate: 560, selling_rate_unit: "bag",
  p_gst_pct: 5, p_tax_inclusive: false, p_hsn: "1006", s_gst_pct: 5, s_tax_inclusive: false, s_hsn: "1006" }];
vi.mock("@tanstack/react-query", () => ({
  useQuery: (o: { queryKey?: unknown[] }) => ({ data: o.queryKey?.[0] === "deal-items" && o.queryKey[1] === "d1" ? saved : [] }), queryOptions: (o: unknown) => o }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ insert, update: () => ({ eq: () => ({ select: () => ({ single: async () => ({ data: { id: "d1" }, error: null }) }) }) }) }), rpc } }));
vi.mock("@/components/crm/party-select", () => ({ PartySelect: () => <span>Party</span> }));
vi.mock("sonner", () => ({ toast: { error: errorToast, success: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("prices a weight commodity per its own unit whatever unit the rate is quoted in", () => {
  expect(unitRate(30, "kg", "quintal")).toBe(3000); // ₹30/kg = ₹3,000 per quintal
  expect(unitRate(25000, "mt", "quintal")).toBe(2500);
  expect(unitRate(500, "bag", "bag")).toBe(500);
});
it("estimates each commodity's margin on its own expected quantity and rates", () => {
  // 50 quintal bought at ₹30/kg (₹3,000/qtl) and sold at ₹3,200/qtl → ₹10,000
  expect(itemMargin({ ...emptyItem(), quantity_unit: "quintal", expected_quantity: 50, purchase_rate: 30, purchase_rate_unit: "kg", selling_rate: 3200, selling_rate_unit: "quintal" })).toBe(10000);
});
it("needs a commodity and both rates on every extra line before confirming", () => {
  expect(itemsProblem([emptyItem()])).toBe("Choose commodity 2 or remove that line");
  expect(itemsProblem([{ ...emptyItem(), commodity_id: "c2", purchase_rate: 10 }])).toBe("Enter purchase and selling rates for commodity 2");
  expect(itemsProblem([{ ...emptyItem(), commodity_id: "c2", purchase_rate: 10, selling_rate: 12 }])).toBeNull();
});
it("totals quantities per measuring unit and never adds unlike units", () => {
  expect(quantityByUnit([{ quantity_unit: "quintal", value: 100 }, { quantity_unit: "bag", value: 40 }, { quantity_unit: "quintal", value: 50 }])).toBe("150 Qtl · 40 bags");
});
it("adds the extra commodities' margin to the deal's estimate and saves them with the deal", async () => {
  const deal = { id: "d1", deal_date: "2026-12-01", commodity_id: "c1", supplier_id: "s", buyer_id: "b", status: "confirmed", quantity_unit: "quintal", expected_qty_kg: 10000,
    purchase_rate: 2000, purchase_rate_unit: "quintal", selling_rate: 2150, selling_rate_unit: "quintal", p_gst_pct: 0, s_gst_pct: 0 };
  const done = vi.fn();
  render(<DealForm deal={deal as never} onSaved={done} />);
  // ₹15,000 on the first commodity + 40 bags × ₹60 = ₹2,400
  expect(screen.getByTestId("margin-preview")).toHaveTextContent("17,400");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(done).toHaveBeenCalledWith("d1"));
  expect(rpc).toHaveBeenCalledWith("set_deal_items", { _deal: "d1", _items: [expect.objectContaining({ id: "i1", commodity_id: "c2", purchase_rate: 500, selling_rate: 560, p_gst_pct: 5, s_hsn: "1006" })] });
});
it("refuses to create a deal while an added commodity line is incomplete", () => {
  render(<DealForm onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add commodity" }));
  expect(screen.getByLabelText("Commodity 2")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Create deal" }));
  expect(insert).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
