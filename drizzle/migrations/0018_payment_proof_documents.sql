alter table public.documents add column if not exists settlement_id uuid references public.party_settlements(id) on delete set null;
create index if not exists documents_settlement_id_idx on public.documents(settlement_id);
create index if not exists documents_payment_id_idx on public.documents(payment_id);
create index if not exists documents_deal_id_idx on public.documents(deal_id);
create index if not exists documents_party_id_idx on public.documents(party_id);

create or replace view public.document_details with (security_invoker = on) as
select d.*,
  case when d.payment_id is not null then 'payment' when d.settlement_id is not null then 'settlement'
       when d.expense_id is not null then 'expense' when d.deal_id is not null then 'deal' else 'party' end as source,
  coalesce(p.payment_no, s.settlement_no) as ref_no,
  coalesce(p.payment_date, s.settlement_date) as ref_date,
  coalesce(p.amount, (select sum(x.amount) from public.party_settlements x where x.id = s.id or (s.batch_ref is not null and x.batch_ref = s.batch_ref))) as ref_amount,
  p.payment_type::text as payment_type,
  p.mode::text as payment_mode,
  coalesce(pp.name, fp.name) as ref_party_name,
  tp.name as ref_other_party_name,
  array_remove(
    array[d.deal_id, (select e.deal_id from public.deal_expenses e where e.id = d.expense_id)]
    || coalesce((select array_agg(distinct pa.deal_id) from public.payment_allocations pa where pa.payment_id = d.payment_id), '{}'::uuid[])
    || coalesce((select array_agg(distinct z) from public.party_settlements x, unnest(array[x.from_deal_id, x.to_deal_id]) z
                 where x.id = s.id or (s.batch_ref is not null and x.batch_ref = s.batch_ref)), '{}'::uuid[]),
    null) as deal_ids,
  array_remove(array[d.party_id, p.party_id, s.from_party_id, s.to_party_id], null) as party_ids
from public.documents d
left join public.payments p on p.id = d.payment_id
left join public.party_settlements s on s.id = d.settlement_id
left join public.parties pp on pp.id = p.party_id
left join public.parties fp on fp.id = s.from_party_id
left join public.parties tp on tp.id = s.to_party_id;

grant select on public.document_details to authenticated;