import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PartyFormDialog, pickFields } from "@/components/crm/party-form";

const { from, insert, single } = vi.hoisted(() => {
  const single = vi.fn().mockResolvedValue({ data: { id: "new-party" }, error: null });
  const insert = vi.fn(() => ({ select: () => ({ single }) }));
  return { single, insert, from: vi.fn(() => ({ insert })) };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("saves a party without requiring a supplier, buyer or transporter category", async () => {
  const onSaved = vi.fn();
  render(<PartyFormDialog open onOpenChange={vi.fn()} onSaved={onSaved} />);
  fireEvent.change(screen.getByLabelText("Party name *"), { target: { value: "Trading partner" } });
  fireEvent.click(screen.getByRole("button", { name: "Save party" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith("new-party"));
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ name: "Trading partner" }));
  expect(from).toHaveBeenCalledTimes(1);
  expect(from).toHaveBeenCalledWith("parties");
});

it("edits a loaded party without sending back its linked records", () => {
  const loaded = { id: "p1", name: "Sample party", city: "Namakkal", opening_balance: 45000, opening_balance_type: "dr", active: true,
    created_at: "x", updated_at: "x", created_by: null, is_sample: true, party_roles: [{ role: "buyer" }] };
  const fields = pickFields(loaded as never);
  expect(fields).toMatchObject({ name: "Sample party", city: "Namakkal", opening_balance: 45000 });
  expect(Object.keys(fields)).not.toContain("party_roles");
  expect(Object.keys(fields)).not.toContain("id");
});
