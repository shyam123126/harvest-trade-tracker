alter table public.deal_trucks add column transport_by text not null default 'us';
alter table public.deal_trucks add constraint deal_trucks_transport_by_check check (transport_by in ('us','supplier','buyer'));
comment on column public.deal_trucks.transport_by is 'Who arranges this truck. supplier/buyer = details only: no freight, no transporter dues.';

create or replace function public.truck_transport_by() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.transport_by <> 'us' then
    if tg_op = 'UPDATE' and (
      exists (select 1 from payment_allocations a join payments py on py.id = a.payment_id where a.truck_id = new.id and py.status = 'posted')
      or exists (select 1 from party_settlements s where (s.to_truck_id = new.id or s.from_truck_id = new.id) and s.status = 'posted')) then
      raise exception 'This truck has freight payments recorded. Cancel them before marking its transport as arranged by the seller or buyer.';
    end if;
    new.freight_rate := null;
    new.freight_qty_kg := null;
    new.freight_amount := 0;
    new.paid_by := new.transport_by;
    new.payer := new.transport_by;
  end if;
  return new;
end $$;

create trigger trucks_arranged_by before insert or update on public.deal_trucks
  for each row execute function public.truck_transport_by();

create or replace view public.truck_summary as
 SELECT t.id, t.deal_id, t.vehicle_no, t.transporter_id, t.driver_name, t.driver_mobile, t.lr_no, t.loading_date, t.delivery_date,
    t.supplier_net_kg, t.buyer_net_kg, t.freight_amount, t.status, t.remarks, t.created_at, t.updated_at, t.freight_rate, t.freight_rate_unit,
    p.name AS transporter_name,
    CASE WHEN (t.buyer_net_kg IS NULL) THEN NULL::numeric ELSE (t.supplier_net_kg - t.buyer_net_kg) END AS shortage_kg,
    CASE WHEN ((t.buyer_net_kg IS NULL) OR (t.supplier_net_kg = (0)::numeric)) THEN NULL::numeric
         ELSE round((((t.supplier_net_kg - t.buyer_net_kg) / t.supplier_net_kg) * (100)::numeric), 2) END AS shortage_pct,
    ((COALESCE(( SELECT sum(a.amount) FROM (payment_allocations a JOIN payments py ON ((py.id = a.payment_id)))
          WHERE ((a.truck_id = t.id) AND (py.status = 'posted'::text))), (0)::numeric)
      + COALESCE(( SELECT sum(s.amount) FROM party_settlements s WHERE ((s.to_truck_id = t.id) AND (s.status = 'posted'::text))), (0)::numeric))
      - COALESCE(( SELECT sum(s.amount) FROM party_settlements s WHERE ((s.from_truck_id = t.id) AND (s.status = 'posted'::text))), (0)::numeric)) AS freight_paid,
    t.freight_qty_kg, t.paid_by, t.payer, t.supplier_quantity, t.buyer_quantity,
    CASE WHEN (t.buyer_quantity IS NULL) THEN NULL::numeric ELSE (COALESCE(t.supplier_quantity, (0)::numeric) - t.buyer_quantity) END AS shortage_quantity,
    t.transport_by
   FROM (deal_trucks t LEFT JOIN parties p ON ((p.id = t.transporter_id)));