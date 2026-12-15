import { describe, expect, it } from "vitest";
import { chargeable } from "@/lib/weight-deductions";

describe("chargeable quantity after deductions", () => {
  it("subtracts every named deduction from the weighed quantity", () => {
    const r = chargeable("500", [{ name: "Moisture", qty: "6" }, { name: "Bag weight", qty: "4" }]);
    expect(r).toMatchObject({ deducted: 10, net: 490, problem: null });
  });
  it("is the weighed quantity when there are no deductions, ignoring empty rows", () => {
    expect(chargeable("500", [{ name: "", qty: "" }])).toMatchObject({ deducted: 0, net: 500, problem: null, kept: [] });
  });
  it("needs a name and a quantity for each deduction", () => {
    expect(chargeable("500", [{ name: "", qty: "5" }]).problem).toBe("Give each deduction a name");
    expect(chargeable("500", [{ name: "Dust", qty: "" }]).problem).toBe("Enter the quantity to deduct for Dust");
  });
  it("refuses deductions that leave nothing chargeable", () => {
    expect(chargeable("10", [{ name: "Dust", qty: "10" }]).problem).toBe("Deductions cannot be equal to or more than the quantity");
  });
});
