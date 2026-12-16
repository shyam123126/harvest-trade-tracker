import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaymentDialog } from "@/components/crm/payment-form";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ error: null })) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/components/crm/party-select", () => ({ PartySelect: ({ value, onChange, placeholder }: { value: string | null; onChange: (v: string) => void; placeholder?: string }) =>
  <select aria-label={placeholder ?? "Party"} value={value ?? ""} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option><option value="X">Buyer X</option><option value="Y">Seller Y</option><option value="T">Transporter T</option></select>,
}));
// Native selects make these handler tests independent of popup positioning; live popup behaviour is not claimed.
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange }: { children: React.ReactNode; value: string; onValueChange: (v: string) => void }) => <select value={value} onChange={(e) => onValueChange(e.target.value)}>{children}</select>,
  SelectTrigger: () => null, SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => <option value={value}>{children}</option>,
}));

afterEach(() => { cleanup(); rpc.mockClear(); });

function mount(type: "supplier_payment" | "transporter_payment" | "buyer_receipt", partyId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["parties"], [{ id: "X", name: "Buyer X" }, { id: "Y", name: "Seller Y" }]);
  client.setQueryData(["accounts"], [{ id: "cash", name: "Cash in Hand", kind: "cash", active: true }]);
  client.setQueryData(["deals"], [
    { id: "dealY", deal_no: "DL-Y", deal_date: "2026-12-02", supplier_id: "Y", buyer_id: "Z", supplier_balance: 50, buyer_balance: 80, status: "delivered" },
    { id: "dealX1", deal_no: "DL-X1", deal_date: "2026-12-01", supplier_id: "Z", buyer_id: "X", supplier_balance: 20, buyer_balance: 40, status: "delivered" },
    { id: "dealX2", deal_no: "DL-X2", deal_date: "2026-12-02", supplier_id: "Z", buyer_id: "X", supplier_balance: 20, buyer_balance: 60, status: "delivered" },
  ]);
  client.setQueryData(["trucks", "all"], [{ id: "truckT", deal_id: "dealY", transporter_id: "T", vehicle_no: "KA01", status: "delivered", payer: "us", freight_amount: 50, freight_paid: 0 }]);
  const close = vi.fn();
  render(<QueryClientProvider client={client}><PaymentDialog open onOpenChange={close} preset={{ type, partyId, amount: 50 }} /></QueryClientProvider>);
  fireEvent.change(screen.getByDisplayValue("Cash"), { target: { value: "party" } });
  return close;
}

describe("payment window other-party allocations", () => {
  it("pays Y ₹50 through two of X's deals with one atomic save and no cash payment", async () => {
    const close = mount("supplier_payment", "Y");
    fireEvent.change(screen.getByLabelText("Who paid on our behalf"), { target: { value: "X" } });
    const own = screen.getByRole("region", { name: "This party's deals / trucks" });
    const other = screen.getByRole("region", { name: "Other party's deals / trucks" });
    fireEvent.click(within(own).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.click(within(other).getByRole("button", { name: "Auto-fill oldest first" }));
    // Reading compact deal context must not reset either side's allocation amounts.
    fireEvent.click(within(own).getByRole("button", { name: "Details for DL-Y" }));
    fireEvent.click(within(other).getByRole("button", { name: "Details for DL-X1 · Buyer receivable" }));
    fireEvent.click(screen.getByRole("button", { name: "Review" })); fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledOnce());
    expect(rpc).toHaveBeenCalledWith("create_settlement_batch", expect.objectContaining({
      _s: expect.objectContaining({ from_party_id: "X", to_party_id: "Y", amount: 50 }),
      _from_allocations: [{ deal_id: "dealX1", truck_id: null, amount: 40 }, { deal_id: "dealX2", truck_id: null, amount: 10 }],
      _to_allocations: [{ deal_id: "dealY", truck_id: null, amount: 50 }],
    }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  });
  it("includes the truck when paying a transporter through X", async () => {
    mount("transporter_payment", "T");
    fireEvent.change(screen.getByLabelText("Who paid on our behalf"), { target: { value: "X" } });
    fireEvent.click(within(screen.getByRole("region", { name: "This party's deals / trucks" })).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.click(within(screen.getByRole("region", { name: "Other party's deals / trucks" })).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.click(screen.getByRole("button", { name: "Review" })); fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_settlement_batch", expect.objectContaining({ _to_allocations: [{ deal_id: "dealY", truck_id: "truckT", amount: 50 }] })));
  });
  it("shows transporter trucks on the other side when X pays the transporter directly", async () => {
    mount("buyer_receipt", "X");
    fireEvent.change(screen.getByLabelText("Who received the money"), { target: { value: "T" } });
    fireEvent.click(within(screen.getByRole("region", { name: "This party's deals / trucks" })).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.click(within(screen.getByRole("region", { name: "Other party's deals / trucks" })).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.click(screen.getByRole("button", { name: "Review" })); fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_settlement_batch", expect.objectContaining({ _s: expect.objectContaining({ from_party_id: "X", to_party_id: "T" }), _to_allocations: [{ deal_id: "dealY", truck_id: "truckT", amount: 50 }] })));
  });
  it("does not save transporter money without truck allocations", async () => {
    mount("transporter_payment", "T");
    fireEvent.change(screen.getByLabelText("Who paid on our behalf"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: "Review" })); fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    expect(rpc).not.toHaveBeenCalled();
  });
  it("shows the other party, amount and deal allocations for review before anything is saved", () => {
    mount("supplier_payment", "Y");
    fireEvent.change(screen.getByLabelText("Who paid on our behalf"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    const summary = screen.getByRole("region", { name: "Payment summary" });
    expect(summary).toHaveTextContent("Seller Y");
    expect(summary).toHaveTextContent("Paid byBuyer X");
    expect(summary).toHaveTextContent("₹50");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("asks before saving a direct payment where the buyer's deals cover only part: the rest is extra credit", async () => {
    mount("supplier_payment", "Y");
    fireEvent.change(screen.getByLabelText("Who paid on our behalf"), { target: { value: "X" } });
    fireEvent.click(within(screen.getByRole("region", { name: "This party's deals / trucks" })).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.change(within(screen.getByRole("region", { name: "Other party's deals / trucks" })).getAllByRole("spinbutton")[0]!, { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    const box = screen.getByRole("group", { name: "Extra credit" });
    expect(box).toHaveTextContent("₹20");
    expect(box).toHaveTextContent("extra credit we are taking from Buyer X");
    expect(box).not.toHaveTextContent("Seller Y");
    expect(screen.getByRole("button", { name: "Confirm and save" })).toBeDisabled();
    fireEvent.click(within(box).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_settlement_batch", expect.objectContaining({
      _from_allocations: [{ deal_id: "dealX1", truck_id: null, amount: 30 }, { deal_id: null, truck_id: null, amount: 20 }],
    })));
  });
  it("shows no extra credit box when both sides are fully linked to deals", () => {
    mount("supplier_payment", "Y");
    fireEvent.change(screen.getByLabelText("Who paid on our behalf"), { target: { value: "X" } });
    fireEvent.click(within(screen.getByRole("region", { name: "This party's deals / trucks" })).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.click(within(screen.getByRole("region", { name: "Other party's deals / trucks" })).getByRole("button", { name: "Auto-fill oldest first" }));
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.queryByRole("group", { name: "Extra credit" })).toBeNull();
  });
});
