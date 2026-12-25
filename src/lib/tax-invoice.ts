/** Figures and wording for the printable tax invoice of one truck. Amounts come from `truck_eway_lines`, totals from `ewayTotals`. */
import { cleanGstin, ewayTotals, type EwayLine } from "./eway-bill";
import { fmtDate, inr } from "./format";

/** Share only a message, never a private CRM link or an automatic attachment. */
export function invoiceWhatsappUrl(i: { mobile: string | null; business: string | null; buyer: string | null; docNo: string; docDate: string; vehicle: string; total: number }): string {
  const digits = (i.mobile ?? "").replace(/\D/g, "").replace(/^00/, "");
  const local = digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  const phone = /^[6-9]\d{9}$/.test(local) ? `91${local}` : /^91[6-9]\d{9}$/.test(local) ? local : "";
  const message = ["Tax invoice", i.business?.trim(), i.buyer ? `Buyer: ${i.buyer}` : "", `Invoice no.: ${i.docNo.trim()}`,
    `Date: ${fmtDate(i.docDate)}`, `Vehicle: ${i.vehicle}`, `Invoice total: ${inr(i.total)}`].filter(Boolean).join("\n");
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export type InvoiceRow = { no: number; name: string; hsn: string; quantity: number; unit: string | null; rate: number; taxable: number; gstPct: number; tax: number; total: number };

export function invoiceFigures(lines: EwayLine[]) {
  const t = ewayTotals(lines);
  const rows: InvoiceRow[] = lines.map((l, i) => {
    const taxable = Number(l.taxable_amount ?? 0), tax = Number(l.tax_amount ?? 0), quantity = Number(l.quantity ?? 0);
    return { no: i + 1, name: l.product_name ?? "", hsn: (l.hsn_code ?? "").trim(), quantity, unit: l.quantity_unit,
      rate: quantity > 0 ? r2(taxable / quantity) : 0, taxable, gstPct: Number(l.gst_pct ?? 0), tax, total: r2(taxable + tax) };
  });
  return { rows, taxable: t.taxable, cgst: t.half, sgst: t.half, igst: t.igst, total: t.total };
}

/** What a tax invoice cannot be printed without, in plain words. */
export function invoiceProblems(i: { us: { trade_name: string | null; gstin: string | null } | null; buyerName: string | null; docNo: string; docDate: string; lines: EwayLine[] }): string[] {
  const p: string[] = [];
  if (!i.us?.trade_name?.trim()) p.push("Add our business name in Settings → Our business details.");
  if (!/^[0-9]{2}[A-Z0-9]{13}$/.test(cleanGstin(i.us?.gstin))) p.push("Add our GSTIN in Settings → Our business details.");
  const docNo = i.docNo.trim();
  if (!docNo) p.push("Enter the invoice number.");
  else if (docNo.length > 16 || !/^[A-Za-z0-9/-]+$/.test(docNo)) p.push("The invoice number can have at most 16 letters, digits, / or -.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.docDate)) p.push("Enter the invoice date.");
  if (!i.buyerName) p.push("The deal has no buyer.");
  if (i.lines.length === 0) p.push("Enter the seller's quantity for this truck first.");
  for (const l of i.lines) {
    if (!/^[0-9]{4,8}$/.test((l.hsn_code ?? "").trim())) p.push(`Add the HSN code (4 to 8 digits) for ${l.product_name ?? "the product"}.`);
    if (!(Number(l.taxable_amount) > 0)) p.push(`${l.product_name ?? "A product"} has no sale value: check its selling rate.`);
  }
  return p;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen",
  "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function below100(v: number): string { return v < 20 ? ONES[v] ?? "" : [TENS[Math.floor(v / 10)], ONES[v % 10]].filter(Boolean).join(" "); }
function words(v: number): string {
  if (v >= 10000000) return [words(Math.floor(v / 10000000)), "Crore", words(v % 10000000)].filter(Boolean).join(" ");
  const parts: string[] = [];
  const lakh = Math.floor(v / 100000), thousand = Math.floor((v % 100000) / 1000), hundred = Math.floor((v % 1000) / 100), rest = v % 100;
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred] ?? ""} Hundred`);
  if (rest) parts.push(below100(rest));
  return parts.join(" ");
}
/** 105000.5 → "Rupees One Lakh Five Thousand and Fifty Paise Only" (Indian numbering). */
export function rupeesInWords(amount: number): string {
  const paise = Math.round(Math.abs(amount) * 100);
  const r = Math.floor(paise / 100), p = paise % 100;
  return `Rupees ${words(r) || "Zero"}${p ? ` and ${words(p)} Paise` : ""} Only`;
}
