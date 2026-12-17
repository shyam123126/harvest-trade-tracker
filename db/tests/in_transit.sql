-- Rollback-only check: entering the seller's quantity moves the truck and the deal to in transit,
-- and the in-transit alert follows the days and switch chosen in Settings. "IN_TRANSIT_OK" means it all held.
do $$
declare s uuid; b uuid; m uuid; d uuid; t uuid; st text; c int; td date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into m from commodities where name = 'Maize';
  insert into parties(name) values ('IT test supplier') returning id into s;
  insert into parties(name) values ('IT test buyer') returning id into b;
  insert into deals(deal_date, commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit, status)
    values (td - 3, m, s, b, 2000, 'quintal', 2200, 'quintal', 'confirmed') returning id into d;
  insert into deal_trucks(deal_id, vehicle_no, transport_by) values (d, 'IT01TEST', 'buyer') returning id into t;
  select status into st from deal_trucks where id = t;
  if st <> 'pending_loading' then raise exception 'new truck status: %', st; end if;

  update deal_trucks set supplier_net_kg = 10000, loading_date = td - 2 where id = t;
  select status into st from deal_trucks where id = t;
  if st <> 'in_transit' then raise exception 'truck after loading: %', st; end if;
  select status into st from deals where id = d;
  if st <> 'in_transit' then raise exception 'deal after loading: %', st; end if;

  update reminder_settings set transit_alert = true, transit_days = 3;
  if exists(select 1 from payment_alerts where deal_id = d and kind = 'transit') then raise exception 'alert before its days'; end if;
  update reminder_settings set transit_days = 2;
  select count(*) into c from payment_alerts where deal_id = d and kind = 'transit' and days_pending = 2 and vehicle_no = 'IT01TEST';
  if c <> 1 then raise exception 'transit alert rows: %', c; end if;

  insert into payment_alert_snoozes(kind, ref_id, snooze_until) values ('transit', d, td + 2);
  if exists(select 1 from payment_alerts where deal_id = d and kind = 'transit') then raise exception 'snoozed alert still shows'; end if;
  delete from payment_alert_snoozes where ref_id = d;
  update reminder_settings set transit_alert = false;
  if exists(select 1 from payment_alerts where deal_id = d and kind = 'transit') then raise exception 'switched-off alert still shows'; end if;
  update reminder_settings set transit_alert = true;

  -- A later change of the loaded quantity does not pull a delivered truck back.
  update deal_trucks set buyer_net_kg = 9900, status = 'delivered' where id = t;
  update deal_trucks set supplier_net_kg = 10100 where id = t;
  select status into st from deal_trucks where id = t;
  if st <> 'delivered' then raise exception 'delivered truck moved back: %', st; end if;
  if exists(select 1 from payment_alerts where deal_id = d and kind = 'transit') then raise exception 'delivered deal still alerts'; end if;
  raise exception 'IN_TRANSIT_OK';
end $$;
