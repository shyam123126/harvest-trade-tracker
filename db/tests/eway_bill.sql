-- Rollback-only check: each truck's e-Way Bill lines carry the quantity loaded at the seller, valued at the sale rate,
-- with GST from the deal rules. Run through the SQL data tool; "EWAY_OK" means it all held.
do $$
declare s uuid; b uuid; m uuid; p uuid; d uuid; i uuid; t uuid; r record; n int;
begin
  select id into m from commodities where name = 'Maize';
  select id into p from commodities where name = 'Paddy';
  insert into parties(name, pincode) values ('EWB test supplier', '522001') returning id into s;
  insert into parties(name, pincode) values ('EWB test buyer', '503001') returning id into b;
  insert into deals(commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit, status, s_gst_applicable, s_gst_pct, s_gst_type)
    values (m, s, b, 2000, 'quintal', 2200, 'quintal', 'confirmed', true, 5, 'inter') returning id into d;
  perform set_deal_items(d, jsonb_build_array(jsonb_build_object('commodity_id', p, 'expected_quantity', 50,
    'purchase_rate', 30, 'purchase_rate_unit', 'kg', 'selling_rate', 3200, 'selling_rate_unit', 'quintal', 's_gst_pct', 5)));
  select id into i from deal_items where deal_id = d;
  insert into deal_trucks(deal_id, vehicle_no, distance_km, eway_doc_no) values (d, 'EW01TEST', 350, 'INV-1') returning id into t;
  select count(*) into n from truck_eway_lines where truck_id = t;
  if n <> 0 then raise exception 'no lines before loading: %', n; end if;
  update deal_trucks set supplier_net_kg = 10000 where id = t;
  insert into truck_items(truck_id, deal_item_id, supplier_quantity) values (t, i, 50);
  select * into r from truck_eway_lines where truck_id = t and sort_order = 0;
  if r.product_name <> 'Maize' or r.hsn_code <> '1005' or r.quantity <> 100 or r.taxable_amount <> 220000 or r.tax_amount <> 11000 or r.gst_pct <> 5 or r.gst_type <> 'inter'
    then raise exception 'first line: %', row_to_json(r); end if;
  select * into r from truck_eway_lines where truck_id = t and sort_order > 0;
  if r.product_name <> 'Paddy' or r.quantity <> 50 or r.taxable_amount <> 160000 or r.tax_amount <> 8000 or r.gst_pct <> 5
    then raise exception 'second line: %', row_to_json(r); end if;
  raise exception 'EWAY_OK';
end $$;
