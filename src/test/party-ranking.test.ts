import { expect, it } from "vitest";
import { rankParties } from "@/lib/party-ranking";

const parties = [{ id: "a", name: "Anand", active: true }, { id: "b", name: "Bala", active: true }, { id: "c", name: "Chetan", active: true }, { id: "x", name: "Old", active: false }];
const deals = [
  { supplier_id: "b", buyer_id: "a", status: "confirmed" }, { supplier_id: "b", buyer_id: "c", status: "delivered" },
  { supplier_id: "a", buyer_id: "b", status: "draft" },
  { supplier_id: "c", buyer_id: "a", status: "confirmed" }, { supplier_id: "c", buyer_id: "a", status: "cancelled" },
];

it("lists every active party as supplier, top sellers first", () => {
  expect(rankParties(parties, "supplier", deals, []).map((r) => r.party.id)).toEqual(["b", "c", "a"]);
});
it("lists every active party as buyer, top buyers first, ignoring cancelled deals", () => {
  expect(rankParties(parties, "buyer", deals, []).map((r) => [r.party.id, r.count])).toEqual([["a", 2], ["c", 1], ["b", 0]]);
});
