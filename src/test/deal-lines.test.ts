import { expect, it } from "vitest";
import { productRows } from "@/lib/deal-lines";

const deal = { id: "d1", commodity_name: "Maize + Paddy", quantity_unit: "quintal", loaded_quantity: 100, delivered_quantity: 99,
  purchase_amount: 350000, purchase_tax: 7500, sales_amount: 400000, sales_tax: 0, net_profit: 40000 };
const lines = [
  { deal_id: "d1", item_id: null, commodity_name: "Maize", quantity_unit: "quintal", loaded_quantity: 100, delivered_quantity: 99, purchase_amount: 200000, purchase_tax: 0, sales_amount: 240000, sales_tax: 0 },
  { deal_id: "d1", item_id: "i1", commodity_name: "Paddy", quantity_unit: "bag", loaded_quantity: 50, delivered_quantity: 49, purchase_amount: 150000, purchase_tax: 7500, sales_amount: 160000, sales_tax: 0 },
];

it("gives every commodity of a mixed deal its own quantities, purchase and sales", () => {
  const rows = productRows([deal], lines);
  expect(rows.map((r) => [r.commodity, r.unit, r.loaded, r.delivered, r.purchase, r.sales])).toEqual([
    ["Maize", "quintal", 100, 99, 200000, 240000], ["Paddy", "bag", 50, 49, 150000, 160000]]);
});
it("splits the deal's shared costs by sales value so product profits add up to the deal's net profit", () => {
  // Trade margin 50,000 − net profit 40,000 = 10,000 of freight and expenses: 60% to Maize, 40% to Paddy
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
