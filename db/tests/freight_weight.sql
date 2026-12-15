-- Rollback-only check: freight by rate follows the seller's weighed quantity before deductions, unless a
-- freight weight is typed on the truck. Run through the SQL data tool; "FREIGHT_WEIGHT_OK" means it all held.
do $$
declare s uuid; b uuid; m uuid; p uuid; d uuid; i uuid; t uuid; fr numeric; def numeric; pa numeric;
begin
  select id into m from commodities where name = 'Maize';
  select id into p from commodities where name = 'Paddy';
  insert into parties(name) values ('FW test supplier') returning id into s;
  insert into parties(name) values ('FW test buyer') returning id into b;
  insert into deals(commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit, status)
    values (m, s, b, 2000, 'quintal', 2200, 'quintal', 'confirmed') returning id into d;
  perform set_deal_items(d, jsonb_build_array(jsonb_build_object('commodity_id', p, 'expected_quantity', 50,
    'purchase_rate', 30, 'purchase_rate_unit', 'kg', 'selling_rate', 3200, 'selling_rate_unit', 'quintal')));
  select id into i from deal_items where deal_id = d;
  insert into deal_trucks(deal_id, vehicle_no, supplier_net_kg, buyer_net_kg, freight_rate, freight_rate_unit, status)
    values (d, 'FW01TEST', 10000, 9900, 100, 'quintal', 'delivered') returning id into t;
  insert into truck_items(truck_id, deal_item_id, supplier_quantity, buyer_quantity) values (t, i, 50, 49);
  select freight_amount into fr from deal_trucks where id = t;
  if fr <> 15000 then raise exception 'freight on seller weight: %', fr; end if;

  -- 200 kg off the Maize and 2 quintal off the Paddy at loading: chargeable drops, weighed stays.
  insert into truck_deductions(truck_id, deal_item_id, side, name, quantity) values (t, null, 'supplier', 'Moisture', 200), (t, i, 'supplier', 'Bags', 2), (t, null, 'buyer', 'Dust', 100);
  update truck_items set supplier_quantity = 48 where truck_id = t and deal_item_id = i;
  update deal_trucks set supplier_net_kg = 9800, buyer_net_kg = 9800 where id = t;
  select freight_amount into fr from deal_trucks where id = t;
  select freight_default_kg into def from truck_summary where id = t;
  if fr <> 15000 or def <> 15000 then raise exception 'freight before deductions: % (default %)', fr, def; end if;
  select purchase_amount into pa from deal_item_summary where deal_id = d and line_no = 0;
  if pa <> 196000 then raise exception 'purchase on chargeable weight: %', pa; end if;

  -- Removing a deduction alone recalculates the freight.
  delete from truck_deductions where truck_id = t and name = 'Bags';
  select freight_amount into fr from deal_trucks where id = t;
  if fr <> 14800 then raise exception 'freight after removing a deduction: %', fr; end if;

  update deal_trucks set freight_qty_kg = 14000 where id = t;
  select freight_amount into fr from deal_trucks where id = t;
  if fr <> 14000 then raise exception 'typed freight weight: %', fr; end if;
  raise exception 'FREIGHT_WEIGHT_OK';
end $$;
