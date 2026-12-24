import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { AppShell } from "@/components/crm/app-shell";
import { Empty, Section, StatCard, StatusBadge } from "@/components/crm/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { q, n, type PaymentSummary, type TruckSummary } from "@/lib/db";
import { dayTotals, isMoneyIn, shiftDay, validDay } from "@/lib/daybook";
import { fmtDate, inr, labelize, today } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { fromStoredQuantity, isWeightUnit, quantityLabel } from "@/lib/measurement-units";

export const Route = createFileRoute("/daybook")({
  validateSearch: z.object({ d: z.string().optional() }),
  head: () => pageHead("Daybook", "One day at a glance: trucks loaded and delivered, money in and out, direct payments and closing cash and bank balances."),
  component: () => <AppShell title="Daybook"><DaybookBody /></AppShell>,
});

const right = "text-right tabular-nums whitespace-nowrap";

function DaybookBody() {
  const { d } = Route.useSearch();
  const nav = Route.useNavigate();
  const day = validDay(d);
  const go = (v: string) => { if (v) void nav({ to: ".", search: { d: v }, replace: true }); };
  const book = useQuery(q.daybook(day));
  const data = book.data;

  const accounts = (data?.accounts ?? []).filter((a) => a.active || n(a.opening) || n(a.money_in) || n(a.money_out) || n(a.closing));
  const total = dayTotals(accounts);
  const received = (data?.payments ?? []).filter((p) => isMoneyIn(p.payment_type));
  const paid = (data?.payments ?? []).filter((p) => !isMoneyIn(p.payment_type));
  const settlements = data?.settlements ?? [];
  const dealOf = (id: string | null) => (data?.deals ?? []).find((x) => x.id === id);

  const paymentTable = (rows: PaymentSummary[], partyHead: string, empty: string) => {
    const live = rows.filter((p) => p.status !== "cancelled");
    if (rows.length === 0) return <Empty>{empty}</Empty>;
    return (
      <div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>Number</TableHead><TableHead>{partyHead}</TableHead><TableHead>For</TableHead><TableHead>Mode</TableHead><TableHead>Account</TableHead><TableHead>Reference</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map((p) => { const off = p.status === "cancelled"; return (
            <TableRow key={p.id} className={off ? "text-muted-foreground" : undefined}>
              <TableCell className="whitespace-nowrap">{p.payment_no}{off && <span className="ml-2"><StatusBadge s="cancelled" /></span>}</TableCell>
              <TableCell>{p.party_id ? <Link to="/parties/$partyId" params={{ partyId: p.party_id }} className="font-medium hover:underline">{p.party_name}</Link> : p.party_name}</TableCell>
              <TableCell>{labelize(p.payment_type)}</TableCell><TableCell>{labelize(p.mode)}</TableCell><TableCell>{p.account_name}</TableCell>
              <TableCell>{p.upi_ref || p.bank_ref || p.remarks || ""}</TableCell>
              <TableCell className={`${right} ${off ? "line-through" : ""}`}>{inr(p.amount)}</TableCell>
            </TableRow>
          ); })}
          <TableRow className="font-semibold"><TableCell>Total</TableCell><TableCell /><TableCell /><TableCell /><TableCell /><TableCell /><TableCell className={right}>{inr(live.reduce((t, p) => t + n(p.amount), 0))}</TableCell></TableRow>
        </TableBody>
      </Table></div>
    );
  };

  const truckTable = (rows: TruckSummary[], side: "supplier" | "buyer", empty: string) => {
    if (rows.length === 0) return <Empty>{empty}</Empty>;
    return (
      <div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>Vehicle</TableHead><TableHead>Deal</TableHead><TableHead>Seller</TableHead><TableHead>Buyer</TableHead><TableHead>Transporter</TableHead><TableHead>{side === "supplier" ? "Loaded" : "Delivered"}</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map((t) => {
            const deal = dealOf(t.deal_id);
            const unit = deal?.quantity_unit ?? "quintal";
            const raw = isWeightUnit(unit) ? (side === "supplier" ? t.supplier_net_kg : t.buyer_net_kg) : (side === "supplier" ? t.supplier_quantity : t.buyer_quantity);
            const main = raw == null ? null : isWeightUnit(unit) ? fromStoredQuantity(n(raw), unit) : n(raw);
            const extras = (data?.items ?? []).filter((x) => x.truck_id === t.id).map((x) => ({ name: x.commodity_name, unit: x.quantity_unit, qty: side === "supplier" ? x.supplier_quantity : x.buyer_quantity })).filter((x) => x.qty != null && n(x.qty) > 0);
            return (
              <TableRow key={t.id}>
                <TableCell><div className="font-medium">{t.vehicle_no}</div>{t.lr_no && <div className="text-xs text-muted-foreground">LR {t.lr_no}</div>}</TableCell>
                <TableCell>{t.deal_id ? <Link to="/deals/$dealId" params={{ dealId: t.deal_id }} className="font-medium hover:underline">{deal?.deal_no ?? "Open deal"}</Link> : ""}</TableCell>
                <TableCell>{deal?.supplier_name ?? ""}</TableCell><TableCell>{deal?.buyer_name ?? ""}</TableCell><TableCell>{t.transporter_name ?? ""}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <div>{deal?.commodity_name} {main == null ? "not entered" : quantityLabel(main, unit)}</div>
                  {extras.map((x) => <div key={x.name}>{x.name} {quantityLabel(x.qty, x.unit)}</div>)}
                </TableCell>
                <TableCell><StatusBadge s={t.status} /></TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table></div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" aria-label="Previous day" onClick={() => go(shiftDay(day, -1))}><ChevronLeft className="h-4 w-4" /></Button>
        <Input type="date" className="h-9 w-40" value={day} onChange={(e) => go(e.target.value)} aria-label="Day" />
        <Button size="sm" variant="outline" aria-label="Next day" onClick={() => go(shiftDay(day, 1))}><ChevronRight className="h-4 w-4" /></Button>
        {day !== today() && <Button size="sm" variant="ghost" onClick={() => go(today())}>Today</Button>}
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => window.print()}><Printer className="h-4 w-4" />Print / PDF</Button>
      </div>
      <h2 className="text-base font-semibold">Daybook for {fmtDate(day)}</h2>

      {book.isError ? <Empty>Could not load this day. {book.error.message}</Empty> : !data ? <Empty>Loading…</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <StatCard label="Opening cash & bank" value={inr(total.opening)} />
            <StatCard label="Money in" value={inr(total.moneyIn)} tone={total.moneyIn > 0 ? "good" : "neutral"} />
            <StatCard label="Money out" value={inr(total.moneyOut)} tone={total.moneyOut > 0 ? "bad" : "neutral"} />
            <StatCard label="Closing cash & bank" value={inr(total.closing)} />
            <StatCard label="Trucks loaded" value={data.loaded.length} />
            <StatCard label="Trucks delivered" value={data.delivered.length} />
          </div>

          <Section title="Cash and bank">
            {accounts.length === 0 ? <Empty>No cash or bank accounts yet.</Empty> : (
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow><TableHead>Account</TableHead><TableHead className="text-right">Opening</TableHead><TableHead className="text-right">Money in</TableHead><TableHead className="text-right">Money out</TableHead><TableHead className="text-right">Closing</TableHead></TableRow></TableHeader>
                <TableBody>
                  {accounts.map((a) => (
                    <TableRow key={a.account_id}>
                      <TableCell className="font-medium">{a.name}</TableCell><TableCell className={right}>{inr(a.opening)}</TableCell>
                      <TableCell className={right}>{inr(a.money_in)}</TableCell><TableCell className={right}>{inr(a.money_out)}</TableCell><TableCell className={right}>{inr(a.closing)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="font-semibold"><TableCell>Total</TableCell><TableCell className={right}>{inr(total.opening)}</TableCell><TableCell className={right}>{inr(total.moneyIn)}</TableCell><TableCell className={right}>{inr(total.moneyOut)}</TableCell><TableCell className={right}>{inr(total.closing)}</TableCell></TableRow>
                </TableBody>
              </Table></div>
            )}
          </Section>

          <Section title={`Money received (${received.length})`}>{paymentTable(received, "Received from", "No money received on this day.")}</Section>
          <Section title={`Money paid (${paid.length})`}>{paymentTable(paid, "Paid to", "No money paid on this day.")}</Section>

          <Section title={`Direct payments between parties (${settlements.length})`}>
            {settlements.length === 0 ? <Empty>No direct payments between parties on this day.</Empty> : (
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow><TableHead>Number</TableHead><TableHead>Paid by</TableHead><TableHead>Received by</TableHead><TableHead>Note</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                <TableBody>
                  {settlements.map((s) => { const off = s.status === "cancelled"; return (
                    <TableRow key={s.id} className={off ? "text-muted-foreground" : undefined}>
                      <TableCell className="whitespace-nowrap">{s.settlement_no}{off && <span className="ml-2"><StatusBadge s="cancelled" /></span>}</TableCell>
                      <TableCell><div className="font-medium">{s.from_party_name}</div><div className="text-xs text-muted-foreground">{[s.from_deal_no, s.from_vehicle_no && `Truck ${s.from_vehicle_no}`].filter(Boolean).join(" · ")}</div></TableCell>
                      <TableCell><div className="font-medium">{s.to_party_name}</div><div className="text-xs text-muted-foreground">{[s.to_deal_no, s.to_vehicle_no && `Truck ${s.to_vehicle_no}`].filter(Boolean).join(" · ")}</div></TableCell>
                      <TableCell>{[s.description, s.reference].filter(Boolean).join(" · ")}</TableCell>
                      <TableCell className={`${right} ${off ? "line-through" : ""}`}>{inr(s.amount)}</TableCell>
                    </TableRow>
                  ); })}
                </TableBody>
              </Table></div>
            )}
            {settlements.length > 0 && <p className="mt-2 text-xs text-muted-foreground">These move no cash or bank money of ours, so they are not part of money in or money out.</p>}
          </Section>

          <Section title={`Trucks loaded (${data.loaded.length})`}>{truckTable(data.loaded, "supplier", "No trucks loaded on this day.")}</Section>
          <Section title={`Trucks delivered (${data.delivered.length})`}>{truckTable(data.delivered, "buyer", "No trucks delivered on this day.")}</Section>
        </>
      )}
    </div>
  );
}
