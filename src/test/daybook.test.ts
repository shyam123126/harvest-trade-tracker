import { expect, it } from "vitest";
import { dayTotals, isMoneyIn, shiftDay, validDay } from "@/lib/daybook";

it("steps to the previous and next day across month and year ends", () => {
  expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
  expect(shiftDay("2028-02-28", 1)).toBe("2028-02-29");
});

it("keeps a real day from the address and rejects anything else", () => {
  expect(validDay("2026-12-24")).toBe("2026-12-24");
  expect(validDay("2026-02-31")).not.toBe("2026-02-31");
  expect(validDay("hello")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

it("counts receipts as money in and payments as money out", () => {
  expect(isMoneyIn("buyer_receipt")).toBe(true);
  expect(isMoneyIn("other_receipt")).toBe(true);
  expect(isMoneyIn("supplier_payment")).toBe(false);
  expect(isMoneyIn("transporter_payment")).toBe(false);
});

it("closing equals opening plus money in less money out across accounts", () => {
  const t = dayTotals([
    { opening: 10000, money_in: 5000, money_out: 2000, closing: 13000 },
    { opening: 250000, money_in: 0, money_out: 40000, closing: 210000 },
  ]);
  expect(t).toEqual({ opening: 260000, moneyIn: 5000, moneyOut: 42000, closing: 223000 });
  expect(t.closing).toBe(t.opening + t.moneyIn - t.moneyOut);
});
