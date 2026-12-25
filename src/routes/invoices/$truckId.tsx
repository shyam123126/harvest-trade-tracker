import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Printer, MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/crm/app-shell";
import { Empty } from "@/components/crm/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { q } from "@/lib/db";
import { cleanGstin, stateCode } from "@/lib/eway-bill";
import { fmtDate, inr, num, today } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { unitInfo } from "@/lib/measurement-units";
import { invoiceFigures, invoiceProblems, invoiceWhatsappUrl, rupeesInWords } from "@/lib/tax-invoice";

export const Route = createFileRoute("/invoices/$truckId")({
  head: () => pageHead("Tax invoice", "Printable GST tax invoice for one truck."),
  component: () => <AppShell title="Tax invoice"><InvoiceBody /></AppShell>,
});

const join = (parts: (string | null | undefined)[], sep = ", ") => parts.map((x) => (x ?? "").trim()).filter(Boolean).join(sep);
const SHEET_WIDTH = 780;
const code = (c: number | null) => (c == null ? "" : String(c).padStart(2, "0"));

function InvoiceBody() {
  const { truckId } = Route.useParams();
  const qc = useQueryClient();
  const info = useQuery(q.ewayBill(truckId));
  const [docNo, setDocNo] = useState("");
  const [docDate, setDocDate] = useState("");
  const [busy, setBusy] = useState(false);
  const d = info.data;
  // The sheet keeps its paper proportions; on a narrow screen it is shrunk to fit instead of being cut off.
  const frame = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const ready = Boolean(d);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, el.clientWidth / SHEET_WIDTH));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);
  useEffect(() => {
    if (!d) return;
    setDocNo(d.truck.eway_doc_no ?? d.deal.s_invoice_no ?? "");
    setDocDate(d.truck.eway_doc_date ?? d.deal.s_invoice_date ?? d.truck.loading_date ?? today());
  }, [d]);

  if (info.isError) return <Empty>Could not find this truck.</Empty>;
  if (!d) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const f = invoiceFigures(d.lines);
  const problems = invoiceProblems({ us: d.us, buyerName: d.buyer?.name ?? null, docNo, docDate, lines: d.lines });
  const ourState = stateCode(d.us?.gstin, null), buyerState = stateCode(d.buyer?.gstin, d.buyer?.state);
  const bank = Boolean(d.us?.bank_name || d.us?.bank_account_no || d.us?.bank_ifsc);
  const intra = d.lines.some((l) => l.gst_type === "intra");

  async function save(quiet = false) {
    if (!d) return;
    setBusy(true);
    const res = await supabase.from("deal_trucks").update({ eway_doc_no: docNo.trim() || null, eway_doc_date: docDate || null }).eq("id", d.truck.id);
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    if (!quiet) toast.success("Invoice number and date saved");
    void qc.invalidateQueries();
  }
  function print() {
    window.print();
    void save(true);
  }

  const cell = "border border-foreground/40 px-2 py-1 align-top";
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="no-print space-y-3 rounded-lg border bg-card p-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div className="space-y-1"><Label htmlFor="inv-no">Invoice number</Label><Input id="inv-no" maxLength={16} value={docNo} onChange={(e) => setDocNo(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="inv-date">Invoice date</Label><Input id="inv-date" type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></div>
          <div className="col-span-2 flex flex-wrap items-end gap-2 sm:col-span-1">
            <Button variant="outline" disabled={busy} onClick={() => void save()}>Save</Button>
            <Button disabled={problems.length > 0} onClick={print}><Printer className="h-4 w-4" />Print / Save as PDF</Button>
            <Button variant="outline" disabled={problems.length > 0} onClick={() => window.open(invoiceWhatsappUrl({ mobile: d.buyer?.mobile ?? null, business: d.us?.trade_name ?? null, buyer: d.buyer?.name ?? null, docNo, docDate, vehicle: d.truck.vehicle_no, total: f.total }), "_blank", "noopener,noreferrer")}><MessageCircle className="h-4 w-4" />Share on WhatsApp</Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">The same number and date are used on this truck's e-Way Bill file. To get a PDF, press Print and choose "Save as PDF".</p>
        <p className="text-xs text-muted-foreground">WhatsApp opens a ready message for the buyer. If no valid mobile number is saved, choose a contact there. Review and send it yourself; the PDF is not attached.</p>
        {problems.length > 0 && (
          <div role="group" aria-label="Still needed" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="font-medium">Still needed before the invoice can be printed</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{problems.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
        <Link to="/deals/$dealId" params={{ dealId: d.truck.deal_id }} search={{ tab: "transport" }} className="inline-flex items-center gap-1 text-sm text-primary"><ArrowLeft className="h-4 w-4" />Back to deal {d.deal.deal_no}</Link>
      </div>

      <div ref={frame} className="invoice-scroll overflow-hidden">
        <article aria-label="Tax invoice" style={{ zoom, minWidth: SHEET_WIDTH }} className="invoice-sheet border border-foreground/40 bg-card p-5 text-sm text-foreground">
          <h2 className="text-center text-base font-bold tracking-wide">TAX INVOICE</h2>
          <div className="mt-3 grid grid-cols-2 gap-4 border-y border-foreground/40 py-3">
            <div>
              <p className="text-lg font-bold">{d.us?.trade_name || "—"}</p>
              <p>{join([d.us?.address, d.us?.address2])}</p>
              <p>{join([d.us?.place, d.us?.pincode], " – ")}</p>
              <p><span className="font-semibold">GSTIN:</span> {cleanGstin(d.us?.gstin) || "—"}{ourState ? ` · State code ${code(ourState)}` : ""}</p>
              {d.us?.phone && <p><span className="font-semibold">Phone:</span> {d.us.phone}</p>}
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3 gap-y-0.5">
              <dt className="font-semibold">Invoice no.</dt><dd>{docNo.trim() || "—"}</dd>
              <dt className="font-semibold">Invoice date</dt><dd>{fmtDate(docDate)}</dd>
              {d.truck.eway_bill_no && <><dt className="font-semibold">e-Way Bill no.</dt><dd>{d.truck.eway_bill_no}</dd></>}
              <dt className="font-semibold">Vehicle no.</dt><dd>{d.truck.vehicle_no}</dd>
              {d.truck.lr_no && <><dt className="font-semibold">LR no.</dt><dd>{d.truck.lr_no}</dd></>}
              {d.transporter && <><dt className="font-semibold">Transporter</dt><dd>{d.transporter.name}</dd></>}
            </dl>
          </div>
          <div className="grid grid-cols-2 gap-4 py-3">
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">Billed and shipped to</p>
              <p className="font-bold">{d.buyer?.name ?? "—"}</p>
              <p>{d.buyer?.address}</p>
              <p>{join([d.buyer?.city, d.buyer?.state])}{d.buyer?.pincode ? ` – ${d.buyer.pincode}` : ""}</p>
              <p><span className="font-semibold">GSTIN:</span> {cleanGstin(d.buyer?.gstin) || "Unregistered"}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">Supply details</p>
              <p><span className="font-semibold">Place of supply:</span> {join([d.buyer?.state, buyerState ? `(${code(buyerState)})` : ""], " ") || "—"}</p>
              <p><span className="font-semibold">Dispatched from:</span> {join([d.supplier?.city, d.supplier?.state])}{d.supplier?.pincode ? ` – ${d.supplier.pincode}` : ""}</p>
              {d.truck.loading_date && <p><span className="font-semibold">Dispatch date:</span> {fmtDate(d.truck.loading_date)}</p>}
            </div>
          </div>

          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-muted text-left">
                <th className={cell}>#</th><th className={cell}>Description of goods</th><th className={cell}>HSN</th>
                <th className={`${cell} text-right`}>Quantity</th><th className={`${cell} text-right`}>Rate</th><th className={`${cell} text-right`}>Taxable value</th>
                <th className={`${cell} text-right`}>GST %</th><th className={`${cell} text-right`}>GST</th><th className={`${cell} text-right`}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {f.rows.map((r) => (
                <tr key={r.no}>
                  <td className={cell}>{r.no}</td><td className={cell}>{r.name}</td><td className={cell}>{r.hsn || "—"}</td>
                  <td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{num(r.quantity)} {unitInfo(r.unit).short}</td>
                  <td className={`${cell} text-right tabular-nums`}>{inr(r.rate)}</td><td className={`${cell} text-right tabular-nums`}>{inr(r.taxable)}</td>
                  <td className={`${cell} text-right tabular-nums`}>{num(r.gstPct, 2)}%</td><td className={`${cell} text-right tabular-nums`}>{inr(r.tax)}</td>
                  <td className={`${cell} text-right tabular-nums`}>{inr(r.total)}</td>
                </tr>
              ))}
              {f.rows.length === 0 && <tr><td className={`${cell} text-center text-muted-foreground`} colSpan={9}>No quantity entered for this truck yet.</td></tr>}
            </tbody>
          </table>

          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-6">
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">Amount in words</p>
              <p className="font-medium">{rupeesInWords(f.total)}</p>
            </div>
            <dl className="grid min-w-64 grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-0.5 tabular-nums">
              <dt>Taxable value</dt><dd className="text-right">{inr(f.taxable)}</dd>
              {intra && <><dt>CGST</dt><dd className="text-right">{inr(f.cgst)}</dd><dt>SGST</dt><dd className="text-right">{inr(f.sgst)}</dd></>}
              {(!intra || f.igst > 0) && <><dt>IGST</dt><dd className="text-right">{inr(f.igst)}</dd></>}
              <dt className="mt-1 border-t border-foreground/40 pt-1 font-bold">Invoice total</dt><dd className="mt-1 border-t border-foreground/40 pt-1 text-right font-bold">{inr(f.total)}</dd>
            </dl>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-foreground/40 pt-3">
            <div className="space-y-2">
              {bank && (
                <dl aria-label="Bank details" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                  <dt className="col-span-2 text-xs font-semibold uppercase text-muted-foreground">Bank details</dt>
                  {d.us?.bank_name && <><dt className="font-semibold">Bank</dt><dd>{join([d.us.bank_name, d.us.bank_branch])}</dd></>}
                  {d.us?.bank_account_no && <><dt className="font-semibold">Account no.</dt><dd>{d.us.bank_account_no}</dd></>}
                  {d.us?.bank_ifsc && <><dt className="font-semibold">IFSC</dt><dd>{d.us.bank_ifsc}</dd></>}
                </dl>
              )}
              <p className="text-xs text-muted-foreground">Certified that the particulars given above are true and correct.</p>
            </div>
            <div className="text-right">
              <p className="font-semibold">For {d.us?.trade_name || "—"}</p>
              <p className="mt-12 text-xs">Authorised signatory</p>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}
