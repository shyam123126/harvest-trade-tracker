-- Daily Daybook: opening, money in, money out and closing of every cash/bank account for one date.
-- An entry cancelled on the day it was made is left out of that day's in/out (it nets to nothing).
create function public.daybook_accounts(_day date)
returns table(account_id uuid, name text, kind public.account_kind, active boolean,
  opening numeric, money_in numeric, money_out numeric, closing numeric)
language sql stable security invoker set search_path = public as $$
  select a.id, a.name, a.kind, a.active,
    coalesce(sum(t.debit - t.credit) filter (where t.entry_date < _day), 0),
    coalesce(sum(t.debit) filter (where t.entry_date = _day and not t.netted), 0),
    coalesce(sum(t.credit) filter (where t.entry_date = _day and not t.netted), 0),
    coalesce(sum(t.debit - t.credit) filter (where t.entry_date <= _day), 0)
  from public.accounts a
  left join (
    select jl.account_id, jl.debit, jl.credit, je.entry_date,
      (o.id is not null and o.entry_date = je.entry_date) as netted
    from public.journal_lines jl
    join public.journal_entries je on je.id = jl.entry_id
    left join public.journal_entries o on o.id = coalesce(je.reverses_id, je.reversed_by_id)
  ) t on t.account_id = a.id
  where a.kind in ('cash','bank','financial')
  group by a.id
  order by a.name;
$$;
revoke execute on function public.daybook_accounts(date) from public, anon;
grant execute on function public.daybook_accounts(date) to authenticated, service_role;