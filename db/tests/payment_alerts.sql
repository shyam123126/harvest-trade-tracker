-- Rollback-only check: automatic payment alerts follow the days chosen in Settings, the on/off switches and snoozes.
-- Run through the SQL data tool; "PAYMENT_ALERTS_OK" means it all held.
do $$
declare s uuid; b uuid; l uuid; m uuid; d uuid; t uuid; c int; a numeric; td date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into m from commodities where name = 'Maize';
  insert into parties(name) values ('PA test supplier') returning id into s;
  insert into parties(name) values ('PA test buyer') returning id into b;
  insert into parties(name) values ('PA test lorry') returning id into l;
  insert into deals(deal_date, commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit, status)
    values (td - 5, m, s, b, 2000, 'quintal', 2200, 'quintal', 'confirmed') returning id into d;
  insert into deal_trucks(deal_id, vehicle_no, transporter_id, loading_date, supplier_net_kg, buyer_net_kg, freight_rate, freight_rate_unit, status)
    values (d, 'PA01TEST', l, td - 5, 10000, 10000, 100, 'quintal', 'delivered') returning id into t;
  update reminder_settings set buyer_alert = true, buyer_days = 7, supplier_alert = true, supplier_days = 3, freight_alert = true, freight_days = 5;

  -- 5 days old: seller (3 days) and freight (5 days) show, buyer (7 days) not yet.
  select count(*) into c from payment_alerts where deal_id = d;
  if c <> 2 then raise exception 'alerts at 5 days: %', c; end if;
  select amount into a from payment_alerts where deal_id = d and kind = 'supplier';
  if a <> 200000 then raise exception 'seller alert amount: %', a; end if;
  select amount into a from payment_alerts where deal_id = d and kind = 'freight';
  if a <> 10000 then raise exception 'freight alert amount: %', a; end if;

  update reminder_settings set buyer_days = 5;
  select amount into a from payment_alerts where deal_id = d and kind = 'buyer';
  if a is distinct from 220000 then raise exception 'buyer alert amount: %', a; end if;

  update reminder_settings set supplier_alert = false;
  if exists(select 1 from payment_alerts where deal_id = d and kind = 'supplier') then raise exception 'switched-off alert still shows'; end if;

  insert into payment_alert_snoozes(kind, ref_id, snooze_until) values ('freight', t, td + 3);
  if exists(select 1 from payment_alerts where deal_id = d and kind = 'freight') then raise exception 'snoozed alert still shows'; end if;
  update payment_alert_snoozes set snooze_until = td where ref_id = t;
  if not exists(select 1 from payment_alerts where deal_id = d and kind = 'freight') then raise exception 'alert did not return after the snooze'; end if;

  update deals set status = 'cancelled' where id = d;
  if exists(select 1 from payment_alerts where deal_id = d) then raise exception 'cancelled deal still alerts'; end if;
  raise exception 'PAYMENT_ALERTS_OK';
end $$;
