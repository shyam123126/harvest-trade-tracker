alter table public.reminder_settings
  add column transit_alert boolean not null default true,
  add column transit_days integer not null default 2 check (transit_days >= 0);

alter table public.payment_alert_snoozes drop constraint if exists payment_alert_snoozes_kind_check;
alter table public.payment_alert_snoozes add constraint payment_alert_snoozes_kind_check check (kind in ('buyer','supplier','freight','transit'));

-- Entering the seller's quantity means loading is done: the truck is on its way.
create or replace function public.truck_loaded_in_transit() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(new.supplier_net_kg, 0) > 0 or coalesce(new.supplier_quantity, 0) > 0 then
    if tg_op = 'INSERT' then
      if new.status = 'pending_loading' then new.status := 'in_transit'; end if;
    elsif new.status in ('pending_loading', 'loaded')
      and coalesce(old.supplier_net_kg, 0) = 0 and coalesce(old.supplier_quantity, 0) = 0 then
      new.status := 'in_transit';
    end if;
  end if;
  return new;
end $$;
create trigger trucks_loaded_in_transit before insert or update on public.deal_trucks
  for each row execute function public.truck_loaded_in_transit();

create or replace function public.trg_truck_item_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare first_load boolean := false;
begin
  if tg_op = 'INSERT' then
    first_load := coalesce(new.supplier_quantity, 0) > 0;
  elsif tg_op = 'UPDATE' then
    first_load := coalesce(new.supplier_quantity, 0) > 0 and coalesce(old.supplier_quantity, 0) = 0;
  end if;
  if first_load then
    update deal_trucks set updated_at = now(),
      status = case when status in ('pending_loading', 'loaded') then 'in_transit'::truck_status else status end
    where id = new.truck_id;
  else
    update deal_trucks set updated_at = now() where id = case when tg_op = 'DELETE' then old.truck_id else new.truck_id end;
  end if;
  return null;
end $$;

create or replace view public.payment_alerts with (security_invoker = true) as
with s as (select * from public.reminder_settings),
     t as (select (now() at time zone 'Asia/Kolkata')::date as today)
select 'buyer'::text as kind, d.id as ref_id, d.id as deal_id, null::uuid as truck_id, d.deal_no, null::text as vehicle_no,
       d.buyer_id as party_id, d.buyer_name as party_name, d.buyer_balance as amount,
       d.deal_date as since_date, (t.today - d.deal_date) as days_pending
from public.deal_summary d cross join s cross join t
where s.buyer_alert and d.status not in ('draft','cancelled') and d.buyer_balance > 0.005
  and t.today - d.deal_date >= s.buyer_days
  and not exists (select 1 from public.payment_alert_snoozes z where z.kind = 'buyer' and z.ref_id = d.id and z.snooze_until > t.today)
union all
select 'supplier', d.id, d.id, null::uuid, d.deal_no, null::text,
       d.supplier_id, d.supplier_name, d.supplier_balance,
       d.deal_date, (t.today - d.deal_date)
from public.deal_summary d cross join s cross join t
where s.supplier_alert and d.status not in ('draft','cancelled') and d.supplier_balance > 0.005
  and t.today - d.deal_date >= s.supplier_days
  and not exists (select 1 from public.payment_alert_snoozes z where z.kind = 'supplier' and z.ref_id = d.id and z.snooze_until > t.today)
union all
select 'freight', tr.id, tr.deal_id, tr.id, d.deal_no, tr.vehicle_no,
       tr.transporter_id, tr.transporter_name, tr.freight_amount - coalesce(tr.freight_paid, 0),
       coalesce(tr.loading_date, tr.created_at::date), (t.today - coalesce(tr.loading_date, tr.created_at::date))
from public.truck_summary tr join public.deals d on d.id = tr.deal_id cross join s cross join t
where s.freight_alert and tr.transport_by = 'us' and tr.status <> 'cancelled' and d.status not in ('draft','cancelled')
  and tr.freight_amount - coalesce(tr.freight_paid, 0) > 0.005
  and t.today - coalesce(tr.loading_date, tr.created_at::date) >= s.freight_days
  and not exists (select 1 from public.payment_alert_snoozes z where z.kind = 'freight' and z.ref_id = tr.id and z.snooze_until > t.today)
union all
select 'transit', d.id, d.id, null::uuid, d.deal_no, x.vehicles,
       d.buyer_id, p.name, null::numeric,
       x.since, (t.today - x.since)
from public.deals d
join lateral (select string_agg(k.vehicle_no, ', ' order by k.vehicle_no) as vehicles,
                     min(coalesce(k.loading_date, k.updated_at::date)) as since
              from public.deal_trucks k where k.deal_id = d.id and k.status = 'in_transit') x on x.since is not null
left join public.parties p on p.id = d.buyer_id
cross join s cross join t
where s.transit_alert and d.status not in ('draft','cancelled','completed')
  and t.today - x.since >= s.transit_days
  and not exists (select 1 from public.payment_alert_snoozes z where z.kind = 'transit' and z.ref_id = d.id and z.snooze_until > t.today);
grant select on public.payment_alerts to authenticated;
grant select on public.payment_alerts to service_role;