create table public.payment_reminders (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('collect','pay')),
  party_id uuid not null references public.parties(id) on delete cascade,
  deal_id uuid references public.deals(id) on delete set null,
  amount numeric check (amount is null or amount > 0),
  due_date date not null,
  note text,
  status text not null default 'open' check (status in ('open','done')),
  done_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payment_reminders_open_idx on public.payment_reminders (status, due_date);
create index payment_reminders_party_idx on public.payment_reminders (party_id);
create index payment_reminders_deal_idx on public.payment_reminders (deal_id);
grant select, insert, update, delete on public.payment_reminders to authenticated;
grant all on public.payment_reminders to service_role;
alter table public.payment_reminders enable row level security;
create policy "staff read" on public.payment_reminders for select to authenticated using ((select public.is_staff()));
create policy "staff insert" on public.payment_reminders for insert to authenticated with check ((select public.is_staff()));
create policy "staff update" on public.payment_reminders for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff delete" on public.payment_reminders for delete to authenticated using ((select public.is_staff()));
create trigger payment_reminders_touch before update on public.payment_reminders for each row execute function public.touch_updated_at();

create table public.reminder_settings (
  id boolean primary key default true check (id),
  buyer_alert boolean not null default true,
  buyer_days integer not null default 7 check (buyer_days >= 0),
  supplier_alert boolean not null default true,
  supplier_days integer not null default 3 check (supplier_days >= 0),
  freight_alert boolean not null default true,
  freight_days integer not null default 5 check (freight_days >= 0),
  updated_at timestamptz not null default now()
);
grant select, update on public.reminder_settings to authenticated;
grant all on public.reminder_settings to service_role;
alter table public.reminder_settings enable row level security;
create policy "staff read" on public.reminder_settings for select to authenticated using ((select public.is_staff()));
create policy "staff update" on public.reminder_settings for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
insert into public.reminder_settings (id) values (true);

create table public.payment_alert_snoozes (
  kind text not null check (kind in ('buyer','supplier','freight')),
  ref_id uuid not null,
  snooze_until date not null,
  primary key (kind, ref_id)
);
grant select, insert, update, delete on public.payment_alert_snoozes to authenticated;
grant all on public.payment_alert_snoozes to service_role;
alter table public.payment_alert_snoozes enable row level security;
create policy "staff read" on public.payment_alert_snoozes for select to authenticated using ((select public.is_staff()));
create policy "staff insert" on public.payment_alert_snoozes for insert to authenticated with check ((select public.is_staff()));
create policy "staff update" on public.payment_alert_snoozes for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff delete" on public.payment_alert_snoozes for delete to authenticated using ((select public.is_staff()));

-- Unpaid dues that crossed the number of days chosen in Settings. Amounts come from the deal and truck views.
create view public.payment_alerts with (security_invoker = true) as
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
  and not exists (select 1 from public.payment_alert_snoozes z where z.kind = 'freight' and z.ref_id = tr.id and z.snooze_until > t.today);
grant select on public.payment_alerts to authenticated;
grant select on public.payment_alerts to service_role;