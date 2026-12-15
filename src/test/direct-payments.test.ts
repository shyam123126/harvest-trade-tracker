import { describe, expect, it } from "vitest";
import { directLines } from "@/lib/direct-payments";
import type { SettlementSummary } from "@/lib/db";

const row = (o: Partial<SettlementSummary>) => ({ id: "s1", status: "posted", amount: 50, from_truck_id: null, to_truck_id: null, ...o }) as SettlementSummary;

describe("direct payments shown on a deal", () => {
  // Buyer of deal A pays the seller of deal B directly.
  const cross = row({ from_party_id: "buyerA", from_party_name: "Buyer A", from_deal_id: "A", from_deal_no: "D-A", to_party_id: "sellerB", to_party_name: "Seller B", to_deal_id: "B", to_deal_no: "D-B" });

  it("counts on deal A as received from its buyer, naming deal B's seller", () => {
    expect(directLines([cross], "A", "sellerA", "buyerA", "buyer")).toEqual([{ id: "s1", amount: 50, partyName: "Seller B", dealId: "B", dealNo: "D-B" }]);
  });
  it("counts on deal B as paid to its seller, naming deal A's buyer", () => {
    expect(directLines([cross], "B", "sellerB", "buyerB", "supplier")).toEqual([{ id: "s1", amount: 50, partyName: "Buyer A", dealId: "A", dealNo: "D-A" }]);
  });
  it("does not count on the other side of either deal, or when cancelled", () => {
    expect(directLines([cross], "A", "sellerA", "buyerA", "supplier")).toEqual([]);
    expect(directLines([cross], "B", "sellerB", "buyerB", "buyer")).toEqual([]);
    expect(directLines([{ ...cross, status: "cancelled" }], "A", "sellerA", "buyerA", "buyer")).toEqual([]);
  });
  it("leaves out the deal link when both sides are the same deal", () => {
    const same = row({ from_party_id: "buyerA", from_deal_id: "A", to_party_id: "sellerA", to_party_name: "Seller A", to_deal_id: "A", to_deal_no: "D-A" });
    expect(directLines([same], "A", "sellerA", "buyerA", "buyer")[0]).toMatchObject({ partyName: "Seller A", dealId: null });
  });
});
