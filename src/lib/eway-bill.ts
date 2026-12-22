/** Builds the e-Way Bill portal's "Generate Bulk" file (version 1.0.0621) for one truck. Amounts come from `truck_eway_lines`. */
export type EwayParty = { name: string; gstin: string | null; address: string | null; city: string | null; state: string | null; pincode: string | null };
export type EwayLine = { product_name: string | null; hsn_code: string | null; quantity_unit: string | null; quantity: number | null;
  taxable_amount: number | null; tax_amount: number | null; gst_pct: number | null; gst_type: string | null };
export type EwayInput = {
  us: { trade_name: string | null; gstin: string | null } | null;
  supplier: EwayParty | null; buyer: EwayParty | null;
  transporter: { name: string; gstin: string | null } | null;
  vehicleNo: string; lrNo: string | null; loadingDate: string | null;
  docNo: string; docDate: string; distanceKm: number | null; today: string;
  lines: EwayLine[];
};

const STATES: Record<string, number> = {
  "jammu and kashmir": 1, "himachal pradesh": 2, punjab: 3, chandigarh: 4, uttarakhand: 5, haryana: 6, delhi: 7, rajasthan: 8,
  "uttar pradesh": 9, bihar: 10, sikkim: 11, "arunachal pradesh": 12, nagaland: 13, manipur: 14, mizoram: 15, tripura: 16,
  meghalaya: 17, assam: 18, "west bengal": 19, jharkhand: 20, odisha: 21, orissa: 21, chhattisgarh: 22, "madhya pradesh": 23,
  gujarat: 24, "dadra and nagar haveli and daman and diu": 26, maharashtra: 27, karnataka: 29, goa: 30, lakshadweep: 31,
  kerala: 32, "tamil nadu": 33, tamilnadu: 33, puducherry: 34, pondicherry: 34, "andaman and nicobar islands": 35,
  telangana: 36, "andhra pradesh": 37, ladakh: 38, ap: 37, ts: 36, tg: 36, up: 9, mp: 23, tn: 33,
};
const UNITS: Record<string, string> = {
  kg: "KGS", quintal: "QTL", mt: "MTS", piece: "PCS", bag: "BAG", litre: "LTR", metre: "MTR", square_metre: "SQM", cubic_metre: "CBM",
  centimetre: "CMS", kilometre: "KME", yard: "YDS", square_foot: "SQF", square_yard: "SQY", cubic_centimetre: "CCM", millilitre: "MLT",
  kilolitre: "KLR", gram: "GMS", dozen: "DOZ", pair: "PRS", box: "BOX", carton: "CTN", packet: "PAC", bundle: "BDL", roll: "ROL",
  bale: "BAL", drum: "DRM", set: "SET",
};
const GSTIN = /^[0-9]{2}[A-Z0-9]{13}$/;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function ewayUnit(unit: string | null | undefined) { return UNITS[unit ?? ""] ?? "OTH"; }
export function cleanGstin(v: string | null | undefined) { return (v ?? "").replace(/\s+/g, "").toUpperCase(); }
export function cleanVehicle(v: string) { return v.replace(/[^A-Za-z0-9]/g, "").toUpperCase(); }
/** State code from the GSTIN's first two digits, else from the state's name. */
export function stateCode(gstin: string | null | undefined, state: string | null | undefined): number | null {
  const g = cleanGstin(gstin);
  if (GSTIN.test(g)) { const c = Number(g.slice(0, 2)); if (c >= 1 && c <= 38) return c; }
  return STATES[(state ?? "").trim().toLowerCase().replace(/&/g, "and").replace(/\s+/g, " ")] ?? null;
}
/** Bill totals: taxable value, each half of the within-state tax (CGST = SGST) and IGST. Shared with the tax invoice so both always agree. */
export function ewayTotals(lines: EwayLine[]): { taxable: number; half: number; igst: number; total: number } {
  const intra = (l: EwayLine) => l.gst_type === "intra";
  const taxable = r2(lines.reduce((s, l) => s + Number(l.taxable_amount ?? 0), 0));
  const half = r2(lines.filter(intra).reduce((s, l) => s + Number(l.tax_amount ?? 0), 0) / 2);
  const igst = r2(lines.filter((l) => !intra(l)).reduce((s, l) => s + Number(l.tax_amount ?? 0), 0));
  return { taxable, half, igst, total: r2(taxable + half * 2 + igst) };
}
const ddmmyyyy = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
const pin = (v: string | null | undefined) => (/^[1-9][0-9]{5}$/.test((v ?? "").trim()) ? Number((v ?? "").trim()) : null);

/** Returns what is still missing (in plain words) and, when nothing is, the file content. */
export function buildEwayBill(i: EwayInput): { problems: string[]; file: Record<string, unknown> | null } {
  const p: string[] = [];
  const ourGstin = cleanGstin(i.us?.gstin);
  if (!GSTIN.test(ourGstin)) p.push("Add our GSTIN in Settings → Our business details.");
  if (!i.us?.trade_name?.trim()) p.push("Add our business name in Settings → Our business details.");
  const docNo = i.docNo.trim();
  if (!docNo) p.push("Enter the invoice number.");
  else if (docNo.length > 16 || !/^[A-Za-z0-9/-]+$/.test(docNo)) p.push("The invoice number can have at most 16 letters, digits, / or -.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.docDate)) p.push("Enter the invoice date.");
  else if (i.docDate > i.today) p.push("The invoice date cannot be in the future.");
  if (!i.supplier) p.push("The deal has no seller.");
  if (!i.buyer) p.push("The deal has no buyer.");
  const fromPin = pin(i.supplier?.pincode), toPin = pin(i.buyer?.pincode);
  const fromState = stateCode(i.supplier?.gstin, i.supplier?.state), toState = stateCode(i.buyer?.gstin, i.buyer?.state);
  if (i.supplier && !fromPin) p.push(`Add the 6-digit PIN code of ${i.supplier.name} (goods are loaded there).`);
  if (i.supplier && !fromState) p.push(`Add the state (or GSTIN) of ${i.supplier.name}.`);
  if (i.buyer && !toPin) p.push(`Add the 6-digit PIN code of ${i.buyer.name}.`);
  if (i.buyer && !toState) p.push(`Add the state (or GSTIN) of ${i.buyer.name}.`);
  const buyerGstin = cleanGstin(i.buyer?.gstin);
  if (buyerGstin && !GSTIN.test(buyerGstin)) p.push(`The GSTIN of ${i.buyer?.name ?? "the buyer"} is not valid.`);
  const km = i.distanceKm ?? 0;
  if (!Number.isInteger(km) || km < 0 || km > 4000) p.push("Distance must be a whole number of km, up to 4000.");
  const vehicle = cleanVehicle(i.vehicleNo);
  if (!/^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/.test(vehicle)) p.push(`The vehicle number "${i.vehicleNo}" is not in the usual form (for example TS08EW8399).`);
  if (i.lrNo?.trim() && !i.loadingDate) p.push("Add the truck's loading date (used as the LR date).");
  const transporterId = cleanGstin(i.transporter?.gstin);
  if (transporterId && !GSTIN.test(transporterId)) p.push(`The GSTIN of ${i.transporter?.name ?? "the transporter"} is not valid.`);
  if (i.lines.length === 0) p.push("Enter the seller's quantity for this truck first.");
  for (const l of i.lines) {
    const hsn = (l.hsn_code ?? "").trim();
    if (!/^[0-9]{4,8}$/.test(hsn)) p.push(`Add the HSN code (4 to 8 digits) for ${l.product_name ?? "the product"}.`);
    if (!(Number(l.taxable_amount) > 0)) p.push(`${l.product_name ?? "A product"} has no sale value: check its selling rate.`);
  }
  if (p.length > 0 || !i.supplier || !i.buyer) return { problems: p, file: null };

  const intra = (l: EwayLine) => l.gst_type === "intra";
  const { taxable: total, half, igst } = ewayTotals(i.lines);
  const hsnNo = (l: EwayLine) => Number((l.hsn_code ?? "").trim());
  const bill = {
    userGstin: ourGstin, supplyType: "O", subSupplyType: 1, subSupplyDesc: "", docType: "INV", docNo, docDate: ddmmyyyy(i.docDate),
    // 3 = billed by us, dispatched from the seller's place
    transType: 3,
    fromGstin: ourGstin, fromTrdName: i.us?.trade_name?.trim() ?? "",
    fromAddr1: (i.supplier.address?.trim() || i.supplier.name).slice(0, 120), fromAddr2: "", fromPlace: (i.supplier.city ?? "").trim().slice(0, 50),
    fromPincode: fromPin, fromStateCode: Number(ourGstin.slice(0, 2)), actualFromStateCode: fromState,
    toGstin: buyerGstin || "URP", toTrdName: i.buyer.name.trim().slice(0, 100),
    toAddr1: (i.buyer.address ?? "").trim().slice(0, 120), toAddr2: "", toPlace: (i.buyer.city ?? "").trim().slice(0, 50),
    toPincode: toPin, toStateCode: toState, actualToStateCode: toState,
    totalValue: total, cgstValue: half, sgstValue: half, igstValue: igst, cessValue: 0, TotNonAdvolVal: 0, OthValue: 0,
    totInvValue: r2(total + half * 2 + igst),
    transMode: 1, transDistance: km, transporterName: i.transporter?.name.trim() ?? "", transporterId,
    transDocNo: i.lrNo?.trim() ?? "", transDocDate: i.lrNo?.trim() && i.loadingDate ? ddmmyyyy(i.loadingDate) : "",
    vehicleNo: vehicle, vehicleType: "R", mainHsnCode: i.lines[0] ? hsnNo(i.lines[0]) : 0,
    itemList: i.lines.map((l, n) => {
      const pct = Number(l.gst_pct ?? 0);
      return { itemNo: n + 1, productName: (l.product_name ?? "").slice(0, 100), productDesc: (l.product_name ?? "").slice(0, 100), hsnCode: hsnNo(l),
        quantity: Math.round(Number(l.quantity ?? 0) * 1000) / 1000, qtyUnit: ewayUnit(l.quantity_unit), taxableAmount: r2(Number(l.taxable_amount)),
        sgstRate: intra(l) ? pct / 2 : 0, cgstRate: intra(l) ? pct / 2 : 0, igstRate: intra(l) ? 0 : pct, cessRate: 0, cessNonAdvol: 0 };
    }),
  };
  return { problems: [], file: { version: "1.0.0621", billLists: [bill] } };
}

export function downloadJson(content: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
