import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DealForm } from "@/components/crm/deal-form";

const { insert, update, single, errorToast } = vi.hoisted(() => {
  const single = vi.fn().mockResolvedValue({ data: { id: "draft-id" }, error: null });
  return { single, insert: vi.fn(() => ({ select: () => ({ single }) })), update: vi.fn(() => ({ eq: () => ({ select: () => ({ single }) }) })), errorToast: vi.fn() };
});
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: [] }), queryOptions: (o: unknown) => o }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ insert, update }) } }));
vi.mock("@/components/crm/party-select", () => ({ PartySelect: () => <span>Party</span> }));
vi.mock("sonner", () => ({ toast: { error: errorToast, success: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("saves only entered details as a draft without mandatory trading details", async () => {
  const saved = vi.fn();
  render(<DealForm onSaved={saved} />);
  fireEvent.change(screen.getByLabelText("Remarks"), { target: { value: "Waiting for buyer quote" } });
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith("draft-id"));
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ status: "draft", remarks: "Waiting for buyer quote", commodity_id: null, supplier_id: null, buyer_id: null }));
});
it("resumes and updates the same draft instead of creating another deal", async () => {
  render(<DealForm deal={{ id: "draft-id", status: "draft", remarks: "Waiting for buyer quote", purchase_rate: 0, selling_rate: 0 } as never} onSaved={vi.fn()} />);
  expect(screen.getByLabelText("Remarks")).toHaveValue("Waiting for buyer quote");
  fireEvent.change(screen.getByLabelText("Remarks"), { target: { value: "Buyer quote received" } });
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "draft", remarks: "Buyer quote received" })));
  expect(insert).not.toHaveBeenCalled();
});
it("requires trading details before confirming an incomplete draft", () => {
  render(<DealForm deal={{ id: "draft-id", status: "draft", purchase_rate: 0, selling_rate: 0 } as never} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Confirm deal" }));
  expect(errorToast).toHaveBeenCalledWith("Choose a commodity");
  expect(update).not.toHaveBeenCalled();
});
