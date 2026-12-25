import { expect, it } from "vitest";
import { buildEwayBill, type EwayInput } from "@/lib/eway-bill";
import { invoiceFigures, invoiceProblems, invoiceWhatsappUrl, rupeesInWords } from "@/lib/tax-invoice";

const share = { mobile: "98480 12345", business: "Sri Traders", buyer: "Varun", docNo: "INV/1", docDate: "2026-12-16", vehicle: "TS08EW8399", total: 571000 };

it("addresses the invoice message to the buyer's Indian mobile with or without country code", () => {
  for (const mobile of ["98480 12345", "+91 98480 12345", "0091 9848012345", "09848012345"]) {
    const url = new URL(invoiceWhatsappUrl({ ...share, mobile }));
    expect(url.pathname).toBe("/919848012345");
    expect(url.searchParams.get("text")).toBe("Tax invoice\nSri Traders\nBuyer: Varun\nInvoice no.: INV/1\nDate: 16-12-2026\nVehicle: TS08EW8399\nInvoice total: ₹5,71,000.00");
  }
});

it("lets the user choose a contact when the mobile is missing or invalid", () => {
  for (const mobile of [null, "", "1234", "1111111111"]) {
    const url = new URL(invoiceWhatsappUrl({ ...share, mobile }));
    expect(url.pathname).toBe("/");
    expect(url.searchParams.get("text")).toContain("Invoice no.: INV/1");
  }
});

const lines: EwayInput["lines"] = [
  { product_name: "Maize", hsn_code: "1005", quantity_unit: "quintal", quantity: 250, taxable_amount: 550000, tax_amount: 0, gst_pct: 0, gst_type: "intra" },
  { product_name: "Gunny Bags", hsn_code: "6305", quantity_unit: "piece", quantity: 500, taxable_amount: 20000, tax_amount: 1000, gst_pct: 5, gst_type: "intra" },
];

it("splits tax within the state into equal CGST and SGST and totals the invoice", () => {
  const f = invoiceFigures(lines);
  expect(f).toMatchObject({ taxable: 570000, cgst: 500, sgst: 500, igst: 0, total: 571000 });
  expect(f.rows[1]).toMatchObject({ no: 2, name: "Gunny Bags", hsn: "6305", quantity: 500, rate: 40, taxable: 20000, gstPct: 5, tax: 1000, total: 21000 });
});

it("charges IGST for another state and matches the e-Way Bill file's invoice value", () => {
  const inter = lines.map((l) => ({ ...l, gst_type: "inter" }));
  const f = invoiceFigures(inter);
  expect(f).toMatchObject({ cgst: 0, sgst: 0, igst: 1000, total: 571000 });
  const { file } = buildEwayBill({
    us: { trade_name: "Sri Traders", gstin: "36ABCDE1234F1Z5" },
    supplier: { name: "Jagan Traders", gstin: null, address: "Market yard", city: "Guntur", state: "Andhra Pradesh", pincode: "522001" },
    buyer: { name: "Varun Teja Rice Industries", gstin: "33AAAAA0000A1Z5", address: "Mill road", city: "Namakkal", state: "Tamil Nadu", pincode: "637001" },
    transporter: null, vehicleNo: "TS08EW8399", lrNo: null, loadingDate: "2026-12-16", docNo: "INV/1", docDate: "2026-12-16", distanceKm: 400, today: "2026-12-17", lines: inter,
  });
  expect((file?.["billLists"] as Record<string, unknown>[])[0]).toMatchObject({ totalValue: f.taxable, igstValue: f.igst, totInvValue: f.total });
});

it("writes the amount in words in lakhs and crores", () => {
  expect(rupeesInWords(571000)).toBe("Rupees Five Lakh Seventy One Thousand Only");
  expect(rupeesInWords(12345678.5)).toBe("Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Fifty Paise Only");
  expect(rupeesInWords(0)).toBe("Rupees Zero Only");
});

it("lists what is missing before an invoice can be printed", () => {
  expect(invoiceProblems({ us: { trade_name: "Sri Traders", gstin: "36ABCDE1234F1Z5" }, buyerName: "Varun", docNo: "INV/1", docDate: "2026-12-16", lines })).toEqual([]);
  expect(invoiceProblems({ us: { trade_name: null, gstin: null }, buyerName: null, docNo: "", docDate: "2026-12-16", lines: [{ ...lines[0]!, hsn_code: null }] })).toEqual([
    "Add our business name in Settings → Our business details.", "Add our GSTIN in Settings → Our business details.", "Enter the invoice number.",
    "The deal has no buyer.", "Add the HSN code (4 to 8 digits) for Maize.",
  ]);
});
