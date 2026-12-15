-- Rollback-only check: a deal with two commodities, mixed load on one truck, GST per commodity.
-- Run through the SQL data tool (psql cannot execute the posting functions). It always ends by raising,
-- so nothing is kept: "MULTI_COMMODITY_OK" means every expectation held.
do $$
declare s uuid; b uuid; m uuid; p uuid; d uuid; i uuid; t uuid; r record; ap numeric; fr numeric;
begin
  select id into m from commodities where name = 'Maize';
  select id into p from commodities where name = 'Paddy';
  if (select quantity_unit from commodities where id = p) <> 'quintal' then raise exception 'test expects Paddy in quintal'; end if;
  insert into parties(name) values ('MC test supplier') returning id into s;
  insert into parties(name) values ('MC test buyer') returning id into b;
  insert into deals(commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit, status)
    values (m, s, b, 2000, 'quintal', 2200, 'quintal', 'confirmed') returning id into d;
  perform set_deal_items(d, jsonb_build_array(jsonb_build_object('commodity_id', p, 'expected_quantity', 50,
    'purchase_rate', 30, 'purchase_rate_unit', 'kg', 'selling_rate', 3200, 'selling_rate_unit', 'quintal',
    'p_gst_pct', 5, 's_gst_pct', 5, 's_tax_inclusive', true, 'p_hsn', '1006')));
  select id into i from deal_items where deal_id = d;
  insert into deal_trucks(deal_id, vehicle_no, supplier_net_kg, buyer_net_kg, freight_rate, freight_rate_unit, status)
    values (d, 'MC01TEST', 10000, 9900, 100, 'quintal', 'delivered') returning id into t;
  insert into truck_items(truck_id, deal_item_id, supplier_quantity, buyer_quantity) values (t, i, 50, 49);

  select * into r from deal_summary where id = d;
  if r.commodity_name <> 'Maize + Paddy' or r.commodity_count <> 2 then raise exception 'names: % (%)', r.commodity_name, r.commodity_count; end if;
  if r.purchase_amount <> 350000 or r.purchase_tax <> 7500 or r.purchase_total <> 357500 then raise exception 'purchase: % % %', r.purchase_amount, r.purchase_tax, r.purchase_total; end if;
  if r.sales_amount <> 367133.33 or r.sales_tax <> 7466.67 or r.sales_total <> 374600 then raise exception 'sales: % % %', r.sales_amount, r.sales_tax, r.sales_total; end if;
  if r.supplier_balance <> 357500 then raise exception 'supplier balance: %', r.supplier_balance; end if;
  select freight_amount into fr from deal_trucks where id = t;
  if fr <> 15000 then raise exception 'freight should follow all weight loaded by the seller: %', fr; end if;
  select sum(l.credit) into ap from journal_lines l join journal_entries e on e.id = l.entry_id
    where e.deal_id = d and e.source_type = 'purchase' and e.reversed_by_id is null and not e.is_reversal and l.party_id = s;
  if ap <> 357500 then raise exception 'purchase posting: %', ap; end if;
  select * into r from deal_item_summary where deal_id = d and line_no = 1;
  if r.loaded_quantity <> 50 or r.delivered_quantity <> 49 or r.shortage_quantity <> 1 or r.purchase_amount <> 150000 then
    raise exception 'item line: % % % %', r.loaded_quantity, r.delivered_quantity, r.shortage_quantity, r.purchase_amount; end if;
  begin
    perform set_deal_items(d, '[]'::jsonb);
    raise exception 'removing a loaded commodity should be refused';
  exception when others then
    if sqlerrm not like 'Clear the truck quantities%' then raise; end if;
  end;
  raise exception 'MULTI_COMMODITY_OK';
end $$;
