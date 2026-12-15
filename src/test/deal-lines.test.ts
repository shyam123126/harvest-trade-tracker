import { expect, it } from "vitest";
import { productRows } from "@/lib/deal-lines";

const deal = { id: "d1", commodity_id: "c-maize", transport_exp: 0, transport_exp_other: 0, commodity_name: "Maize + Paddy", quantity_unit: "quintal", loaded_quantity: 100, delivered_quantity: 99,
  purchase_amount: 350000, purchase_tax: 7500, sales_amount: 400000, sales_tax: 0, net_profit: 40000 };
const lines = [
  { deal_id: "d1", item_id: null, commodity_id: "c-maize", commodity_name: "Maize", quantity_unit: "quintal", loaded_quantity: 100, delivered_quantity: 99, purchase_amount: 200000, purchase_tax: 0, sales_amount: 240000, sales_tax: 0 },
  { deal_id: "d1", item_id: "i1", commodity_id: "c-paddy", commodity_name: "Paddy", quantity_unit: "bag", loaded_quantity: 50, delivered_quantity: 49, purchase_amount: 150000, purchase_tax: 7500, sales_amount: 160000, sales_tax: 0 },
];

it("gives every commodity of a mixed deal its own quantities, purchase and sales", () => {
  const rows = productRows([deal], lines);
  expect(rows.map((r) => [r.commodity, r.unit, r.loaded, r.delivered, r.purchase, r.sales])).toEqual([
    ["Maize", "quintal", 100, 99, 200000, 240000], ["Paddy", "bag", 50, 49, 150000, 160000]]);
});
it("splits what is left after freight and expenses (adjustments) by sales value so product profits add up to the deal's net profit", () => {
  // Trade margin 50,000 − net profit 40,000 = 10,000 of adjustments: 60% to Maize, 40% to Paddy
  const [maize, paddy] = productRows([deal], lines);
  expect(maize?.costs).toBeCloseTo(6000); expect(paddy?.costs).toBeCloseTo(4000);
  expect(maize?.profit).toBeCloseTo(34000); expect(paddy?.profit).toBeCloseTo(6000);
  expect((maize?.profit ?? 0) + (paddy?.profit ?? 0)).toBeCloseTo(40000);
});
it("counts a deal once per unit and once per commodity in grouped reports", () => {
  const twoGrades = lines.map((l) => ({ ...l, commodity_name: "Maize", quantity_unit: "quintal" }));
  expect(productRows([deal], twoGrades).map((r) => [r.firstOfUnit, r.firstOfCommodity])).toEqual([[true, true], [false, false]]);
  expect(productRows([deal], lines).map((r) => r.firstOfUnit)).toEqual([true, true]);
});
it("keeps a deal with no line data as one row with the deal's own figures", () => {
  const [row, ...rest] = productRows([deal], []);
  expect(rest).toHaveLength(0);
  expect([row?.commodity, row?.delivered, row?.profit]).toEqual(["Maize + Paddy", 99, 40000]);
});

// Maize 100 quintal (10,000 kg) and Paddy 5,000 kg delivered; sales 240,000 and 160,000.
const weighed = lines.map((l) => (l.item_id ? { ...l, quantity_unit: "kg", loaded_quantity: 5000, delivered_quantity: 5000 } : { ...l, delivered_quantity: 100 }));
const costly = { ...deal, transport_exp: 6500, transport_exp_other: 500, net_profit: 50000 - 6000 - 500 - 3000 - 1200 };
const exp = (taxable: number, share_commodity_ids: string[] | null, split_basis: string, paid_by = "us") => ({ deal_id: "d1", paid_by, taxable, share_commodity_ids, split_basis });

it("shares freight between the commodities by weight", () => {
  const [maize, paddy] = productRows([{ ...costly, transport_exp: 6000, transport_exp_other: 0, net_profit: 44000 }], weighed);
  expect(maize?.costs).toBeCloseTo(4000); expect(paddy?.costs).toBeCloseTo(2000);
});
it("charges each expense to the commodities chosen on it, split by value or by quantity as chosen", () => {
  const rows = productRows([costly], weighed, [
    exp(3000, ["c-paddy"], "value"),      // Paddy only
    exp(1200, null, "quantity"),          // all, 10,000 kg : 5,000 kg -> 800 / 400
    exp(500, null, "value"),              // all, 240,000 : 160,000 -> 300 / 200
    exp(9999, null, "value", "supplier"), // borne by the seller: not our cost
  ]);
  const [maize, paddy] = rows;
  expect(maize?.costs).toBeCloseTo(4000 + 800 + 300); expect(paddy?.costs).toBeCloseTo(2000 + 3000 + 400 + 200);
  expect((maize?.profit ?? 0) + (paddy?.profit ?? 0)).toBeCloseTo(costly.net_profit);
});
