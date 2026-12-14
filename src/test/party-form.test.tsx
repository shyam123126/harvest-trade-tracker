import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PartyFormDialog } from "@/components/crm/party-form";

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
