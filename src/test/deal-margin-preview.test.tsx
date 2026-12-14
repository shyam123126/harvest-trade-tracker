import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DealForm } from "@/components/crm/deal-form";

vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: [] }), queryOptions: (o: unknown) => o, useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));
vi.mock("@/components/crm/party-select", () => ({ PartySelect: () => <span>Party</span> }));
afterEach(cleanup);

const base = { id: "d1", deal_date: "2026-12-01", commodity_id: "c1", supplier_id: "s", buyer_id: "b", status: "confirmed", p_gst_pct: 0, s_gst_pct: 0 };

it("previews margin as (selling - purchase) x expected quantity in the deal unit", () => {
  // 100 quintal = 10,000 kg; ₹2,000/qtl buy, ₹2,150/qtl sell → ₹15,000
  const deal = { ...base, quantity_unit: "quintal", expected_qty_kg: 10000, purchase_rate: 2000, purchase_rate_unit: "quintal", selling_rate: 2150, selling_rate_unit: "quintal" };
  render(<DealForm deal={deal as never} onSaved={vi.fn()} />);
  expect(screen.getByTestId("margin-preview")).toHaveTextContent("15,000");
});

it("shows a negative margin when selling below purchase for a per-piece unit", () => {
  const deal = { ...base, quantity_unit: "bags", expected_quantity: 50, purchase_rate: 300, purchase_rate_unit: "quintal", selling_rate: 280, selling_rate_unit: "quintal" };
  render(<DealForm deal={deal as never} onSaved={vi.fn()} />);
  expect(screen.getByTestId("margin-preview")).toHaveTextContent("-₹1,000");
});

it("keeps typing focus in the purchase rate box across keystrokes", async () => {
  const { fireEvent } = await import("@testing-library/react");
  const deal = { ...base, quantity_unit: "quintal", expected_qty_kg: 10000, purchase_rate: 0, purchase_rate_unit: "quintal", selling_rate: 0, selling_rate_unit: "quintal" };
  render(<DealForm deal={deal as never} onSaved={vi.fn()} />);
  const box = screen.getByLabelText("Purchase rate *");
  box.focus();
  fireEvent.change(box, { target: { value: "2" } });
  expect(screen.getByLabelText("Purchase rate *")).toBe(box);
  expect(document.activeElement).toBe(box);
});
