import { expect, it } from "vitest";
import { buildEwayBill, ewayUnit, stateCode, type EwayInput } from "@/lib/eway-bill";

const base: EwayInput = {
  us: { trade_name: "Sri Traders", gstin: "36ABCDE1234F1Z5" },
  supplier: { name: "Jagan Traders", gstin: null, address: "Market yard", city: "Guntur", state: "Andhra Pradesh", pincode: "522001" },
  buyer: { name: "Varun Teja Rice Industries", gstin: "36AAAAA0000A1Z5", address: "Mill road", city: "Nizamabad", state: "Telangana", pincode: "503001" },
  transporter: { name: "Sai Lorry", gstin: null },
  vehicleNo: "TS 08 EW 8399", lrNo: "LR-7", loadingDate: "2026-12-16",
  docNo: "INV/26-27/12", docDate: "2026-12-16", distanceKm: 350, today: "2026-12-17",
  lines: [{ product_name: "Maize", hsn_code: "1005", quantity_unit: "quintal", quantity: 500, taxable_amount: 1000000, tax_amount: 50000, gst_pct: 5, gst_type: "inter" }],
};

it("builds the bulk-upload file with our GSTIN as biller and the seller's place as the dispatch point", () => {
  const { problems, file } = buildEwayBill(base);
  expect(problems).toEqual([]);
  expect(file?.["version"]).toBe("1.0.0621");
  const bill = (file?.["billLists"] as Record<string, unknown>[])[0];
  expect(bill).toMatchObject({
    userGstin: "36ABCDE1234F1Z5", supplyType: "O", subSupplyType: 1, docType: "INV", docNo: "INV/26-27/12", docDate: "16/12/2026", transType: 3,
    fromGstin: "36ABCDE1234F1Z5", fromPincode: 522001, fromStateCode: 36, actualFromStateCode: 37,
    toGstin: "36AAAAA0000A1Z5", toPincode: 503001, toStateCode: 36, actualToStateCode: 36,
    totalValue: 1000000, cgstValue: 0, sgstValue: 0, igstValue: 50000, totInvValue: 1050000,
    transMode: 1, transDistance: 350, transDocNo: "LR-7", transDocDate: "16/12/2026", vehicleNo: "TS08EW8399", vehicleType: "R", mainHsnCode: 1005,
  });
  expect(bill?.["itemList"]).toEqual([{ itemNo: 1, productName: "Maize", productDesc: "Maize", hsnCode: 1005, quantity: 500, qtyUnit: "QTL",
    taxableAmount: 1000000, sgstRate: 0, cgstRate: 0, igstRate: 5, cessRate: 0, cessNonAdvol: 0 }]);
});

it("splits tax within the state into equal CGST and SGST and marks an unregistered buyer as URP", () => {
  const { file } = buildEwayBill({ ...base, buyer: { ...base.buyer!, gstin: null }, lines: [{ ...base.lines[0]!, gst_type: "intra" }] });
  const bill = (file?.["billLists"] as Record<string, unknown>[])[0];
  expect(bill).toMatchObject({ toGstin: "URP", cgstValue: 25000, sgstValue: 25000, igstValue: 0, totInvValue: 1050000 });
  expect((bill?.["itemList"] as Record<string, unknown>[])[0]).toMatchObject({ cgstRate: 2.5, sgstRate: 2.5, igstRate: 0 });
});

it("makes no file and lists what is missing", () => {
  const { problems, file } = buildEwayBill({ ...base, us: { trade_name: "Sri Traders", gstin: null }, supplier: { ...base.supplier!, pincode: null },
    docNo: "", lines: [{ ...base.lines[0]!, hsn_code: null }] });
  expect(file).toBeNull();
  expect(problems).toEqual([
    "Add our GSTIN in Settings → Our business details.", "Enter the invoice number.",
    "Add the 6-digit PIN code of Jagan Traders (goods are loaded there).", "Add the HSN code (4 to 8 digits) for Maize.",
  ]);
});

it("reads the state from the GSTIN first, then from its name, and maps units to the portal's codes", () => {
  expect(stateCode("29ABCDE1234F1Z5", "Telangana")).toBe(29);
  expect(stateCode(null, " andhra pradesh ")).toBe(37);
  expect(stateCode(null, "Nowhere")).toBeNull();
  expect([ewayUnit("kg"), ewayUnit("mt"), ewayUnit("bag"), ewayUnit("hour")]).toEqual(["KGS", "MTS", "BAG", "OTH"]);
});
