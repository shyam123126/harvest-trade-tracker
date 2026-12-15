import { describe, expect, it } from "vitest";
import { balanceText, runningBalances } from "@/components/crm/ledger-table";

describe("ledger running balance", () => {
  it("adds debits and subtracts credits from the opening balance", () => {
    const rows = [{ debit: 546250, credit: 0 }, { debit: 0, credit: 301250 }, { debit: null, credit: 245000 }];
    expect(runningBalances(rows, 0)).toEqual([546250, 245000, 0]);
    expect(runningBalances(rows, -1000)).toEqual([545250, 244000, -1000]);
  });
  it("labels what the party owes as Dr and what we owe as Cr", () => {
    expect(balanceText(245000)).toContain("Dr");
    expect(balanceText(-284000)).toContain("Cr");
    expect(balanceText(0)).not.toMatch(/Dr|Cr/);
  });
});

describe("ledger wording for a cost we pay but charge to a party", () => {
  const d = "Freight TS 98 UE 9433 (DL/2026-27/000012) – charged to Buyer: paid by us, recovered from Buyer";
  it("reads as added to the bill on the buyer's line", async () => {
    const { particulars } = await import("@/components/crm/ledger-table");
    expect(particulars({ description: d, debit: 245000, credit: 0 })).toBe("Freight TS 98 UE 9433 (DL/2026-27/000012) – paid by us, added to Buyer's bill");
  });
  it("reads as owed by us on the transporter's line", async () => {
    const { particulars } = await import("@/components/crm/ledger-table");
    expect(particulars({ description: d, debit: 0, credit: 245000 })).toBe("Freight TS 98 UE 9433 (DL/2026-27/000012) – to be paid by us, charged to Buyer");
  });
  it("drops a dangling dash and leaves other entries alone", async () => {
    const { particulars } = await import("@/components/crm/ledger-table");
    expect(particulars({ description: "Varun Teja paid Jagan Traders directly on our behalf, no cash through us –", debit: 1, credit: 0 })).toBe("Varun Teja paid Jagan Traders directly on our behalf, no cash through us");
    expect(particulars({ description: "Buyer Receipt", debit: 0, credit: 5 })).toBe("Buyer Receipt");
  });
});
