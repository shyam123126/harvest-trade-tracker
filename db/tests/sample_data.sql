-- Rollback-only check of the sample data set. Run through the SQL data tool; it always ends by raising,
-- so nothing is kept: a message starting "SAMPLE_OK" means the set loads, balances and is removed cleanly.
do $$
declare res jsonb; dr numeric; cr numeric; r record; n int; msg text;
begin
  if exists(select 1 from deals where is_sample) then raise exception 'sample data is loaded; remove it before running this check'; end if;
  res := generate_sample_data();
  select sum(debit), sum(credit) into dr, cr from journal_lines;
  if dr <> cr then raise exception 'ledger out of balance: % vs %', dr, cr; end if;
  select * into r from deal_summary where is_sample and commodity_count > 1;
  if r.id is null or r.commodity_count < 2 or r.sales_amount <= r.purchase_amount then raise exception 'mixed deal: % % %', r.commodity_count, r.purchase_amount, r.sales_amount; end if;
  msg := format('mixed %s x%s purchase %s sales %s profit %s', r.commodity_name, r.commodity_count, r.purchase_total, r.sales_total, r.net_profit);
  select count(*) into n from truck_items; if n < 2 then raise exception 'truck loads: %', n; end if;
  select count(*) into n from deal_expenses e join deals d on d.id = e.deal_id where d.is_sample and (e.share_commodity_ids is not null or e.split_basis = 'quantity');
  if n < 4 then raise exception 'shared expenses: %', n; end if;
  select count(*) into n from deals where is_sample and status = 'draft'; if n <> 1 then raise exception 'drafts: %', n; end if;
  select count(*) into n from deals where is_sample and status = 'cancelled'; if n <> 1 then raise exception 'cancelled deals: %', n; end if;
  select count(*) into n from party_settlements where is_sample and status = 'cancelled'; if n <> 1 then raise exception 'cancelled settlements: %', n; end if;
  select count(*) into n from payments where is_sample and status = 'cancelled'; if n <> 1 then raise exception 'cancelled payments: %', n; end if;
  select count(*) into n from deal_parameters p join deals d on d.id = p.deal_id where d.is_sample; if n <> 4 then raise exception 'parameters: %', n; end if;
  select count(*) into n from deal_summary where is_sample and (supplier_balance < -1 or buyer_balance < -1);
  msg := msg || format(' | overpaid deals %s | cash %s', n, (select string_agg(name || ' ' || balance, ', ') from account_balances where kind in ('cash','bank')));
  select count(*) into n from payment_reminders; if n <> 5 then raise exception 'reminders: %', n; end if;
  select count(*) into n from payment_reminders where status = 'open' and due_date < current_date; if n <> 1 then raise exception 'overdue reminders: %', n; end if;
  perform remove_sample_data();
  if exists(select 1 from deals where is_sample) or exists(select 1 from parties where is_sample) or exists(select 1 from payments where is_sample)
     or exists(select 1 from party_settlements) or exists(select 1 from journal_lines) or exists(select 1 from truck_items) or exists(select 1 from payment_reminders) then
    raise exception 'sample data was not fully removed'; end if;
  raise exception 'SAMPLE_OK % | %', res, msg;
end $$;
